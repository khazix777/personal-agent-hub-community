"""Fixed-repository, fast-forward-only updates for an existing development checkout."""
from dataclasses import dataclass
import os
from pathlib import Path
import re
import subprocess

BRANCH = "main"
REF = f"refs/heads/{BRANCH}"
ORIGIN = re.compile(r"https://(?:khazix777@)?github\.com/khazix777/personal-agent-hub-community(?:\.git)?/?")
SHA = re.compile(r"[a-f0-9]{40}")
# Existing presentation sources only. Adding files, changing App.vue, build configuration,
# the update client, or dependencies requires the documented manual workflow.
PRESENTATION = re.compile(
    rb"frontend/src/(?:style\.css|(?:Home|Catalog)\.vue|modules/poker/[A-Za-z0-9_-]+\.(?:css|vue|ts))"
)


class UpdateError(Exception):
    pass


class Manual(UpdateError):
    pass


@dataclass(frozen=True)
class Offer:
    current: str
    candidate: str
    mode: str


class Checkout:
    def __init__(self, root: Path):
        self.root = root.resolve()

    def git(self, *args, timeout=20):
        env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never",
               "GIT_ASKPASS": "", "SSH_ASKPASS": "", "GIT_OPTIONAL_LOCKS": "0"}
        for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY"):
            env.pop(key, None)
        # Never propagate remote output, credentials, or user-controlled command strings to HTTP.
        cmd = ["git", "-c", "credential.interactive=false", "-c", "core.askPass=",
               "-c", "core.hooksPath=" + os.devnull, "-c", "submodule.recurse=false",
               "-c", "protocol.allow=never", "-c", "protocol.https.allow=always",
               "-c", "http.followRedirects=false", "-c", "maintenance.auto=false", "-c", "gc.auto=0", *args]
        try:
            result = subprocess.run(cmd, cwd=self.root, env=env, stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=timeout)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise UpdateError("Git 无法完成操作，请检查本机 Git 或网络。") from exc
        if result.returncode:
            raise UpdateError("Git 操作失败，请检查网络、授权和工作区。")
        return result.stdout

    def head(self):
        if Path(os.fsdecode(self.git("rev-parse", "--show-toplevel")).strip()).resolve() != self.root:
            raise Manual("运行目录与仓库根目录不一致。")
        value = self.git("rev-parse", "--verify", "HEAD").decode("ascii").strip()
        if not SHA.fullmatch(value):
            raise Manual("无法确认当前提交。")
        return value

    def local(self):
        if Path(os.fsdecode(self.git("rev-parse", "--show-toplevel")).strip()).resolve() != self.root:
            raise Manual("运行目录与仓库根目录不一致。")
        if self.git("branch", "--show-current").strip() != BRANCH.encode():
            raise Manual("请先切换到 main 分支。")
        origin = os.fsdecode(self.git("remote", "get-url", "--all", "origin")).strip()
        if not ORIGIN.fullmatch(origin):
            raise Manual("请选择指定的社区仓库。")
        if self.git("ls-remote", "--get-url", origin).strip() != origin.encode():
            raise Manual("远端地址存在重写，请手动核对。")
        if any(entry[:1].islower() or entry.startswith(b"S ")
               for entry in self.git("ls-files", "-v", "-z").split(b"\0") if entry):
            raise Manual("工作区存在跳过检查的跟踪文件。")
        for marker in ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "BISECT_LOG", "sequencer"):
            marker_path = os.fsdecode(self.git("rev-parse", "--git-path", marker)).strip()
            if (self.root / marker_path).exists():
                raise Manual("工作区有未完成的 Git 操作。")
        if self.git("status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=none"):
            raise Manual("工作区有本地改动，请先自行处理。")
        return self.head(), origin

    def remote_head(self, origin):
        fields = self.git("ls-remote", "--exit-code", origin, REF).decode("ascii").split()
        if len(fields) != 2 or fields[1] != REF or not SHA.fullmatch(fields[0]):
            raise Manual("无法确认远端 main 分支。")
        return fields[0]

    def inspect(self):
        current, origin = self.local()
        candidate = self.remote_head(origin)
        if candidate == current:
            return Offer(current, candidate, "current")
        self.git("fetch", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head",
                 "--no-auto-maintenance", origin, REF)
        if self.git("rev-list", "--max-count=1", current, "--not", candidate).strip():
            return Offer(current, candidate, "manual")
        raw = self.git("diff", "--raw", "-z", "--no-renames", "--no-ext-diff", current, candidate)
        fields = raw.split(b"\0")[:-1]
        for meta, path in zip(fields[::2], fields[1::2], strict=True):
            old, new, _, _, change = meta.split()
            if (old, new, change) != (b":100644", b"100644", b"M") or not PRESENTATION.fullmatch(path):
                return Offer(current, candidate, "manual")
        return Offer(current, candidate, "ready")

    def apply(self, offer):
        current, _ = self.local()
        if current != offer.current:
            raise Manual("本地版本已变化，请重新检查。")
        try:
            self.git("merge", "--ff-only", "--no-autostash", "--no-overwrite-ignore",
                     "--no-edit", offer.candidate)
            if self.head() != offer.candidate:
                raise UpdateError("更新后提交不匹配。")
        except UpdateError as exc:
            raise Manual("更新未获确认，请检查 git status 和 git log -1。") from exc
