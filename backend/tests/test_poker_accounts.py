"""Independent HTTP sessions sharing one app and disposable SQLite stores."""
from concurrent.futures import ThreadPoolExecutor
import json
from random import Random
from threading import Lock
from uuid import uuid4

import pytest

from backend.app.auth.store import Accounts
from backend.app.db import transaction
from backend.app.main import create_app
from backend.app.modules.poker import bankroll, engine, routes
from backend.app.modules.poker.rooms import Order, Rooms
from backend.tests.clients import admin_client, local_client, register


def command(action, version):
    return {"id": str(uuid4()), "action": action, "version": version}


def game_path(accounts, client):
    return accounts.game_path(accounts.lookup(client.cookies["hub_session"]))


def lobby(client):
    response = client.get("/api/poker/rooms")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    return {room["key"]: room for room in response.json()}


def test_users_before_admin_cannot_claim_legacy_or_each_others_game(tmp_path):
    database = tmp_path / "hub.sqlite3"
    accounts = Accounts(database)
    legacy = Rooms(database, Lock(), rng=Random(11))
    legacy.start()
    with transaction(database) as db:
        routes.prepare(db)
        hand = engine.deal(rng=Random(2))
        for seat in (3, 4):
            engine.act(hand, seat, "call")
        db.execute("INSERT INTO poker_table VALUES (1,42,?)", (json.dumps(hand.snapshot()),))
        bankroll.transfer(db, "old:win", 127)
        _, state, saved = legacy.load(db, "hill")
        state["memory"][2] = 0.05
        legacy.save(db, "hill", state, saved)
    queue = command("buy_in", 2)
    held = legacy.command("hill", Order(**queue))
    old_bytes = database.read_bytes()

    app = create_app(database)
    first, second = register(app, "player_one"), register(app, "player_two")
    for client in (first, second):
        assert client.get("/api/poker/table").json() == {"version": 0, "hand": None}
        assert all(room["member"] == "away" and room["wallet"]["available"] == 5000
                   for room in lobby(client).values())
    assert len({database, game_path(accounts, first), game_path(accounts, second)}) == 3

    # Identical operation IDs in simultaneous requests must be local to the player's own ledger.
    buy = command("buy_in", 1)
    create = command("create", 0)

    def play(client, key):
        room = client.post(f"/api/poker/rooms/{key}/actions", json=buy)
        assert room.status_code == 200 and room.json()["room"]["wallet"]["available"] == 4500
        started = client.post("/api/poker/actions", json=create)
        assert started.status_code == 200 and started.headers["X-Hub-Poker-Applied"] == "1"

    with ThreadPoolExecutor(2) as pool:
        list(pool.map(play, [first, second], ["pine", "lake"]))
    assert first.post("/api/poker/rooms/pine/actions", json=command("leave", 2)).status_code == 200
    assert second.post("/api/poker/actions", json=command("fold", 1)).status_code == 200
    assert database.read_bytes() == old_bytes

    admin = admin_client(database)
    assert admin.post("/api/poker/rooms/hill/actions", json=queue).json() == held
    assert admin.get("/api/poker/table").json() == {
        "version": 42, "hand": engine.human_view(hand, 0)}
    restarted = create_app(database)
    for original, version, available, occupied, memory in [
        (admin, 42, 4627, ["hill"], 0.05), (first, 1, 5000, [], 0), (second, 2, 4500, ["lake"], 0)
    ]:
        current = local_client(restarted, cookies=original.cookies)
        rooms = lobby(current)
        assert [k for k, r in rooms.items() if r["member"] != "away"] == occupied
        assert rooms["pine"]["wallet"]["available"] == available
        assert rooms == lobby(original)
        restored = current.get("/api/poker/table").json()
        assert restored == original.get("/api/poker/table").json()
        assert restored["version"] == version
        with transaction(game_path(accounts, current)) as db:
            assert legacy.load(db, "hill")[1]["memory"][2] == memory

    peer = accounts.lookup(second.cookies["hub_session"]).id
    forged = f"?user_id={peer}&username=khazix777&role=admin"
    for path in ("table", "rooms", "rooms/hill"):
        url = "/api/poker/" + path
        assert first.get(url + forged).json() == first.get(url).json()
    assert first.post("/api/poker/actions", json={**command("fold", 1), "user_id": 1}).status_code == 422
    assert first.get(f"/api/poker/rooms/{peer}").status_code == 403
    assert first.get("/api/poker/table").json()["version"] == 1


