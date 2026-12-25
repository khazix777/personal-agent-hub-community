"""Local Windows launcher. Run via scripts/start.cmd from an installed checkout."""
from datetime import datetime
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import shutil
import socket
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

from backend.app.updates.checkout import Checkout, Offer, REF, UpdateError

ROOT = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1"
API, WEB = 8765, 5173
DEPENDENCIES = {b"backend/requirements.lock", b"backend/requirements.in",
                b"frontend/package-lock.json", b"frontend/package.json", b"package-lock.json"}
LAUNCHER = {b"scripts/start.cmd", b"scripts/start.py", b"backend/app/updates/checkout.py"}
GUIDE = "请在仓库根目录运行 npm install 同步依赖，再运行 npm start。"


class Stop(Exception):
    """A condition the user can correct before retrying."""


def reserve(port):
    # Hold both ports across fetch, backup and checkout, including concurrent starts.
    sock = socket.socket()
    try:
        if os.name == "nt":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        sock.bind((HOST, port))
    except OSError as exc:
        sock.close()
        raise Stop(f"端口 {port} 被占用或不可用。请先用 Ctrl+C 停止旧服务，确认端口空闲后重试。") from exc
    return sock


def check_directory(path, names=()):
    # copytree follows links by default. Never read or write through a Windows junction.
    for item in [Path(path), *(Path(path) / name for name in names)]:
        info = item.lstat()
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise Stop(f"检测到链接或重解析点，请核对 {item} 后重试。")
    return ()


def backup(repo):
    data = repo.root / "data"
    backups = repo.root / "backups"
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    partial = backups / (stamp + ".partial")
    try:
        try:
            check_directory(data)
        except FileNotFoundError:
            return
        for path in (f"backups/{stamp}/data/", f"backups/{partial.name}/data/"):
            repo.git("check-ignore", "-q", "--", path)
        backups.mkdir(exist_ok=True)
        check_directory(backups)
        partial.mkdir()
        shutil.copytree(data, partial / "data", ignore=check_directory)
        partial.rename(backups / stamp)
    except (OSError, UpdateError) as exc:
        raise Stop("备份失败，请检查 data、backups、Git 忽略规则、权限和磁盘空间。勿使用 .partial 副本。") from exc
    print(f"已备份整个 data 目录到 backups/{stamp}/data。")


def check_ignored(repo, *options):
    for path in ("data/", "backups/"):
        try:
            repo.git(*options, "check-ignore", "--no-index", "-q", "--", path)
        except UpdateError as exc:
            raise Stop(f"{path} 未确认被 Git 忽略，请检查 .gitignore。") from exc


def check_private_paths(repo, revision, *, new_rules=False):
    tracked = repo.git("ls-tree", "-z", "--name-only", revision).lower().split(b"\0")
    if {b"data", b"backups"}.intersection(tracked):
        raise Stop("Git 版本包含本地数据或备份路径，请先核对。")
    if new_rules:
        # Check the incoming rules with Git itself, without exposing saves to the new tree.
        with TemporaryDirectory(dir=repo.root) as scratch:
            rules = repo.git("cat-file", "blob", f"{revision}:.gitignore")
            (Path(scratch) / ".gitignore").write_bytes(rules)
            check_ignored(repo, f"--work-tree={scratch}")
    else:
        check_ignored(repo)


def update(repo, offline):
    current, origin = repo.local()
    check_private_paths(repo, current)
    if offline:
        print("已选择离线启动，跳过拉取。")
        return
    print("正在获取社区仓库 main…", flush=True)
    try:
        repo.git("fetch", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance",
                 origin, f"{REF}:refs/remotes/origin/main", timeout=60)
        candidate = repo.git("rev-parse", "--verify", "refs/remotes/origin/main").decode("ascii").strip()
    except UpdateError as exc:
        raise Stop("获取 main 失败，请检查网络和 Git 凭据。离线请运行 npm run start:offline（--no-pull）。") from exc
    if current == candidate:
        print("main 已是最新版本。")
        return
    if repo.git("rev-list", "--max-count=1", current, "--not", candidate):
        raise Stop("本地 main 有独立提交，无法安全快进，请先核对分支历史。")
    changes = set(repo.git("diff", "--name-only", "-z", "--no-renames", current, candidate).split(b"\0"))
    check_private_paths(repo, candidate, new_rules=b".gitignore" in changes)
    backup(repo)
    # Same local checks and --ff-only --no-autostash --no-overwrite-ignore as the web updater.
    repo.apply(Offer(current, candidate, "manual"))
    print(f"main 已快进到 {candidate[:10]}。")
    if changes & DEPENDENCIES:
        files = "、".join(path.decode() for path in sorted(changes & DEPENDENCIES))
        raise Stop(f"{files} 已变更。" + GUIDE)
    if changes & LAUNCHER:
        raise Stop("启动器已更新，请重新运行 npm start。")
    if repo.local() != (candidate, origin):
        raise Stop("更新后本地版本或远端已变化，请检查 git status。")
    check_private_paths(repo, candidate)


