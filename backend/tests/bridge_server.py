"""Reproducible loopback browser fixture with a real, restartable account store."""
from pathlib import Path
import sys

import uvicorn

from backend.app.auth.store import Accounts
from backend.app.main import create_app
from backend.app.modules.bridge import engine, routes


def deal(number, level, *, human_seat):
    return engine.new_board(number, level, seed=number - 1, human_seat=human_seat)


if __name__ == "__main__":
    database = Path(sys.argv[1])
    if sys.argv[2] == "fresh":
        Accounts(database).initialize_admin(sys.stdin.readline().rstrip())
    routes.new_board = deal
    uvicorn.run(create_app(database, ui_port=5183), host="127.0.0.1", port=8775, proxy_headers=False, access_log=False)
