from collections import Counter
from copy import deepcopy
from functools import partial
import json
from uuid import uuid4

import pytest
from backend.tests.clients import admin_client, local_client, new_password, register
from backend.app.db import transaction
from backend.app.auth.permissions import ADMIN
from backend.app.auth.routes import COOKIE
from backend.app.auth.store import Accounts
from backend.app.main import create_app
from backend.app.modules.bridge import routes
from backend.app.modules.bridge.bots import choose_bid, choose_card
from backend.app.modules.bridge.engine import (
    DECK, call, controller, duplicate_score, legal_calls, legal_cards,
    new_board, observed, play, winner
)


def auction(g, *bids):
    for bid in bids:
        call(g, bid)


def test_ascending_double_redouble_and_first_declarer():
    g = new_board(seed=1)
    auction(g, "1H")
    assert "X" in legal_calls(g) and "1D" not in legal_calls(g)
    auction(g, "X")
    assert "XX" in legal_calls(g) and "X" not in legal_calls(g)
    auction(g, "XX", "P", "P", "P")
    assert (g["contract"]["declarer"], g["contract"]["dummy"], g["turn"], g["multiplier"]) == (0, 2, 1, 4)
    g = new_board(seed=1)
    auction(g, "1H", "X", "2H", "P", "P", "P")
    assert g["contract"]["bidder"] == 2 and g["contract"]["declarer"] == 0
    assert g["multiplier"] == 1


def test_passed_out_and_dealer_and_vulnerability_rotation():
    g = new_board(2, seed=1)
    assert (g["dealer"], g["vul"]) == (1, "NS")
    auction(g, "P", "P", "P", "P")
    assert g["phase"] == "done" and g["score_ns"] == 0
    assert not legal_calls(g) and not legal_cards(g)
    assert (new_board(16)["dealer"],new_board(16)["vul"]) == (3,"EW")
    assert (new_board(17)["dealer"],new_board(17)["vul"]) == (0,"-")


def test_follow_suit_winner_and_first_lead_reveals_dummy():
    g = new_board(seed=4)
    auction(g, "P", "P", "1H", "P", "P", "P")
    assert g["turn"] == 3 and observed(g,2)["dummy"] is None
    c = next(c for c in legal_cards(g) if any(d[1]==c[1] for d in g["hands"][0])
             and any(d[1]!=c[1] for d in g["hands"][0]))
    play(g,c)
    assert g["turn"] == 0 and controller(g,0) == 2
    assert observed(g,2)["dummy_hand"] == g["hands"][0]
    assert all(d[1]==c[1] for d in legal_cards(g))
    with pytest.raises(ValueError):
        play(g,next(d for d in g["hands"][0] if d[1]!=c[1]))
    cards = [[3,"AS"],[0,"2H"],[1,"KS"],[2,"3H"]]
    assert winner(cards,"NT") == 3
    assert winner(cards,"H") == 2


@pytest.mark.parametrize("level,strain,m,v,won,want",[
    (1,"NT",1,False,7,90),(3,"NT",1,False,9,400),(3,"NT",1,True,10,630),
    (2,"C",2,False,8,180),(2,"S",2,False,9,570),(2,"S",2,True,9,870),
    (2,"H",4,True,9,1240),(6,"NT",1,True,12,1440),(7,"S",1,False,13,1510),
    (4,"S",1,True,8,-200),(4,"S",2,False,6,-800),
    (4,"S",2,True,6,-1100),(4,"S",4,False,7,-1000),
    (4,"D",1,False,11,150),(5,"D",1,True,11,600),(6,"C",1,False,13,940),
    (7,"NT",1,True,13,2220),(1,"NT",2,False,8,280),(1,"NT",4,True,8,1160),
    (3,"NT",4,False,11,1200),(7,"C",4,True,13,2660),(7,"H",4,True,0,-7600),
    (4,"S",2,False,9,-100),(4,"S",2,False,8,-300),(4,"S",2,False,7,-500)
])
def test_law77(level,strain,m,v,won,want):
    assert duplicate_score(level,strain,m,v,won) == want


