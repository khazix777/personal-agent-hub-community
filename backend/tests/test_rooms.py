import json
from concurrent.futures import ThreadPoolExecutor
from random import Random
from threading import Lock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from backend.app.db import transaction
from backend.app.modules.poker import bankroll
from backend.app.modules.poker.bots import decide
from backend.app.modules.poker.engine import act, deal, human_view, legal, observe, remaining_board
from backend.app.modules.poker.rooms import Order, Rooms
from backend.app.modules.poker.routes import prepare
from backend.app.updates.routes import in_hand
from backend.tests.clients import admin_client
from backend.tests.test_bot_strategy import spot
from backend.tests.test_poker_lifecycle import legacy_save


@pytest.fixture
def club(tmp_path):
    now = [0.]
    rooms = Rooms(tmp_path / "hub.db", Lock(), lambda: now[0], Random(101))
    rooms.start()
    return rooms, now


def view(r, key="pine", watch=False):
    with transaction(r.database) as db:
        return r.view(db, key, watch)


def order(r, key, action):
    return Order(version=view(r, key)["version"], id=uuid4(), action=action)


def step(r, now):
    now[0] += 1.5
    r.tick()


def test_real_clock_resume_and_cross_thread_ticks(club):
    r, now = club
    initial = r.list()
    assert [t["capacity"] for t in initial] == [7, 8, 8]
    assert [t["players"] for t in initial] == [6, 6, 7]
    assert all(t["vacant"] >= 1 for t in initial)
    now[0] = 1.499
    r.tick()
    assert r.list() == initial
    now[0] = 1.5
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(lambda _: r.tick(), range(2)))
    assert [t["version"] for t in r.list()] == [2]*3
    saved = r.list()
    now[0] = 100_000
    r.start()
    r.tick()
    assert r.list() == saved
    assert not in_hand(r.database)


def test_single_membership_leave_no_reset_and_no_private_cards(club):
    r, now = club
    cmd = order(r, "lake", "buy_in")
    queued = r.command("lake", cmd)
    assert r.command("lake", cmd) == queued
    assert queued["room"]["member"] == "waiting"
    assert not queued["hand"]["seats"][0]["cards"] and not queued["hand"]["seats"][7]["dealt"]
    with pytest.raises(HTTPException):
        r.command("pine", order(r, "pine", "buy_in"))
    for _ in range(100):
        step(r, now)
        table = view(r, "lake")
        if table["room"]["member"] == "active":
            break
    h = table["hand"]
    assert all(s["dealt"] for s in h["seats"]) and len(h["seats"][0]["cards"]) == 2
    assert sum(s["stack"] for s in h["seats"]) + h["pot"] == 4000
    assert in_hand(r.database)
    spectated = view(r, "lake", True)["hand"]
    assert not spectated["actions"] and all(not s["cards"] for s in spectated["seats"])
    while view(r, "lake")["hand"]["actor"] != 0:
        step(r, now)
    leaving = r.command("lake", order(r, "lake", "leave"))
    assert leaving["room"]["member"] == "leaving" and not leaving["hand"]["seats"][0]["folded"]
    saved_balance = leaving["hand"]["seats"][0]["stack"]
    r.command("lake", order(r, "lake", "fold"))
    for _ in range(100):
        if view(r, "lake")["hand"]["done"]:
            break
        step(r, now)
    ended = view(r, "lake")
    assert ended["hand"]["done"] and ended["room"]["member"] == "away"
    assert not in_hand(r.database)
    assert ended["room"]["wallet"]["available"] == 4500 + saved_balance
    assert sum(s["stack"] for s in ended["hand"]["seats"]) == 4000
    assert r.command("lake", order(r,"lake","buy_in"))["room"]["wallet"]["reserved"] == 500
    assert r.command("lake", order(r,"lake","leave"))["room"]["member"] == "away"


@pytest.mark.parametrize("players", [6,7,8])
def test_wide_table_rotation_and_side_pots(players):
    rng = Random(102)
    h = deal([20+i*10 for i in range(players)], rng=rng)
    for i in range(players):
        assert h.actor == (3+i) % players
        act(h, h.actor, "check" if "check" in legal(h,h.actor) else "call")
    while not h.done:
        moves = legal(h,h.actor)
        if "raise" in moves:
            act(h,h.actor,"raise",moves["raise"]["max"])
        else:
            act(h,h.actor,"check" if "check" in moves else "call")
    assert len(h.board) == 5 and any("边池" in p["kind"] for p in h.pots)
    assert sum(s.stack for s in h.seats) == sum(20+i*10 for i in range(players))
    assert sum(sum(p["awards"].values()) for p in h.pots) == sum(s.paid for s in h.seats)


def test_learning_uses_public_moves_persists_and_changes_choice(club):
    r, _ = club
    with transaction(r.database) as db:
        _, state, h = r.load(db,"pine")
        for _ in range(30):
            trial = deal(rng=Random(4))
            r.move(state, trial, "raise", 30)
        tendency = state["memory"][1]
        assert 0.05 < tendency < 0.06 and state["memory"][3] == 0
        r.save(db,"pine",state,h)
    r.start()
    with transaction(r.database) as db:
        assert r.load(db,"pine")[1]["memory"][1] == tendency
    # Same private hand, public line, profile and mood. Only experience differs.
    v = spot("8♥ 7♣", "A♠ 8♣ 2♦ 4♥ 9♠", cost=40, pot=100)
    assert decide(v,1)[0] == "fold"
    assert decide(v,1,tendency=tendency)[0] == "call"


