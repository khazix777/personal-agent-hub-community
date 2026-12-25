import json
from random import Random
from uuid import uuid4

from backend.app.db import transaction
from backend.app.main import create_app
from backend.app.modules.poker.bots import decide
from backend.app.modules.poker.engine import act, deal, human_view, observe
from backend.app.modules.poker.routes import prepare
from backend.tests.clients import admin_client, local_client


def client_at(path, hand):
    with transaction(path) as db:
        prepare(db)
        db.execute("INSERT INTO poker_table VALUES (1, 1, ?)", (json.dumps(hand.snapshot()),))
    return admin_client(path, headers={"X-Hub-Poker-Turns": "1"})


def test_ordered_public_turns_match_each_actual_decision(tmp_path):
    hand = deal(rng=Random(51))
    for i in (3, 4):
        act(hand, i, "call")
    path = tmp_path / "hand.db"
    client = client_at(path, hand)
    command = {"action": "call", "version": 1, "id": str(uuid4())}
    result = client.post("/api/poker/actions", json=command).json()
    act(hand, 0, "call")
    seen = []
    for frame in result["turns"]:
        assert frame == observe(hand, 0)
        seat = frame["actor"]
        assert seat and not frame["done"] and not frame["actions"]
        assert all(not s["cards"] for s in frame["seats"][1:])
        assert "deck" not in frame and frame["pots"] == []
        kind, amount = decide(observe(hand, seat), seat)
        seen.append(kind)
        act(hand, seat, kind, amount)
    assert len(seen) >= 2 and "check" in seen
    assert result["hand"] == human_view(hand, 0)
    committed = {"version": 2, "hand": result["hand"]}
    assert client.get("/api/poker/table").json() == committed
    restarted = local_client(create_app(path), cookies=client.cookies, headers={"X-Hub-Poker-Turns": "1"})
    assert restarted.post("/api/poker/actions", json=command).json() == committed


def test_no_thinking_frames_for_automatic_runout(tmp_path):
    hand = deal([10, 5, 10, 0, 0], rng=Random(17))
    assert hand.actor == 0
    client = client_at(tmp_path / "hand.db", hand)
    result = client.post("/api/poker/actions", json={"action": "call", "version": 1, "id": str(uuid4())}).json()
    assert "turns" not in result
    assert result["hand"]["done"] and len(result["hand"]["board"]) == 5


def test_fold_commits_complete_bot_showdown_once(tmp_path):
    hand = deal(rng=Random(33962))
    for seat in (3, 4):
        act(hand, seat, "call")
    client = client_at(tmp_path / "spectate.db", hand)
    cmd = {"action": "fold", "version": 1, "id": str(uuid4())}
    result = client.post("/api/poker/actions", json=cmd).json()
    act(hand, 0, "fold")
    for frame in result["turns"]:
        assert frame == observe(hand, 0) and frame["actor"] != 0
        assert frame["seats"][0]["folded"] and not frame["done"]
        assert all(not s["cards"] for s in frame["seats"][1:])
        seat = hand.actor
        kind, amount = decide(observe(hand, seat), seat)
        act(hand, seat, kind, amount)
    assert hand.done and len(hand.board) == 5
    assert sum(s.stack for s in hand.seats) == 2500 and hand.seats[0].stack == 500
    assert hand.pots == [{"kind": "主池", "amount": 297, "awards": {3: 297}, "reason": "两对"}]
    committed = client.get("/api/poker/table").json()
    assert committed["hand"] == result["hand"]
    assert client.post("/api/poker/actions", json=cmd).json() == committed