@pytest.mark.parametrize("admin", [False, True])
def test_only_own_cards_visible_on_turn_and_retry(tmp_path, monkeypatch, admin):
    database = tmp_path / "hub.sqlite3"
    client = admin_client(database) if admin else register(create_app(database), "guest")
    client.headers.update({"X-Hub-Poker-Turns": "1", "X-Hub-Role": "admin"})
    monkeypatch.setattr(routes, "deal", lambda: engine.deal(rng=Random(0)))

    def check_view(response):
        assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
        data = response.json()
        hand = data["hand"]
        assert hand["actor"] == 0 and hand["actions"] and hand["seats"][0]["cards"]
        assert all(not seat["cards"] for seat in hand["seats"][1:])
        assert '"deck"' not in response.text
        return hand

    for version, action in enumerate(("create", "call")):
        cmd = command(action, version)
        result = client.post("/api/poker/actions", json=cmd)
        hand = check_view(result)
        assert result.json()["turns"]
        assert all(not seat["cards"] for frame in result.json()["turns"] for seat in frame["seats"][1:])
        assert check_view(client.get("/api/poker/table")) == hand
        assert check_view(client.post("/api/poker/actions", json=cmd)) == hand

    # Put a real seven-seat club game at the human turn with a funded seat.
    path = game_path(Accounts(database), client)
    url = "/api/poker/rooms/pine"
    with transaction(path) as db:
        rooms = Rooms(path, Lock())
        _, state, _ = rooms.load(db, "pine")
        state["member"] = "active"
        bankroll.transfer(db, "fixture:seat", -500)
        table = engine.deal([500] * 7, rng=Random(37))
        while table.actor != 0:
            engine.act(table, table.actor, "call")
        rooms.save(db, "pine", state, table)
    check_view(client.get(url))
    watch = client.get(url + "?watch=1").json()["hand"]
    assert not watch["actions"] and all(not s["cards"] for s in watch["seats"])
    leave = command("leave", 2)
    pending = check_view(client.post(url + "/actions", json=leave))
    assert check_view(client.post(url + "/actions", json=leave)) == pending
    assert check_view(client.get(url)) == pending
    assert client.post(url + "/actions", json={**command("fold", 3), "role": "admin"}).status_code == 422


def test_practice_review_uses_only_the_callers_settled_hand(tmp_path):
    database = tmp_path / "hub.sqlite3"
    owner = admin_client(database)
    guest = register(owner.app, "guest")
    # Both users have the same versions and room keys but different saved shuffles.
    expected = []
    for client, seed in ((owner, 19), (guest, 23)):
        assert client.get("/api/poker/table").status_code == 200
        hand = engine.deal(rng=Random(seed))
        while hand.street == 0:
            action = "check" if "check" in engine.legal(hand, hand.actor) else "call"
            engine.act(hand, hand.actor, action)
        while not hand.done:
            engine.act(hand, hand.actor, "fold")
        expected.append(engine.remaining_board(hand))
        path = game_path(Accounts(database), client)
        rooms = Rooms(path, Lock())
        with transaction(path) as db:
            db.execute("INSERT INTO poker_table VALUES (1,2,?)", (json.dumps(hand.snapshot()),))
            _, state, _ = rooms.load(db, "pine")
            rooms.save(db, "pine", state, hand)
    assert expected[0] != expected[1]
    for path in ("/api/poker/review", "/api/poker/rooms/pine/review"):
        assert owner.get(path, params={"version": 2}).json() == {"version": 2, "cards": expected[0]}
        response = guest.get(path, params={"version": 2, "username": "khazix777", "role": "admin"})
        assert response.json() == {"version": 2, "cards": expected[1]}
        assert response.headers["cache-control"] == "no-store"