def test_bots_complete_seeded_deals_with_cards_conserved():
    n = 0
    for seed in range(200):
        g = new_board(seed+1, "club" if seed%2 else "casual",seed)
        assert list(map(len, g["hands"])) == [13] * 4
        assert Counter(card for hand in g["hands"] for card in hand) == Counter(DECK)
        for _ in range(321):
            if g["phase"] == "done":
                break
            actor = controller(g,g["turn"])
            view = observed(g,actor)
            assert "hands" not in view and "seed" not in view
            if view["dummy"] is None:
                assert view["dummy_hand"] == []
            if g["phase"] == "auction":
                call(g, choose_bid(view,legal_calls(g)))
            else:
                seat = g["turn"]
                if not g["current"] and g["tricks"]:
                    assert seat == g["tricks"][-1]["winner"]
                card = choose_card(view, legal_cards(g))
                if g["current"]:
                    lead = g["current"][0][1][1]
                    assert card[1] == lead or all(c[1] != lead for c in g["hands"][seat])
                play(g, card)
                if g["current"]:
                    assert g["turn"] == (seat + 1) % 4
        assert g["phase"] == "done"
        if g["contract"]:
            n += 1
            assert sum(g["won"]) == 13 and len(g["tricks"]) == 13
            assert Counter(c for t in g["tricks"] for _,c in t["cards"]) == Counter(DECK)
            assert g["score_ns"] != 0
    assert n >= 180


def start_board(client, **options):
    result = client.post("/api/bridge/next", json={"rev": 0, "value": "club", **options})
    assert result.status_code == 200, result.text
    return result.json()


def advance(client, g, bid="P"):
    assert not {"hands", "deck", "seed", "review"}.intersection(g)
    if not g["human"]:
        op, value = "ai", ""
    elif g["phase"] == "auction":
        op, value = "bid", bid
    else:
        op, value = "play", g["legal_cards"][0]
    response = client.post("/api/bridge/" + op, json={"rev": g["rev"], "value": value})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("seat", range(4), ids=list("NESW"))
@pytest.mark.parametrize("declarer,seed", [(0, 63), (1, 40), (2, 80), (3, 10)])
def test_every_seat_as_declarer_dummy_and_both_defenders(tmp_path, monkeypatch, seat, declarer, seed):
    # Each deal naturally opens 1NT from the named compass seat, followed by three passes.
    monkeypatch.setattr(routes, "new_board", partial(new_board, seed=seed))
    client = register(create_app(tmp_path / "hub.sqlite3"), "player")
    g = start_board(client, seat=seat)
    assert (g["dealer"], g["vul"]) == (0, "-")
    hands = new_board(seed=seed)["hands"]
    dummy = (declarer + 2) % 4
    ai_turns = []

    def check_view(view, viewer):
        exposed = dummy if g["current"] or g["tricks"] else None
        assert view["seat"] == viewer and view["hand"] == hands[viewer]
        assert view["dummy"] == exposed
        assert view["dummy_hand"] == ([] if exposed is None else hands[exposed])
        assert not {"hands", "deck", "seed", "review"}.intersection(view)
        # Even an unexpected field must not include an unplayed hidden card.
        # A legal call such as 2S can share a name with a card.
        encoded = json.dumps({k: v for k, v in view.items() if k != "legal_calls"})
        for i, cards in enumerate(hands):
            if i not in (viewer, exposed):
                assert all(f'"{card}"' not in encoded for card in cards)

    def checked_ai(view, legal):
        check_view(view, actor)
        assert actor != seat and view["turn"] == turn
        if g["phase"] == "auction":
            return choose_bid(view, legal)
        assert legal == playable
        ai_turns.append(turn)
        return choose_card(view, legal)

    monkeypatch.setattr(routes, "choose_bid", checked_ai)
    monkeypatch.setattr(routes, "choose_card", checked_ai)
    for index, bid in enumerate(["P"] * declarer + ["1NT", "P", "P", "P"]):
        actor = turn = index % 4
        check_view(g, seat)
        assert g["turn"] == turn and g["human"] == (seat == actor)
        assert (bid in g["legal_calls"]) == g["human"] and not g["legal_cards"]
        g = advance(client, g, bid)
        assert g["auction"][-1] == [turn, bid]

    assert (g["contract"]["declarer"], g["contract"]["dummy"]) == (declarer, dummy)
    turn = (declarer + 1) % 4
    for index in range(52):
        actor = declarer if turn == dummy else turn
        check_view(g, seat)
        assert g["turn"] == turn and g["human"] == (seat == actor)
        lead = g["current"][0][1][1] if g["current"] else None
        playable = [c for c in hands[turn] if c[1] == lead] or hands[turn]
        assert g["legal_cards"] == (playable if seat == actor else []) and not g["legal_calls"]
        g = advance(client, g)
        cards = g["current"] if index % 4 != 3 else g["tricks"][-1]["cards"]
        played_by, card = cards[-1]
        assert played_by == turn and card in playable
        hands[turn].remove(card)
        turn = (turn + 1) % 4 if index % 4 != 3 else winner(cards, "NT")

    assert g["phase"] == "done" and len(g["tricks"]) == sum(g["won"]) == 13
    assert Counter(ai_turns) == {i: 13 for i in range(4) if (declarer if i == dummy else i) != seat}
    assert sorted(sum(g["review"], [])) == sorted(DECK)
    won = g["won"][declarer % 2]
    score = 90 + (won - 7) * 30 if won >= 7 else (won - 7) * 50
    assert g["score_ns"] == (score if declarer % 2 == 0 else -score)
    assert (g["history"][0]["seat"], g["history"][0]["score_ns"]) == (seat, g["score_ns"])