def check_install(root):
    for entry in ("scripts/dev-api.cmd", "scripts/dev-web.cmd", "backend/app/main.py",
                  "frontend/package.json", "frontend/index.html", "frontend/vite.config.ts"):
        if not (root / entry).is_file():
            raise Stop(f"缺少 {entry}，请检查仓库是否完整。")
    for tool in ("node.exe", "npm.cmd"):
        if not shutil.which(tool):
            raise Stop(f"找不到 {tool}，请检查 Node.js 安装和 PATH。")
    modules = root / "frontend/node_modules"
    if not (modules / ".bin/vite.cmd").is_file() or any(
        not (modules / package / "package.json").is_file()
        for package in ("vite", "@vitejs/plugin-vue", "vue", "vue-router")
    ):
        raise Stop("缺少前端依赖。" + GUIDE)
    try:
        import fastapi, sqlite3, uvicorn  # noqa: F401
    except ImportError as exc:
        raise Stop("缺少后端依赖或 .venv 不完整。" + GUIDE) from exc


def open_window(root, script):
    # Use only fixed relative commands. The checkout path never goes through cmd parsing.
    cmd = Path(os.environ["SystemRoot"]) / "System32/cmd.exe"
    env = os.environ.copy()
    env.pop("HUB_API_PORT", None)
    return subprocess.Popen([cmd, "/d", "/v:off", "/k", "scripts\\" + script],
                            cwd=root, env=env, creationflags=subprocess.CREATE_NEW_CONSOLE)


def responds(port, path):
    # Direct loopback only, without system proxies or redirects.
    connection = HTTPConnection(HOST, port, timeout=1)
    try:
        connection.request("GET", path)
        response = connection.getresponse()
        if response.status != 200:
            return False
        body = response.read(65536)
        if path == "/api/health":
            return json.loads(body) == {"status": "ok"}
        return b'name="hub-ui"' in body and b"/src/main.ts" in body
    except (OSError, HTTPException, ValueError):
        return False
    finally:
        connection.close()


def wait_ready(windows, label):
    failed = label
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        for service, process in windows.items():
            if process.poll() is not None:
                raise Stop(f"{service}窗口已退出，请检查启动日志。")
        if not responds(API, "/api/health"):
            failed = "后端"
        elif label == "前端" and not responds(WEB, "/"):
            failed = "前端首页"
        elif label == "前端" and not responds(WEB, "/api/health"):
            failed = "前端 API 代理"
        else:
            return
        time.sleep(0.4)
    raise Stop(f"{failed}未通过响应检查，请查看服务窗口日志。")


def start(repo, offline):
    with reserve(API) as api, reserve(WEB) as web:
        update(repo, offline)
        check_install(repo.root)
        windows = {}
        try:
            for label, port, script in (("后端", api, "dev-api.cmd"), ("前端", web, "dev-web.cmd")):
                port.close()
                print(f"正在启动{label}…", flush=True)
                windows[label] = open_window(repo.root, script)
                wait_ready(windows, label)
                print(f"{label}已就绪。")
        except (OSError, Stop, KeyboardInterrupt):
            if windows:
                print(f"已打开过{'、'.join(windows)}窗口，请在仍运行的窗口按 Ctrl+C 停服后重试。")
            raise
    print(f"启动成功，请打开 http://{HOST}:{WEB}/ 。停止时在两个服务窗口分别按 Ctrl+C。")


def main(args):
    if args not in ([], ["--no-pull"]):
        print(r"用法：npm start 或 npm run start:offline，也可用 .\scripts\start.cmd [--no-pull]")
        return 1
    try:
        start(Checkout(ROOT), bool(args))
    except (Stop, UpdateError, OSError, KeyboardInterrupt) as exc:
        print(f"启动未完成。{str(exc) or '操作已取消。'}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
