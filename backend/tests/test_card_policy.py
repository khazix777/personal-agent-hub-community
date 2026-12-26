"""Exercise the shipped weights through both Python decision entry points."""
from copy import deepcopy
from random import Random

from backend.app.modules.bridge import bots, engine, policy
from backend.app.modules.poker import policy as poker
from backend.app.modules.poker.bots import baseline, decide, hand_roll
from backend.app.modules.poker.engine import Hand, act, deal, observe


def test_continuing_saved_hands_uses_both_learned_moves_without_hidden_information():
    rng = Random(393862)
    changes = set()
    hand = None
    for j in range(100):
        hand = deal([500] * (5 + j % 4), previous=hand, rng=rng)
        while not hand.done:
            seat = hand.actor
            if not seat:
                act(hand, 0, "check" if "check" in observe(hand, 0)["actions"] else "call")
                continue
            before = hand.snapshot()
            v = observe(Hand.restore(deepcopy(before)), seat)
            base, result = baseline(v, seat), decide(v, seat)
            assert poker.adjust(v, seat, base, hand_roll, {}) == base
            assert poker.adjust(v, seat, base, hand_roll, {"version": "P1.1", "enabled": True}) == base
            copy = deepcopy(hand)
            copy.deck.reverse()
            for i, player in enumerate(copy.seats):
                if i != seat:
                    player.cards[0], copy.deck[0] = copy.deck[0], player.cards[0]
                    player.mood = 3
            assert decide(observe(copy, seat), seat) == result
            if base != result:
                assert v["board"]
                key, choice = poker.proposal(v, seat, base)
                changes.add(key.split("-")[0])
                assert choice == result
            assert before == hand.snapshot()
            act(hand, seat, *result)
    assert changes == {"probe", "release"}


def test_only_defense_changes_in_club_across_all_bridge_seats():
    changed = set()
    for i in range(50):
        board = engine.new_board(i + 1, "club", i, human_seat=i % 4)
        while board["phase"] != "done":
            seat = engine.controller(board, board["turn"])
            view = engine.observed(board, seat)
            if board["phase"] == "auction":
                legal = engine.legal_calls(board)
                bid = bots.choose_bid(view, legal)
                assert bid == bots.baseline_bid(view, legal)
                engine.call(board, bid)
                continue
            legal = engine.legal_cards(board)
            base = bots.baseline_card(view, legal)
            move = bots.choose_card(view, legal)
            if move != base:
                assert seat % 2 != board["contract"]["declarer"] % 2
                changed.add(seat)
            assert policy.adjust(view, legal, base, None) == base
            assert policy.adjust(dict(view, level="casual"), legal, base) == base
            copy = deepcopy(board)
            for j, hand in enumerate(copy["hands"]):
                if j not in (seat, view["dummy"]):
                    hand[:] = ["?"] * len(hand)
            assert bots.choose_card(engine.observed(copy, seat), engine.legal_cards(copy)) == move
            engine.play(board, move)
    assert changed == set(range(4))