def test_deal_and_actions_reject_seat_overrides_without_changing_board(tmp_path, monkeypatch):
    monkeypatch.setattr(routes, "new_board", partial(new_board, seed=63))
    client = register(create_app(tmp_path / "hub.sqlite3"), "player")
    url = "/api/bridge/"
    for invalid in (-1, 4, True, "1", 1.0, None):
        response = client.post(url + "next", json={"rev": 0, "value": "club", "seat": invalid})
        assert response.status_code == 422
    assert client.get(url + "state").json()["phase"] == "ready"
    g = start_board(client, seat=1)

    def reject(op, **payload):
        response = client.post(url + op, json={"rev": g["rev"], **payload})
        assert response.status_code == 422 and set(response.json()) == {"detail"}
        assert client.get(url + "state").json() == g

    assert client.post(url + "next", json={"rev": 0, "value": "club", "seat": 0}).status_code == 409
    for key in ("seat", "viewer", "observer", "human_seat"):
        assert client.get(url + "state", params={key: 0}).status_code == 422
        reject("ai", **{key: 0})
    reject("next", value="club", seat=0)
    reject("bid", value="1NT")
    g = advance(client, g)
    reject("bid", value="P", seat=0)
    reject("ai")
    for _ in range(3):
        g = advance(client, g)
    assert g["turn"] == 1 and g["human"] and g["dummy"] is None
    reject("next", value="club", seat=3)
    reject("play", value=g["hand"][0], seat=1)
    reject("ai")
    g = advance(client, g)
    assert g["turn"] == g["dummy"] == 2 and not g["human"]
    assert g["dummy_hand"][0][1] == g["current"][0][1][1]  # Legal for dummy, not for East.
    reject("play", value=g["dummy_hand"][0])
    reject("play", value=g["dummy_hand"][0], seat=0)
    reject("next", value="club", seat=0)
    assert client.get(url + "history/1").status_code == 404


