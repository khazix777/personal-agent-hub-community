import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from random import Random
from threading import Lock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from backend.app.db import transaction
from backend.app.modules.poker import bankroll
from backend.app.modules.poker.engine import act, deal, legal
from backend.app.modules.poker.rooms import Order, Rooms
from backend.tests.test_rooms import order, view


def entries(r):
    with transaction(r.database) as db:
        rows = db.execute("SELECT event,delta FROM poker_wallet_entries").fetchall()
        assert sum(delta for _,delta in rows) == bankroll.summary(db)["available"]
        return dict(rows)


def passive(h):
    act(h, h.actor, "check" if "check" in legal(h,h.actor) else "call")


@pytest.mark.parametrize("member", ["away", "waiting", "active", "leaving", "settled"])
def test_pre_wallet_migration_and_cashout(tmp_path, member):
    path = tmp_path/"hub.db"
    r = Rooms(path,Lock(),clock=lambda:0)
    # Pre-wallet rooms stored a separate balance even when it described the
    # stack at the *start* of a hand. Preserve the actual pot and seat instead.
    h = deal([320]+[500]*6,rng=Random(93))
    while h.actor != 0:
        passive(h)
    passive(h)
    if member in ("away","waiting","settled"):
        while not h.done:
            passive(h)
    old = json.loads(json.dumps(h.snapshot()))
    inherited = 730
    receipt = Order(id=uuid4(),version=4,action="join")
    with transaction(path) as db:
        db.execute("CREATE TABLE poker_rooms(id TEXT PRIMARY KEY,version INTEGER,due REAL,state TEXT)")
        db.execute("CREATE TABLE room_receipts(id TEXT PRIMARY KEY,room TEXT,payload TEXT)")
        db.execute("INSERT INTO room_receipts VALUES(?,?,?)",(str(receipt.id),"pine",receipt.model_dump_json()))
        for room, amount in [("pine",inherited),("lake",500),("hill",274)]:
            mode = "active" if member=="settled" else member
            state = dict(hand=old, member=mode if room=="pine" else "away",
                         balance=amount,memory=[0.]*7,incoming=None)
            db.execute("INSERT INTO poker_rooms VALUES(?,5,0,?)",(room,json.dumps(state)))
    r.start()
    r.start()
    with transaction(path) as db:
        assert r.load(db,"pine")[2].snapshot() == old
    snap = r.command("pine",receipt)  # old action retry does not transfer again
    wallet = snap["room"]["wallet"]
    available = 5774 + (inherited if member=="away" else 0)
    assert wallet["available"] == available
    assert wallet["reserved"] == (inherited if member=="waiting" else 0)
    assert wallet["stack"] == (h.seats[0].stack if member in ("active","leaving","settled") else 0)
    assert wallet["total"] == wallet["available"]+wallet["reserved"]+wallet["stack"]
    assert ("import:pine" in entries(r)) == (member=="away")
    if member=="waiting":
        # The already allocated legacy amount goes back once on cancellation.
        cmd = order(r,"pine","leave")
        r.command("pine",cmd)
        assert r.command("pine",cmd)["room"]["wallet"]["available"] == available + inherited
    elif member in ("active","leaving","settled"):
        if member != "leaving":
            r.command("pine",order(r,"pine","leave"))
        with transaction(path) as db:
            _,state,hand = r.load(db,"pine")
            while not hand.done:
                r.move(state,hand,"check" if "check" in legal(hand,hand.actor) else "call",None)
            r.save(db,"pine",state,hand)
        r.start()
        assert view(r)["room"]["wallet"]["available"] == available+hand.seats[0].stack
        assert view(r)["room"]["wallet"]["stack"] == 0
        entries(r)


def test_competing_buy_ins_and_duplicate_refunds(tmp_path):
    r = Rooms(tmp_path/"hub.db",Lock())
    r.start()
    cmds = {key:order(r,key,"buy_in") for key in ("pine","lake")}
    def buy(key):
        try:
            Rooms(r.database,Lock()).command(key,cmds[key])
            return key
        except HTTPException as error:
            assert error.status_code==409
    with ThreadPoolExecutor(2) as executor:
        winners = list(filter(None, executor.map(buy,cmds)))
    assert len(winners)==1
    key, = winners
    assert r.command(key,cmds[key])["room"]["wallet"]["available"] == 4500
    cancel = order(r,key,"leave")
    with ThreadPoolExecutor(2) as executor:
        results = list(executor.map(lambda _: Rooms(r.database,Lock()).command(key,cancel), range(2)))
    assert results[0]==results[1]
    assert results[0]["room"]["wallet"] == dict(available=5000,reserved=0,stack=0,total=5000)
    with pytest.raises(HTTPException):
        r.command(key,cmds[key].model_copy(update={"id":uuid4()}))  # stale version
    with pytest.raises(HTTPException):
        r.command("hill",cancel)  # same UUID, wrong room
    assert len(entries(r)) == 3


