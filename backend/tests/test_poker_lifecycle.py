import json
from random import Random
from uuid import uuid4

import pytest

from backend.app.db import transaction
from backend.app.main import create_app
from backend.app.modules.poker.bots import decide, run_opponents
from backend.app.modules.poker.engine import Hand, act, deal, legal, next_hand, observe
from backend.app.modules.poker.routes import prepare
from backend.tests.clients import admin_client, local_client


def legacy_save():
    """Construct a synthetic save in the earlier table format."""
    hand = deal(rng=Random(42))
    for seat in (3, 4):
        act(hand, seat, "call")
    saved = hand.snapshot()
    del saved["events"], saved["arrivals"]
    for seat in saved["seats"]:
        del seat["mood"], seat["generation"]
    command = dict(id=str(uuid4()), version=0, action="create", amount=None)
    return dict(version=1, hand=saved, receipt=json.dumps(command, separators=(",", ":")))


def test_previous_version_save_and_receipt(tmp_path):
    saved = legacy_save()
    path = tmp_path / "hub.db"
    receipt = json.loads(saved["receipt"])
    with transaction(path) as db:
        prepare(db)
        db.execute("INSERT INTO poker_table VALUES (1,?,?)", (saved["version"], json.dumps(saved["hand"])))
        db.execute("INSERT INTO poker_receipts VALUES (?,?)", (receipt["id"], saved["receipt"]))
    client = admin_client(path)
    old = client.get("/api/poker/table").json()
    assert old["hand"]["seats"][0]["cards"] == saved["hand"]["seats"][0]["cards"]
    assert old["hand"]["events"] == [] and "mood" not in old["hand"]["seats"][1]
    replay = client.post("/api/poker/actions", json=receipt)
    assert replay.json() == old and "x-hub-poker-applied" not in replay.headers
    with transaction(path) as db:
        assert json.loads(db.execute("SELECT hand FROM poker_table").fetchone()[0]) == saved["hand"]
    request = dict(id=str(uuid4()), action="call", version=1)
    result = client.post("/api/poker/actions", json=request)
    assert result.headers["x-hub-poker-applied"] == "1" and result.json()["version"] == 2
    reopened = local_client(create_app(path), cookies=client.cookies)
    assert reopened.get("/api/poker/table").json() == result.json()
    assert reopened.post("/api/poker/actions", json=request).json() == result.json()


def test_replacement_at_next_deal_only():
    h = deal([500, 10, 10, 500, 500], rng=Random(77))
    with pytest.raises(ValueError):
        next_hand(h)
    while not h.done:
        moves = legal(h, h.actor)
        act(h, h.actor, "check" if "check" in moves else "call")
    # Force a representative settled stack distribution for the boundary test.
    h.seats[1].stack, h.seats[2].stack = 0, 40
    h.seats[1].mood, h.seats[2].mood = -3, 3
    old = h.snapshot()
    nxt = next_hand(h, rng=Random(5))
    assert h.snapshot() == old
    assert nxt.number == h.number + 1 and nxt.button == 1
    assert nxt.seats[1].generation == 1 and nxt.seats[1].mood == 0
    assert nxt.seats[2].generation == 0 and nxt.seats[2].mood == 2
    assert nxt.arrivals == ["松跟 · 离桌", "青禾 · 买入 500 虚拟筹码"]
    assert sum(s.stack + s.paid for s in nxt.seats) == sum(s.stack or 500 for s in h.seats)
    assert Hand.restore(nxt.snapshot()).snapshot() == nxt.snapshot()


def test_busted_human_requires_explicit_purchase_and_retry_is_idempotent(tmp_path):
    path = tmp_path / "hub.db"
    h = deal()
    h.done, h.actor = True, None
    h.seats[0].stack, h.seats[1].stack = 0, 0
    with transaction(path) as db:
        prepare(db)
        db.execute("INSERT INTO poker_table VALUES (1,4,?)", (json.dumps(h.snapshot()),))
    client = admin_client(path)
    url = "/api/poker/actions"
    assert client.post(url, json=dict(action="next", version=4, id=str(uuid4()))).status_code == 422
    cmd = dict(action="rebuy", version=4, id=str(uuid4()))
    first = client.post(url, json=cmd)
    assert first.is_success
    new = first.json()["hand"]
    assert new["number"] == 2 and "你 · 买入 500 虚拟筹码" in new["arrivals"]
    replay = client.post(url, json=cmd)
    assert replay.json() == first.json() and "x-hub-poker-applied" not in replay.headers
    assert sum(s["stack"] for s in new["seats"]) + new["pot"] == sum(s.stack or 500 for s in h.seats)


