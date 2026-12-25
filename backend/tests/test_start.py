"""Exercise the Windows launcher with disposable Git history and no user services."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
from unittest.mock import Mock, call

import pytest

from backend.tests.update_fixture import LocalRemote, URL, candidate, git
from scripts import start


@pytest.fixture
def hub(tmp_path, monkeypatch):
    upstream = tmp_path / "remote"
    root = tmp_path / "个人 Hub & saves"
    upstream.mkdir()
    git(upstream, "init", "-b", "main")
    shutil.copy(start.ROOT / ".gitignore", upstream)
    for entry in ("scripts/dev-api.cmd", "scripts/dev-web.cmd", "backend/app/main.py",
                  "frontend/index.html", "frontend/package.json", "frontend/vite.config.ts"):
        dest = upstream / entry
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.touch()
    git(upstream, "add", ".")
    git(upstream, "commit", "-m", "base")
    git(tmp_path, "clone", str(upstream), str(root))
    git(root, "remote", "set-url", "origin", URL)
    repo = LocalRemote(root, upstream)

    for entry in (".bin/vite.cmd", "vue/package.json", "vue-router/package.json",
                  "vite/package.json", "@vitejs/plugin-vue/package.json"):
        dest = root / "frontend/node_modules" / entry
        dest.parent.mkdir(parents=True)
        dest.touch()
    (root / "data/players").mkdir(parents=True)
    (root / "data/players/save.sqlite3").write_bytes(b"save")
    (root / "data/.hidden").write_text("hidden")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(start, "ROOT", root)
    monkeypatch.setattr(start, "Checkout", lambda path: repo if path == root else pytest.fail("wrong root"))
    monkeypatch.setattr(start.shutil, "which", lambda tool: tool)
    # Do not require the real development ports to be free during the test suite.
    with socket.socket() as api, socket.socket() as web:
        for name, sock in (("API", api), ("WEB", web)):
            sock.bind((start.HOST, 0))
            monkeypatch.setattr(start, name, sock.getsockname()[1])
    window = Mock()
    window.return_value.poll.return_value = None
    monkeypatch.setattr(start, "open_window", window)
    monkeypatch.setattr(start, "responds", Mock(return_value=True))
    return repo


def test_update_and_start_once_then_no_duplicate_backup(hub, capsys):
    new = candidate(hub.upstream)
    assert start.main([]) == 0
    assert hub.head() == new == git(hub.root, "rev-parse", "origin/main")
    backup, = (hub.root / "backups").iterdir()
    assert (backup / "data/players/save.sqlite3").read_bytes() == b"save"
    assert (backup / "data/.hidden").read_text() == "hidden"
    assert not git(hub.root, "status", "--porcelain")
    assert start.open_window.call_args_list == [call(hub.root, "dev-api.cmd"), call(hub.root, "dev-web.cmd")]
    assert start.responds.call_args_list == [call(start.API, "/api/health")] * 2 + [
        call(start.WEB, "/"), call(start.WEB, "/api/health")]
    assert "启动成功" in capsys.readouterr().out
    assert start.main([]) == 0
    assert list(backup.parent.iterdir()) == [backup]


def test_no_data_does_not_create_backup(hub):
    (hub.root / "data").rename(hub.root / "data-old")
    new = candidate(hub.upstream)
    assert start.main([]) == 0
    assert hub.head() == new and not (hub.root / "backups").exists()


@pytest.mark.parametrize("excluded", ["data/", "backups/", None])
def test_incoming_ignore_rules_checked_before_backup(hub, excluded):
    rules = hub.upstream / ".gitignore"
    with rules.open("a") as out:
        out.write(f"\n!{excluded}\n" if excluded else "\nextra/\n")
    git(hub.upstream, "commit", "-am", "change ignore rules")
    before = hub.head()
    if excluded:
        assert start.main([]) == 1
        assert hub.head() == before and not (hub.root / "backups").exists()
        start.open_window.assert_not_called()
    else:
        assert start.main([]) == 0
        assert hub.head() != before


@pytest.mark.parametrize("issue", ["dirty", "branch", "origin", "diverged", "fetch", "merge",
                                   "copy", "ignored", "tracked_data", "api_busy", "web_busy"])
def test_fails_closed(hub, issue, monkeypatch, capsys):
    candidate(hub.upstream)
    root = hub.root
    with socket.socket() as occupied:
        if issue == "dirty":
            (root / "notes").write_text("local")
        elif issue == "branch":
            git(root, "switch", "-c", "dev")
        elif issue == "origin":
            git(root, "remote", "set-url", "origin", URL + ".invalid")
        elif issue == "diverged":
            candidate(root, "mine")
        elif issue == "fetch":
            hub.upstream.rename(hub.upstream.with_name("offline"))
        elif issue == "merge":
            (root / ".git/index.lock").touch()
        elif issue == "copy":
            monkeypatch.setattr(shutil, "copytree", Mock(side_effect=OSError("disk full")))
        elif issue == "ignored":
            (root / ".gitignore").write_text("node_modules/\ndata/\n")
            git(root, "commit", "-am", "backups not ignored")
        elif issue == "tracked_data":
            (hub.upstream / "data").mkdir()
            (hub.upstream / "data/owned").touch()
            git(hub.upstream, "add", "-f", "data/owned")
            git(hub.upstream, "commit", "-m", "tracked data")
        elif issue.endswith("_busy"):
            occupied.bind((start.HOST, start.API if issue == "api_busy" else start.WEB))
            occupied.listen()
        before = hub.head()
        assert start.main([]) == 1
        assert hub.head() == before
        assert (root / "data/players/save.sqlite3").read_bytes() == b"save"
        start.open_window.assert_not_called()
        output = capsys.readouterr().out
        assert "启动未完成" in output and "启动成功" not in output
        if issue in ("dirty", "branch", "origin", "ignored", "web_busy", "api_busy"):
            assert "正在获取" not in output
            assert start.main(["--no-pull"]) == 1
            start.open_window.assert_not_called()
        if issue.endswith("_busy"):
            assert "端口" in output and occupied.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN)
        if issue == "copy":
            assert "备份失败" in output and all(p.suffix == ".partial" for p in (root / "backups").iterdir())
        if issue == "merge":
            assert "git status" in output
        if issue == "fetch":
            assert "--no-pull" in output


def test_offline_is_explicit(hub, capsys):
    hub.upstream.rename(hub.upstream.with_name("offline"))
    git(hub.root, "remote", "set-url", "origin", URL.replace("khazix777@", ""))
    assert start.main(["--offline"]) == 1
    start.open_window.assert_not_called()
    assert start.main(["--no-pull"]) == 0
    assert "已选择离线启动" in capsys.readouterr().out
    assert start.open_window.call_count == 2
    assert not (hub.root / "backups").exists()


@pytest.mark.parametrize("path", ["scripts/start.cmd", "scripts/start.py", "backend/requirements.lock",
                                  "frontend/package-lock.json", "package-lock.json"])
def test_updating_launcher_or_dependencies_requires_action(hub, path, capsys):
    new = candidate(hub.upstream, path)
    assert start.main([]) == 1
    assert hub.head() == new
    assert ("启动器已更新" if path.startswith("scripts/") else "同步依赖") in capsys.readouterr().out
    start.open_window.assert_not_called()


@pytest.mark.parametrize("missing", ["scripts/dev-web.cmd", "frontend/node_modules/.bin/vite.cmd", "npm.cmd", "node.exe"])
def test_missing_install(hub, missing, monkeypatch, capsys):
    if "/" in missing:
        (hub.root / missing).unlink()
        if missing.startswith("scripts/"):
            git(hub.root, "commit", "-am", "missing script")
    else:
        monkeypatch.setattr(start.shutil, "which", lambda tool: None if tool == missing else tool)
    assert start.main(["--no-pull"]) == 1
    assert ("前端依赖" if "vite" in missing else missing) in capsys.readouterr().out
    start.open_window.assert_not_called()


@pytest.mark.parametrize("failure", ["api", "web", "proxy", "closed", "lost_api", "page"])
def test_partial_start_never_claims_success_or_kills_windows(hub, failure, monkeypatch, capsys):
    if failure == "closed":
        start.open_window.return_value.poll.return_value = 1
    elif failure == "web":
        start.open_window.side_effect = [start.open_window.return_value, OSError("cannot open")]
    else:
        start.responds.side_effect = lambda port, path: not (
            failure == "api" or (failure == "lost_api" and start.open_window.call_count > 1)
            or (failure == "page" and path == "/")
            or (failure == "proxy" and port == start.WEB and path == "/api/health"))
        now = iter(range(0, 1000, 10))
        monkeypatch.setattr(start.time, "monotonic", lambda: next(now))
        monkeypatch.setattr(start.time, "sleep", lambda _: None)
    assert start.main(["--no-pull"]) == 1
    output = capsys.readouterr().out
    assert "启动成功" not in output and "Ctrl+C" in output
    assert ("后端已就绪" in output) == (failure not in ("api", "closed"))
    assert start.open_window.call_count == (1 if failure in ("api", "closed") else 2)
    if failure in ("lost_api", "api"):
        assert "后端未通过" in output
    if failure == "proxy":
        assert "代理未通过" in output
    start.open_window.return_value.kill.assert_not_called()
    start.open_window.return_value.terminate.assert_not_called()


def test_cmd_uses_existing_entries_and_repo_cwd(monkeypatch):
    root = Path("Hub & saves")
    monkeypatch.setenv("SystemRoot", "Windows")
    monkeypatch.setenv("HUB_API_PORT", "8775")
    monkeypatch.setattr(start.subprocess, "CREATE_NEW_CONSOLE", 16, raising=False)
    popen = Mock()
    monkeypatch.setattr(start.subprocess, "Popen", popen)
    start.open_window(root, "dev-web.cmd")
    args, options = popen.call_args
    assert args[0] == [Path("Windows/System32/cmd.exe"), "/d", "/v:off", "/k", r"scripts\dev-web.cmd"]
    assert options["cwd"] == root and options["creationflags"] == 16
    assert "HUB_API_PORT" not in options["env"]


def test_npm_install_requires_local_uv(tmp_path):
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        pytest.skip("Requires npm")
    for entry in (".npmrc", "package.json", "package-lock.json", "scripts/install.cjs"):
        dest = tmp_path / entry
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(start.ROOT / entry, dest)
    result = subprocess.run([npm, "install", "--offline", "--ignore-scripts=false"], cwd=tmp_path,
                            timeout=30, capture_output=True, env={**os.environ, "npm_config_cache": str(tmp_path / ".cache")})
    assert result.returncode and b"uv 0.13.9" in result.stdout + result.stderr
    assert not (tmp_path / ".venv").exists()


@pytest.mark.skipif(os.name != "nt", reason="Requires Windows cmd.exe and npm.cmd")
def test_windows_cmd_and_npm_entry(tmp_path):
    root = tmp_path / "中文 Hub & saves"
    for entry in ("scripts/start.cmd", "scripts/start.py", "backend/app/updates/checkout.py", "package.json", ".npmrc"):
        dest = root / entry
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(start.ROOT / entry, dest)
    command = [os.environ["ComSpec"], "/d", "/c", "call", root / "scripts/start.cmd", "--no-pull"]
    result = subprocess.run(command, cwd=tmp_path, capture_output=True, timeout=20)
    assert result.returncode and b".venv" in result.stdout

    subprocess.run([sys.executable, "-m", "venv", "--without-pip", root / ".venv"], check=True)
    git(root, "init", "-b", "dev")
    for args in (["start"], ["run", "start:offline"]):
        result = subprocess.run(["npm.cmd", *args], cwd=root, capture_output=True, timeout=20)
        assert result.returncode and "请先切换到 main".encode() in result.stdout
