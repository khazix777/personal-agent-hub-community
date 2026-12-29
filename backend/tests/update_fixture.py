"""Local-only Git fixture used by updater tests; never installed as an application route."""
from pathlib import Path
import shutil
import subprocess

from backend.app.updates.checkout import BRANCH, Checkout

URL = "https://khazix777@github.com/khazix777/personal-agent-hub-community.git"


def git(root, *args):
    return subprocess.check_output(["git", "-c", "user.name=Fixture", "-c",
                                    "user.email=fixture@example.invalid", "-C", str(root), *args],
                                   stderr=subprocess.PIPE).decode().strip()


class LocalRemote(Checkout):
    def __init__(self, root, upstream):
        super().__init__(root)
        self.upstream = upstream

    def git(self, *args, **kwargs):
        if args[0] in ("fetch", "ls-remote") and "--get-url" not in args:
            assert URL in args
            args = ("-c", "protocol.file.allow=always",
                    *(str(self.upstream) if arg == URL else arg for arg in args))
        return super().git(*args, **kwargs)


def fixture(root, frontend=None):
    upstream = root / "upstream"
    upstream.mkdir()
    git(upstream, "init", "-b", BRANCH)
    if frontend:
        shutil.copytree(frontend, upstream / "frontend",
                        ignore=shutil.ignore_patterns("node_modules", "dist", "test-results", "tests"))
    else:
        path = upstream / "frontend/src/style.css"
        path.parent.mkdir(parents=True)
        path.write_text("body { color: green; }\n")
    (upstream / ".gitignore").write_text("node_modules\ndist/\n/.cache/atlas.html\n")
    git(upstream, "add", ".")
    git(upstream, "commit", "-m", "fixture base")
    work = root / "checkout"
    git(root, "clone", str(upstream), str(work))
    git(work, "remote", "set-url", "origin", URL)
    candidate(upstream)
    return LocalRemote(work, upstream)


def candidate(repo, path="frontend/src/style.css"):
    dest = repo / path
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("a", encoding="utf8") as out:
        out.write("\n:root { --fixture-theme: updated; }\n" if path.endswith(".css") else "\nfixture revision\n")
    git(repo, "add", ".")
    git(repo, "commit", "-m", "fixture update")
    return git(repo, "rev-parse", "HEAD")