def test_api_revision_information_recovery_and_replay(tmp_path, monkeypatch):
    monkeypatch.setattr(routes,"new_board",partial(new_board,seed=7))
    path=tmp_path/"hub.sqlite3"
    client=admin_client(path)
    url="/api/bridge/"
    assert client.get(url+"state").json() == {"phase": "ready", "seat": 2, "rev": 0, "level": "club"}
    g = start_board(client)
    assert (g["seat"], g["rev"], g["number"]) == (2, 1, 1)
    assert g["counts"] == [13,13,13,13] and len(g["hand"]) == 13
    assert "hands" not in g and "review" not in g and not g["dummy_hand"]
    assert client.get(url+"history/1").status_code == 404
    assert client.post(url+"bid",json={"rev":1,"value":"1H"}).status_code == 422
    assert client.post(url+"next",json={"rev":1,"value":"club"}).status_code == 422
    assert client.post(url+"ai",json={"rev":1}).status_code == 200
    assert client.post(url+"ai",json={"rev":1}).status_code == 409
    g=local_client(create_app(path), cookies=client.cookies).get(url+"state").json()
    assert g["rev"] == 2
    for _ in range(321):
        if g["phase"] == "done":
            break
        if len(g["tricks"]) == 3 and len(g["current"]) == 2:
            client = local_client(create_app(path), cookies=client.cookies)
            assert client.get(url + "state").json() == g
            assert client.get(url + "history/1").status_code == 404
        g = advance(client, g)
    assert g["phase"] == "done" and sorted(c for h in g["review"] for c in h)==sorted(DECK)
    assert len(g["tricks"])==13
    assert client.get(url+"history/1").json()["review"] == g["review"]
    next_g=client.post(url+"next",json={"rev":g["rev"],"value":"casual"}).json()
    assert next_g["number"] == 2 and next_g["level"] == "casual" and len(next_g["history"]) == 1
    assert "review" not in next_g and local_client(create_app(path), cookies=client.cookies).get(url+"state").json()==next_g


def test_same_board_number_is_private_across_restart_and_login(tmp_path, monkeypatch):
    path = tmp_path / "hub.sqlite3"
    accounts = Accounts(path)
    app = create_app(path)
    credentials = [{"username": name, "password": new_password()} for name in (ADMIN, "alice", "bob")]
    assert accounts.initialize_admin(credentials[0]["password"])
    clients = []
    for data in credentials:
        client = local_client(app)
        endpoint = "login" if data["username"] == ADMIN else "register"
        auth = client.post("/api/auth/" + endpoint, json=data).json()
        assert "bridge" in auth["permissions"]
        client.headers["x-hub-session"] = auth["sessionTag"]
        clients.append(client)

    partials = []
    for index, client in enumerate(clients):
        monkeypatch.setattr(routes, "new_board", partial(new_board, seed=7 + index))
        peer = accounts.lookup(clients[index - 1].cookies[COOKIE])
        forged = {"user_id": peer.id, "username": peer.username, "role": "admin"}
        seat = (3, 1, 2)[index]
        g = start_board(client, seat=seat)
        assert (g["rev"], g["number"], g["seat"], g["history"]) == (1, 1, seat, [])
        assert client.get("/api/bridge/state", params=forged).json() == g
        assert client.post("/api/bridge/ai", json={"rev": 1, "user_id": peer.id}).status_code == 422
        initial = g
        g = client.post("/api/bridge/ai", params=forged, json={"rev": 1}).json()
        assert g["hand"] == initial["hand"] and g["rev"] == 2
        # Pause each table two cards into the fourth trick.
        for _ in range(321):
            if len(g["tricks"]) == 3 and len(g["current"]) == 2:
                break
            g = advance(client, g)
        else:
            pytest.fail("failed to reach a partial trick")
        partials.append((g, forged))
    assert len({tuple(g["hand"]) for g, _ in partials}) == 3
    for client in clients:
        assert client.post("/api/auth/logout").status_code == 204
        assert client.get("/api/bridge/state").status_code == 401

    restarted = create_app(path)
    reviews = []
    for data, (saved, forged) in zip(credentials, partials):
        client = local_client(restarted)
        auth = client.post("/api/auth/login", json=data).json()
        client.headers["x-hub-session"] = auth["sessionTag"]
        assert client.get("/api/bridge/state").json() == saved
        assert client.get("/api/bridge/state", params=forged).json() == saved
        assert client.get("/api/bridge/history/1", params=forged).status_code == 404
        g = saved
        for _ in range(sum(g["counts"])):
            g = advance(client, g)
        assert g["phase"] == "done" and len(g["tricks"]) == 13
        nxt = client.post("/api/bridge/next", json={"rev": g["rev"], "value": "club"}).json()
        assert nxt["number"] == 2 and nxt["history"] == g["history"]
        assert nxt["seat"] == saved["seat"] == nxt["history"][0]["seat"]
        reviews.append((client, g["review"], forged))
    for client, review, forged in reviews:
        assert client.get("/api/bridge/history/1").json()["review"] == review
        assert client.get("/api/bridge/history/1", params=forged).json()["review"] == review
        assert client.get("/api/bridge/history/2").status_code == 404


