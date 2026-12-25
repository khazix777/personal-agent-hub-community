"""Real room scheduler and HTTP stack with the acceptance clock in milliseconds."""
import json
from pathlib import Path
from random import Random
import sys
from unittest.mock import patch

import uvicorn

from backend.app.auth.store import Accounts
from backend.app.db import transaction
from backend.app.main import create_app
from backend.app.modules.poker.engine import act, deal, legal
from backend.app.modules.poker.rooms import Rooms
from backend.app.modules.poker.routes import prepare

if __name__ == "__main__":
    base = Path(sys.argv[1])
    database = base / "rooms.sqlite3"
    h = deal(rng=Random(36))  # Small blind holds 7♦ 2♣ and wins by folds below.
    h.number = 102
    while h.street == 0:
        act(h, h.actor, "check" if "check" in legal(h,h.actor) else "call")
    # A real flop wager followed by folds, leaving an uncalled refund.
    act(h, h.actor, "raise", 20)
    while not h.done:
        act(h, h.actor, "fold")
    with transaction(database) as db:
        prepare(db)
        db.execute("INSERT INTO poker_table VALUES(1,101,?)", (json.dumps(h.snapshot()),))
    Accounts(database).initialize_admin(sys.stdin.readline().rstrip())
    with patch("backend.app.main.Rooms", lambda db, lock: Rooms(db, lock, lambda: (base/"clock").stat().st_size/1000, Random(101))):
        app = create_app(database, ui_port=5183)
    uvicorn.run(app, host="127.0.0.1", port=8775, proxy_headers=False, access_log=False)