def test_house_fold_and_precise_increment():
    h = deal()
    act(h, 3, "raise", 20)
    act(h, 4, "fold")
    act(h, 0, "call")
    act(h, 1, "raise", 40)
    bet = h.events[-1]
    assert (bet["action"], bet["amount"], bet["total"]) == ("加注至", 35, 40)
    assert [(e["amount"], e["total"]) for e in h.events if e["kind"] == "chips"][:2] == [(5, 5), (10, 10)]
    while h.street == 0:
        act(h, h.actor, "call")
    i = h.actor
    assert {"check", "fold"} <= legal(h, i).keys()
    before = sum(s.paid for s in h.seats)
    act(h, i, "fold")
    assert h.seats[i].folded and sum(s.paid for s in h.seats) == before
    with pytest.raises(ValueError):
        act(h, i, "fold")
    assert [e["index"] for e in h.events if e["kind"] == "board"] == [0, 1, 2]
    assert all(set(e) == {"kind", "seat"} for e in h.events if e["kind"] == "hole")


def test_strong_bot_leads_after_human_check_and_weak_bot_checks():
    h = deal([500, 500, 0, 0, 0], rng=Random(67))
    # Turn: non-button human first, followed by the single opponent.
    h.street, h.button, h.actor, h.price = 2, 1, 0, 0
    h.board = ["K♦", "6♠", "2♥", "9♣"]
    for s in h.seats:
        s.street, s.acted_at = 0, None
    h.seats[1].cards = ["K♠", "K♥"]
    act(h, 0, "check")
    v = observe(h, 1)
    assert decide(v, 1)[0] == "raise"
    h.seats[0].cards, h.deck[:2] = h.deck[:2], h.seats[0].cards
    h.deck.reverse()
    assert observe(h, 1) == v
    run_opponents(h)
    assert h.actor == 0 and h.events[-1]["action"] == "下注至"
    v["seats"][1]["cards"] = ["3♥", "4♠"]
    assert decide(v, 1) == ("check", None)


def test_premium_preflop_and_mood_affect_real_action():
    h = deal()
    v = observe(h, h.actor)
    s = v["seats"][h.actor]
    s["cards"] = ["A♠", "K♦"]
    assert decide(v, h.actor)[0] == "raise"
    s["profile"] = 2
    s["cards"] = ["8♠", "8♦"]
    s["mood"] = 3
    assert decide(v, h.actor)[0] == "raise"
    s["mood"] = -3
    assert decide(v, h.actor)[0] == "call"


def test_pressure_and_result_affect_only_bounded_state():
    h = deal()
    act(h, 3, "raise", 40)
    act(h, 4, "call")
    assert h.seats[4].mood == -1
    for _ in range(3):
        act(h, h.actor, "fold")
    act(h, 3, "check")
    act(h, 4, "fold")
    assert h.done and h.seats[3].mood == 2 and h.seats[4].mood == -3

def test_last_survivor_starts_next_hand_with_four_new_opponents():
    h = deal()
    h.done, h.actor = True, None
    h.seats[0].stack = 2500
    for seat in h.seats[1:]:
        seat.stack = 0
    assert not observe(h, 0)["ended"]
    nxt = next_hand(h, rng=Random(42))
    assert len(nxt.arrivals) == 8
    assert all(s.generation == 1 for s in nxt.seats[1:])
    assert sum(s.stack + s.paid for s in nxt.seats) == 4500
    assert (nxt.button, nxt.small, nxt.big, nxt.actor) == (1, 2, 3, 4)


def test_short_all_in_seat_cannot_voluntarily_fold():
    h = deal([500, 500, 5, 0, 0])
    assert h.seats[2].stack == 0 and legal(h, 2) == {}
    with pytest.raises(ValueError):
        act(h, 2, "fold")