@pytest.mark.parametrize("spade, expected", [("QS", "3NT"), ("JS", "P"), ("7S", "P")])
@pytest.mark.parametrize("number", [1, 4])
def test_natural_notrump_invitation(spade, expected, number):
    g = new_board(number, seed=0)
    g["hands"][0] = f"AS {spade} 9S AH JH 6H KD QD 7D 2D JC 8C 5C".split()
    g["hands"][2] = "TS 8S 2S KH 9H 7H TD 8D 4D KC QC TC 7C".split()
    if number == 4:
        call(g, "P")
    for seat, bid in [(0, "1NT"), (2, "2NT")]:
        assert choose_bid(observed(g, seat), legal_calls(g)) == bid
        auction(g, bid, "P")
    view = observed(g, 0)
    assert choose_bid(view, ["P"]) == "P"
    assert choose_bid(view, legal_calls(g)) == expected


@pytest.mark.parametrize("number, calls", [
    (4, "1D 1NT P 2NT P"),
    (1, "1NT X 2NT P"),
    (1, "1NT P 2NT X"),
    (1, "1NT X XX P P 2D 2NT P"),
])
def test_notrump_invitation_excludes_competition(number, calls):
    g = new_board(number, seed=0)
    g["hands"][0] = "AS QS 9S AH JH 6H KD QD 7D 2D JC 8C 5C".split()
    auction(g, *calls.split())
    assert g["turn"] == 0 and "3NT" in legal_calls(g)
    assert choose_bid(observed(g, 0), legal_calls(g)) == "P"


def test_all_bids_rotation_and_delayed_doubles():
    cycle = "- NS EW B NS EW B - EW B - NS B - NS EW".split()
    for index, vul in enumerate(cycle * 2):
        g = new_board(index + 1, seed=index)
        assert (g["dealer"], g["turn"], g["vul"]) == (index % 4, index % 4, vul)
    g = new_board(seed=0)
    bids = [str(n) + s for n in range(1, 8) for s in ("C", "D", "H", "S", "NT")]
    for index, bid in enumerate(bids):
        assert g["turn"] == index % 4
        assert legal_calls(g) == (["P", "X"] if index else ["P"]) + bids[index:]
        call(g, bid)
        with pytest.raises(ValueError):
            call(g, bid)
    assert legal_calls(g) == ["P", "X"]
    call(g, "P")
    assert legal_calls(g) == ["P"]
    auction(g, "P", "X", "P")
    assert legal_calls(g) == ["P"]
    auction(g, "P", "XX", "P", "P", "P")
    assert g["contract"]["target"] == 13 and g["multiplier"] == 4
    assert g["phase"] == "play" and not legal_calls(g)


@pytest.mark.parametrize("number,expected", [(1, 760), (2, 600), (3, 760), (4, 1000)])
def test_redoubled_board_ns_perspective(number, expected):
    # North/South win 8 on these deals. East/West declaring goes down two.
    g = new_board(number, seed=14)
    auction(g, "1NT", "X", "XX", "P", "P", "P")
    assert g["turn"] == number % 4
    for _ in range(52):
        play(g, legal_cards(g)[0])
    assert g["won"] == [8, 5] and g["score_ns"] == expected
    assert g["phase"] == "done" and not legal_cards(g)


