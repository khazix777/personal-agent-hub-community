from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from random import Random
from uuid import uuid4

import pytest

from backend.app.main import create_app
from backend.app.modules.poker.bots import decide
from backend.app.modules.poker.engine import act, deal, legal, observe
from backend.app.modules.poker.showdown import best, distribute
from backend.tests.clients import admin_client, local_client


@pytest.mark.parametrize("cards,rank", [
    ("A♠ 2♣ 3♦ 4♥ 5♥ 8♥ Q♠", (4, 5)),
    ("A♠ 2♠ 3♠ 4♠ 5♠ 8♥ Q♠", (8, 5)),
    ("K♠ K♥ K♣ 4♥ 4♦ 4♠ A♥", (6, 13, 4)),
    ("9♠ 9♦ 9♥ 9♣ 4♦ A♦ K♣", (7, 9, 14)),
    ("K♠ K♥ 9♣ 9♥ 2♦ A♦ Q♣", (2, 13, 9, 14)),
    ("2♥ 4♥ 7♥ 8♥ T♥ A♥ A♠", (5, 14, 10, 8, 7, 4)),
    ("K♦ K♥ K♣ J♠ T♦ 3♥ 2♠", (3, 13, 11, 10)),
    ("K♦ K♥ 2♠ 4♠ 6♦ 8♣ Q♦", (1, 13, 12, 8, 6)),
    ("2♣ 3♦ 6♣ 8♦ J♥ Q♠ A♥", (0, 14, 12, 11, 8, 6)),
])
def test_best_five(cards, rank):
    assert best(cards.split()) == rank


def test_snapshot_merged_side_pot_and_refund():
    board = "K♣ K♦ 9♠ 9♥ 2♥".split()
    holes = ["A♠ Q♠", "Q♥ J♥", "Q♦ T♦", "J♣ 8♣"]
    ranks = {i: best(hand.split() + board) for i, hand in enumerate(holes)}
    pots = distribute([10, 25, 25, 40, 16], list(ranks), ranks, 0)
    awards = {pot["kind"]: pot["awards"] for pot in pots}
    assert awards == {"主池": {0: 50}, "边池 1": {1: 26, 2: 25}, "未跟注退款": {3: 15}}
    assert sum(p["amount"] for p in pots) == 116


def test_multiple_sidepots():
    ranks = {i: (4, 14-i) for i in range(4)}
    pots = distribute([10, 20, 30, 40, 40], list(ranks), ranks, 4)
    assert [p["awards"] for p in pots] == [{0: 50}, {1: 40}, {2: 30}, {3: 20}]


def test_blinds_rotation_postflop_and_short_big_blind():
    h = deal()
    assert (h.button, h.small, h.big, h.actor) == (0, 1, 2, 3)
    for i in (3, 4, 0, 1):
        act(h, i, "call")
    assert "check" in legal(h, 2)
    act(h, 2, "check")
    assert h.street == 1 and h.actor == 1
    heads_up = deal([600, 0, 400, 0, 0], previous=h)
    assert heads_up.big == 0 and heads_up.actor == heads_up.small == heads_up.button == 2
    act(heads_up, 2, "call")
    act(heads_up, 0, "check")
    assert heads_up.actor == 0 and heads_up.street == 1
    short = deal([100, 100, 4, 0, 0])
    assert legal(short, 0)["call"] == 10
    act(short, 0, "fold")
    assert short.done and sum(s.stack for s in short.seats) == 204


def test_short_all_in_reopening_requires_full_cumulative_raise():
    for stack, reopened in [(28, False), (30, True)]:
        h = deal([25, stack, 500, 500, 500])
        act(h, 3, "raise", 20)
        act(h, 4, "call")
        act(h, 0, "raise", 25)
        act(h, 1, "raise", stack)
        act(h, 2, "fold")
        assert ("raise" in legal(h, 3)) == reopened
        if reopened:
            assert legal(h, 3)["raise"]["min"] == 40
        else:
            with pytest.raises(ValueError):
                act(h, 3, "raise", 38)


def test_fold_win_no_reveal_and_refund():
    h = deal()
    for i in (3, 4, 0, 1):
        act(h, i, "fold")
    assert h.done and not h.board
    assert h.seats[2].stack == 505
    assert all(not s["cards"] for s in observe(h, 0)["seats"][1:])


def test_observation_and_bot_invariance():
    h = deal(rng=Random(12))
    for viewer in (0, h.actor):
        other = deepcopy(h)
        for i, s in enumerate(other.seats):
            if i != viewer:
                s.cards, other.deck[:2] = other.deck[:2], s.cards
        other.deck.reverse()
        a, b = observe(h, viewer), observe(other, viewer)
        assert a == b and "deck" not in a
        assert sum(len(s["cards"]) for s in a["seats"]) == 2
        if viewer == h.actor:
            assert decide(a, viewer) == decide(b, viewer)


@pytest.mark.parametrize("seed", range(30))
def test_seeded_tournaments(seed):
    rng = Random(seed)
    h = deal(rng=rng)
    for _ in range(12):
        steps = 0
        while not h.done:
            steps += 1
            assert steps <= 200
            i = h.actor
            moves = legal(h, i)
            kind = rng.choice(list(moves))
            amount = None
            if kind == "raise":
                lo, hi = moves[kind].values()
                amount = rng.choice([lo, hi, rng.randint(lo, hi)])
            act(h, i, kind, amount)
            assert sum(s.stack for s in h.seats) + observe(h, 0)["pot"] == 2500
            assert all(s.stack >= 0 for s in h.seats)
        cards = [*h.deck, *h.board, *(c for s in h.seats for c in s.cards)]
        assert len(set(cards)) == len(cards)
        # This tournament simulation has no between-hand buy-ins.
        if observe(h, 0)["ended"] or sum(s.stack > 0 for s in h.seats) < 2:
            break
        h = deal([s.stack for s in h.seats], h, rng)


def test_persistence_lost_reply_retry_conflicts_and_concurrency(tmp_path):
    path = tmp_path / "table.sqlite3"
    client = admin_client(path)
    url = "/api/poker/actions"
    def command(version, action):
        return dict(id=str(uuid4()), version=version, action=action)

    assert client.get("/api/poker/table").json() == {"version": 0, "hand": None}
    create = command(0, "create")
    start = client.post(url, json=create).json()
    assert start["version"] == 1
    assert client.post(url, json=create).json() == start
    assert client.post(url, json=command(0, "create")).status_code == 409
    invalid = dict(command(1, "raise"), amount=-5)
    assert client.post(url, json=invalid).status_code == 422
    move = command(1, "call")
    # Both submissions race, and neither caller relies on the first HTTP response.
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.post(url, json=move), range(2)))
    assert responses[0].status_code == responses[1].status_code == 200
    saved = responses[0].json()
    assert saved == responses[1].json() and saved["version"] == 2
    restarted = local_client(create_app(path), cookies=client.cookies)
    assert restarted.get("/api/poker/table").json() == saved
    assert restarted.post(url, json=move).json() == saved
    assert restarted.post(url, json={**move, "action": "fold"}).status_code == 409
    assert sum(s["stack"] for s in saved["hand"]["seats"]) + saved["hand"]["pot"] == 2500