@pytest.mark.parametrize("street", [1,2])
def test_practice_review_pure_settlement_only_in_both_apis(club, street):
    r, _ = club
    h = deal(rng=Random(102))
    while h.street < street:
        act(h,h.actor,"check" if "check" in legal(h,h.actor) else "call")
    with pytest.raises(ValueError):
        remaining_board(h)
    while not h.done:
        act(h,h.actor,"fold")
    winner = next(i for i,s in enumerate(h.seats) if not s.folded)
    standard = observe(h,-1)
    assert all(not s["cards"] for s in standard["seats"])
    reviewed = human_view(h,-1)
    assert reviewed["practiceWinner"] == winner and reviewed["seats"][winner]["cards"] == h.seats[winner].cards
    assert not any(s["cards"] for i,s in enumerate(reviewed["seats"]) if i != winner)
    expected = [h.deck[-2], h.deck[-4]] if street == 1 else [h.deck[-2]]
    snapshot = json.loads(json.dumps(h.snapshot()))
    with transaction(r.database) as db:
        prepare(db)
        db.execute("INSERT INTO poker_table VALUES (1,1,?)",(json.dumps(snapshot),))
        _, state, _ = r.load(db,"pine")
        r.save(db,"pine",state,h)
    client = admin_client(r.database)
    for url, version in [("/api/poker",1),("/api/poker/rooms/pine",2)]:
        for _ in range(2):
            res = client.get(url+"/review",params={"version":version})
            assert res.json() == {"version":version,"cards":expected}
            assert res.headers["cache-control"] == "no-store"
        assert client.get(url+"/review",params={"version":version-1}).status_code == 409
    assert client.get("/api/poker/rooms/hill/review?version=1").status_code == 422
    with transaction(r.database) as db:
        assert json.loads(db.execute("SELECT hand FROM poker_table").fetchone()[0]) == snapshot
        assert r.load(db,"pine")[2].snapshot() == snapshot
    assert "deck" not in reviewed and "review" not in reviewed


def test_normal_showdown_and_preflop_fold_have_no_board_review():
    for fold in [True,False]:
        h = deal(rng=Random(11))
        while not h.done:
            act(h,h.actor,"fold" if fold else "check" if "check" in legal(h,h.actor) else "call")
        with pytest.raises(ValueError):
            remaining_board(h)
        assert ("practiceWinner" in human_view(h,-1)) == fold


def test_room_start_keeps_legacy_payload_and_receipt_byte_for_byte(tmp_path):
    recorded = legacy_save()
    dbfile = tmp_path/"old.db"
    raw = json.dumps(recorded["hand"], ensure_ascii=False)
    with transaction(dbfile) as db:
        prepare(db)
        db.execute("INSERT INTO poker_table VALUES(1,?,?)",(recorded["version"],raw))
        db.execute("INSERT INTO poker_receipts VALUES(?,?)",(json.loads(recorded["receipt"])["id"], recorded["receipt"]))
    r = Rooms(dbfile,Lock())
    r.start()
    r.tick()
    with transaction(dbfile) as db:
        assert db.execute("SELECT version,hand FROM poker_table").fetchone() == (recorded["version"],raw)
        assert db.execute("SELECT command FROM poker_receipts").fetchone()[0] == recorded["receipt"]


def test_queued_leave_preserves_all_in_stake_and_restored_balance(club):
    r, now = club
    h = deal([10,500,500,500,500,500,500], rng=Random(22))
    while h.actor != 0:
        act(h,h.actor,"call")
    with transaction(r.database) as db:
        _, state, _ = r.load(db, "pine")
        state.update(member="active")
        bankroll.transfer(db,"fixture:funded-stack",-10)
        r.save(db,"pine",state,h)
    all_in = r.command("pine",order(r,"pine","call"))
    assert all_in["hand"]["seats"][0]["stack"] == 0 and not all_in["hand"]["done"]
    queued = r.command("pine",order(r,"pine","leave"))
    assert queued["room"]["member"] == "leaving" and queued["hand"]["seats"][0]["paid"] == 10
    r.start()
    for _ in range(100):
        step(r, now)
        ended = view(r)
        if ended["hand"]["done"]:
            break
    hero = ended["hand"]["seats"][0]
    assert ended["hand"]["done"] and not hero["folded"] and hero["paid"] == 10
    assert ended["room"]["member"] == "away" and ended["room"]["wallet"]["available"] == 4990 + hero["stack"]
    assert sum(s["stack"] for s in ended["hand"]["seats"]) == 3010


def test_rotating_bot_cashes_out_and_replacement_starts_neutral(club):
    r, _ = club
    with transaction(r.database) as db:
        _, state, h = r.load(db,"pine")
    while not h.done:
        act(h,h.actor,"call" if "call" in legal(h,h.actor) else "check")
    state["incoming"] = 2
    state["memory"][2] = 0.05
    saved = h.snapshot()
    old_stack = h.seats[2].stack
    nxt = r.advance_hand(state,h)
    assert h.snapshot() == saved and nxt.seats[2].generation == 1 and nxt.seats[2].mood == 0
    assert state["memory"][2] == 0 and nxt.seats[2].stack+nxt.seats[2].paid == 500
    assert sum(s.stack+s.paid for s in nxt.seats) == 3000-old_stack+500
    assert str(old_stack) in nxt.arrivals[0] and "买入 500" in nxt.arrivals[1]