def test_bust_rebuy_and_insufficient_funds(tmp_path):
    r = Rooms(tmp_path/"hub.db",Lock())
    r.start()
    with transaction(r.database) as db:
        _,state,h = r.load(db,"pine")
        state["member"] = "active"
        h.done, h.actor, h.seats[0].stack = True,None,0
        r.save(db,"pine",state,h)
        bankroll.transfer(db,"fixture:earlier-losses",-4500)
    cmd = order(r,"pine","rebuy500")
    first = r.command("pine",cmd)
    assert r.command("pine",cmd)==first
    hero = first["hand"]["seats"][0]
    assert hero["stack"] + hero["paid"] == 500 and first["room"]["wallet"]["available"]==0
    with transaction(r.database) as db:
        _,state,h = r.load(db,"pine")
        h.done, h.actor, h.seats[0].stack = True,None,0
        r.save(db,"pine",state,h)
    for action in ("rebuy500","next"):
        with pytest.raises(HTTPException):
            r.command("pine",order(r,"pine",action))
    r.command("pine",order(r,"pine","leave"))
    with pytest.raises(HTTPException):
        r.command("hill",order(r,"hill","buy_in"))
    before = entries(r)
    r.start()
    assert view(r)["room"]["wallet"]["total"] == 0 and entries(r)==before


def test_receipt_failure_rolls_back_wallet_ledger_and_seat(tmp_path):
    r = Rooms(tmp_path/"hub.db",Lock())
    r.start()
    cmd = order(r,"pine","buy_in")
    with transaction(r.database) as db:
        db.execute("""CREATE TRIGGER fail_receipt BEFORE INSERT ON room_receipts BEGIN
                      SELECT RAISE(ABORT,'simulated failure'); END""")
    with pytest.raises(sqlite3.IntegrityError):
        r.command("pine",cmd)
    assert view(r)["room"]["member"]=="away" and entries(r)=={"initial":5000}
    with transaction(r.database) as db:
        db.execute("DROP TRIGGER fail_receipt")
    snap = r.command("pine",cmd)
    assert snap["room"]["wallet"]["available"]==4500 and snap["room"]["wallet"]["reserved"]==500


def test_funded_seat_cannot_top_up_next_preserves_stack_and_leave_pays_once(tmp_path):
    r = Rooms(tmp_path/"hub.db", Lock(), rng=Random(0))
    r.start()
    r.command("pine",order(r,"pine","buy_in"))
    with transaction(r.database) as db:
        _,state,h = r.load(db,"pine")
        while not h.done:
            passive(h)
        h = r.advance_hand(state,h)
        while not h.done:
            passive(h)
        payout = h.seats[0].stack
        assert payout > 0 and payout != 500
        r.save(db,"pine",state,h)
    settled = view(r)["room"]["wallet"]
    assert settled == dict(available=4500,reserved=0,stack=payout,total=4500+payout)
    with pytest.raises(HTTPException):
        r.command("pine",order(r,"pine","rebuy500"))
    nxt = r.command("pine",order(r,"pine","next"))
    hero = nxt["hand"]["seats"][0]
    assert hero["stack"]+hero["paid"]==payout and nxt["room"]["wallet"]["available"]==4500
    with transaction(r.database) as db:
        _,state,h = r.load(db,"pine")
        while not h.done:
            passive(h)
        r.save(db,"pine",state,h)
    leave = order(r,"pine","leave")
    result = r.command("pine",leave)
    assert result["room"]["wallet"]["available"]==4500+h.seats[0].stack
    assert result["room"]["wallet"]["stack"]==0
    r.start()
    assert r.command("pine",leave)==result
    assert len(entries(r))==3


def test_queued_leave_cashes_out_after_gift_and_retry_across_restart(tmp_path):
    r = Rooms(tmp_path/"hub.db", Lock(), clock=lambda: 0)
    r.start()
    r.command("pine", order(r, "pine", "buy_in"))
    with transaction(r.database) as db:
        _, state, _ = r.load(db, "pine")
        state.update(member="active", reserved=0)
        h = deal([500, 0, 500, 0, 0, 0, 0], rng=Random(215))
        assert h.actor == 0 and h.seats[2].cards == ["2♥", "7♦"]
        r.save(db, "pine", state, h)
    r.command("pine", order(r, "pine", "leave"))
    fold = order(r, "pine", "fold")
    settled = r.command("pine", fold)
    assert settled["hand"]["gift"] == dict(winner=2, rate=88, total=88,
                                           payments=[dict(seat=0, amount=88)])
    assert settled["room"]["member"] == "away"
    assert settled["room"]["wallet"]["available"] == 4500 + 495 - 88
    assert len(entries(r)) == 3
    r.start()
    r.tick()
    assert r.command("pine", fold) == settled
    assert len(entries(r)) == 3