def test_hidden_hands_do_not_affect_decisions_or_public_view():
    g = new_board(seed=1)
    changed = deepcopy(g)
    changed["hands"][1], changed["hands"][3] = changed["hands"][3], changed["hands"][1]
    assert routes.public(g, 0, []) == routes.public(changed, 0, [])
    assert observed(g, 0) == observed(changed, 0)
    assert choose_bid(observed(g, 0), legal_calls(g)) == choose_bid(observed(changed, 0), legal_calls(changed))
    auction(g, "1S", "P", "P", "P")
    changed = deepcopy(g)
    changed["hands"][2], changed["hands"][0] = changed["hands"][0], changed["hands"][2]
    assert observed(g, 1) == observed(changed, 1)
    assert choose_card(observed(g, 1), legal_cards(g)) == choose_card(observed(changed, 1), legal_cards(changed))
    play(g, legal_cards(g)[0])
    assert g["turn"] == 2 and controller(g, 2) == 0 and not routes.public(g, 5, [])["human"]
    changed = deepcopy(g)
    changed["hands"][1][0], changed["hands"][3][0] = changed["hands"][3][0], changed["hands"][1][0]
    assert observed(g, 0) == observed(changed, 0)
    assert choose_card(observed(g, 0), legal_cards(g)) == choose_card(observed(changed, 0), legal_cards(changed))
    assert routes.public(g, 5, []) == routes.public(changed, 5, [])


@pytest.mark.parametrize("admin", [True, False])
def test_all_bridge_routes_require_cookie_and_session_header(tmp_path, admin):
    path = tmp_path / "hub.sqlite3"
    player = admin_client(path) if admin else register(create_app(path), "player")
    guest = local_client(player.app)
    missing = local_client(player.app, cookies=player.cookies)
    missing.headers.pop("x-hub-session")
    for op in ("state", "history/1", "ai", "bid", "play", "next", "create"):
        method = "GET" if op in ("state", "history/1") else "POST"
        url = "/api/bridge/" + op
        for client, code in ((guest, 401), (missing, 403)):
            result = client.request(method, url, headers={"X-Hub-Role": "admin"}, json={"rev": 0})
            assert result.status_code == code and result.headers["cache-control"] == "no-store"
        for headers, code in (({"origin": "https://example.org"}, 403), ({"x-hub-session": "stale"}, 401)):
            assert player.request(method, url, headers=headers, json={"rev": 0}).status_code == code
    if not admin:
        assert player.post("/api/bridge/create", json={"rev": 0}).status_code == 403
    assert player.post("/api/bridge/ai", json={"rev": 0, "user_id": "fake"}).status_code == 422
    assert not path.exists() and not Accounts(path).players.exists()
    assert player.post("/api/bridge/bid", json={"rev": 0, "value": "1H"}).status_code == 422
    player.headers.pop("origin")
    assert player.post("/api/bridge/ai", json={"rev": 0}).status_code == 403
    assert player.get("/api/bridge/state").json()["rev"] == 0


@pytest.mark.parametrize("admin", [True, False])
def test_pass_out_next_and_only_completed_history(tmp_path, monkeypatch, admin):
    monkeypatch.setattr(routes, "new_board", partial(new_board, seed=6))
    path = tmp_path / "hub.sqlite3"
    client = admin_client(path) if admin else register(create_app(path), "player")
    start_board(client)
    for rev, op in enumerate(("ai", "ai", "bid", "ai"), start=1):
        result = client.post("/api/bridge/" + op, json={"rev": rev, "value": "P"}).json()
    assert result["score_ns"] == 0 and result["phase"] == "done" and result["tricks"] == []
    assert sorted(sum(result["review"], [])) == sorted(DECK)
    g = client.post("/api/bridge/next", json={"rev": 5, "value": "club", "seat": 0}).json()
    assert g["seat"] == 0 and g["history"][0]["seat"] == 2
    assert (g["number"], g["dealer"], g["vul"], g["phase"]) == (2, 1, "NS", "auction")
    accounts = Accounts(path)
    with transaction(accounts.game_path(accounts.lookup(client.cookies[COOKIE]))) as db:
        # Even if an unfinished record finds its way into history, do not publish it.
        db.execute("INSERT INTO bridge_history SELECT 2, state FROM bridge_local")
    assert client.get("/api/bridge/history/2").status_code == 404
    assert client.get("/api/bridge/history/1").json()["review"] == result["review"]
    assert client.get("/api/bridge/state").json() == g and len(g["history"]) == 1


