"""Start a loopback browser fixture at a reproducible table state."""
from functools import partial
import json
from pathlib import Path
from random import Random
import sys

import uvicorn

from backend.app.auth.store import Accounts
from backend.app.db import transaction
from backend.app.main import create_app
from backend.app.modules.poker import routes
from backend.app.modules.poker.engine import act, deal
from backend.app.modules.poker.routes import prepare


def seed(database, scenario):
    if scenario == "bot-turns":
        # A fold, calls, flop checks and a bet before action returns to the human.
        hand = deal(rng=Random(33962))
        for seat in (3, 4):
            act(hand, seat, "call")
    else:
        hand = deal(rng=Random(int(scenario)))
        act(hand, hand.actor, "raise", 500)
        while not hand.done:
            act(hand, hand.actor, "call")
    with transaction(database) as db:
        prepare(db)
        db.execute("INSERT INTO poker_table VALUES (1,1,?)", (json.dumps(hand.snapshot()),))


if __name__ == "__main__":
    database = Path(sys.argv[1])
    scenario = sys.argv[2]
    password = sys.stdin.readline().rstrip()
    if scenario in ("fresh", "restart"):
        # A real deal that reaches showdown and leaves the human a stack.
        routes.deal = partial(routes.deal, rng=Random(0))
    else:
        seed(database, scenario)
    if scenario != "restart":
        Accounts(database).initialize_admin(password)
    uvicorn.run(create_app(database, ui_port=5183), host="127.0.0.1", port=8775, proxy_headers=False, access_log=False)
