"""Generate a self-contained synthetic report for the browser smoke test."""
import sys

if __name__ == "__main__" and not (sys.flags.isolated and sys.flags.no_site):
    sys.exit("Use python3 -I -S to run this fixture.")

import os
from pathlib import Path
import stat
import subprocess
from tempfile import TemporaryDirectory

SCANNER = Path(__file__).resolve().parents[1] / "scan.py"
FILES = {
    'service/cards.py': '''from fastapi import FastAPI
from service.store import read_cards

app = FastAPI()

@app.get("/api/cards")
def list_cards():
    return read_cards()

@app.post("/api/cards")
def save_card():
    return True
''',
    'service/store.py': '''import os

def read_cards():
    shelf = os.getenv("SHELF_NAME", "REDACT_THIS")
    return load_shelf(shelf)
''',
    'web/cards.ts': '''// ATLAS_SAMPLE_47
export async function loadCards() {
  return fetch("/api/cards")
}

export function saveCard() {
  return fetch("/api/cards", {method:"POST"})
}
''',
    'tests/test_cards.py': '''def test_list(client):
    assert client.get("/api/cards").status_code == 200
''',
}


def generate(destination):
    parent = destination.parent
    if (destination.suffix != ".json" or os.path.lexists(destination) or parent == Path("/")
            or parent.resolve() != parent or not parent.is_dir()
            or (parent.stat().st_mode & 0o022 and not parent.stat().st_mode & stat.S_ISVTX)):
        sys.exit("请选择可信临时目录下的全新 .json 文件。")

    with TemporaryDirectory(prefix="atlas-fixture-", dir=parent) as folder:
        project = Path(folder)
        env = dict(PATH="/usr/bin:/bin", GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
                   GIT_ALLOW_PROTOCOL="", GIT_ATTR_NOSYSTEM="1", TMPDIR=str(parent),
                   GIT_AUTHOR_DATE="2001-01-01T00:00:00+00:00", GIT_COMMITTER_DATE="2001-01-01T00:00:00+00:00")

        def git(*args):
            subprocess.run(["git", "-c", "core.hooksPath=" + os.devnull, "-c", "protocol.allow=never",
                            "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", *args],
                           env=env, cwd=project, timeout=10, check=True)

        git("init", "-q", "--template=")
        for path, content in FILES.items():
            target = project / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
        git("add", "--", *FILES)
        git("commit", "-qm", "synthetic base")
        (project / "service/cards.py").write_text(FILES["service/cards.py"].replace(
            "    return read_cards()", "    try:\n        return read_cards()\n    except TimeoutError:\n        return []"
        ), encoding="utf-8")
        (project / "web/cards.ts").write_text(FILES["web/cards.ts"] +
            '\nexport function loadSummary() {\n  return fetch("/api/summary")\n}\n', encoding="utf-8")
        git("add", "--", *FILES)
        git("commit", "-qm", "synthetic head")
        subprocess.run([sys.executable, "-I", "-S", SCANNER, "--include", ".", "--base", "HEAD~1",
                        "--ref", "HEAD", "--task", "list_cards 超时", "--out", destination],
                       cwd=project, env=env, timeout=20, check=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 -I -S browser_report.py NEW_REPORT.json")
    generate(Path(sys.argv[1]).absolute())