def test_legacy_partial_trick_and_poker_survive_account_binding(tmp_path):
    database = tmp_path / "hub.sqlite3"
    previous = new_board(4, seed=1)
    auction(previous, "1H", "P", "P", "P")
    for _ in range(52):
        play(previous, legal_cards(previous)[0])
    g = new_board(5, seed=0)
    auction(g, "1C", "P", "1NT", "P", "P", "P")
    play(g, "5D")
    # This is the exact pre-seat-selection JSON format, including a nonzero score.
    del previous["human_seat"], g["human_seat"]
    with transaction(database) as db:
        db.execute("CREATE TABLE bridge_local (id INTEGER PRIMARY KEY CHECK(id=1), rev INTEGER NOT NULL, state TEXT NOT NULL)")
        db.execute("INSERT INTO bridge_local VALUES (1,7,?)", (json.dumps(g),))
        db.execute("CREATE TABLE bridge_history (board INTEGER PRIMARY KEY, state TEXT NOT NULL)")
        db.execute("INSERT INTO bridge_history VALUES (4,?)", (json.dumps(previous),))
    original = database.read_bytes()
    guest = register(create_app(database), "ordinary")
    buy = {"id": str(uuid4()), "version": 1, "action": "buy_in"}
    assert guest.post("/api/poker/rooms/pine/actions", json=buy).is_success
    rooms = guest.get("/api/poker/rooms").json()
    assert rooms[0]["wallet"]["available"] == 4500
    fresh = start_board(guest)
    assert fresh["rev"] == 1 and fresh["current"] == [] and fresh["history"] == []
    assert guest.get("/api/bridge/history/4").status_code == 404
    assert guest.get("/api/poker/table").json()["version"] == 0
    assert original == database.read_bytes()
    client = admin_client(database)
    summary = {key: previous[key] for key in ("number", "contract", "score_ns", "multiplier", "won")}
    summary["seat"] = 2
    previous["human_seat"] = g["human_seat"] = 2
    assert client.get("/api/bridge/state").json() == routes.public(g, 7, [summary])
    assert client.get("/api/bridge/history/4").json() == routes.public(previous, 0, [])
    assert len(list(tmp_path.glob("*.before-accounts-*"))) == 1
    assert client.post("/api/poker/actions", json={"id": str(uuid4()), "version": 0, "action": "create"}).is_success
    poker = client.get("/api/poker/table").json()
    assert poker["version"] == 1
    assert client.post("/api/bridge/ai", json={"rev": 7}).status_code == 422
    resumed = client.post("/api/bridge/play", json={"rev": 7, "value": "AD"}).json()
    assert resumed["current"] == [[3, "5D"], [0, "AD"]]
    client = local_client(create_app(database), cookies=client.cookies)
    assert client.get("/api/bridge/state").json() == resumed
    for _ in range(50):
        resumed = advance(client, resumed)
    assert resumed["phase"] == "done" and resumed["seat"] == 2
    request = {"rev": resumed["rev"], "value": "club", "seat": 1}
    nxt = client.post("/api/bridge/next", json=request).json()
    assert (nxt["seat"], nxt["number"], nxt["dealer"], nxt["vul"]) == (1, 6, 1, "EW")
    assert [(h["number"], h["seat"], h["score_ns"]) for h in nxt["history"]] == [
        (5, 2, resumed["score_ns"]), (4, 2, previous["score_ns"])]
    assert client.post("/api/bridge/next", json=request).status_code == 409
    assert client.get("/api/bridge/state").json() == nxt
    assert client.get("/api/bridge/history/4").json() == routes.public(previous, 0, [])
    assert client.get("/api/bridge/history/5").json()["review"] == resumed["review"]
    assert client.get("/api/poker/table").json() == poker
    assert guest.get("/api/poker/table").json()["version"] == 0
    assert guest.get("/api/poker/rooms").json() == rooms
    assert guest.get("/api/bridge/state").json() == fresh
    player_db, = Accounts(database).players.glob("*.sqlite3")
    with transaction(player_db) as db:
        assert {name for name, in db.execute("SELECT name FROM sqlite_master WHERE name LIKE 'bridge_%'")} == {
            "bridge_local", "bridge_history"}
