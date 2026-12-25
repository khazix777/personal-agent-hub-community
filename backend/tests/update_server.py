"""Run an isolated Git origin and SQLite store for the browser acceptance test."""
from pathlib import Path
import sys

import uvicorn

from backend.app.auth.store import Accounts
from backend.app.main import create_app
from backend.tests.update_fixture import fixture

if __name__ == "__main__":
    workspace = Path(sys.argv[1])
    checkout = fixture(workspace, Path(__file__).resolve().parents[2] / "frontend")
    database = workspace / "table.sqlite3"
    Accounts(database).initialize_admin(sys.stdin.readline().rstrip())
    app = create_app(database, updater=checkout, ui_port=5184)
    uvicorn.run(app, host="127.0.0.1", port=8776, proxy_headers=False, access_log=False)
