import json
from random import Random

import pytest

from backend.app.modules.poker.engine import Hand, act, advance, deal, human_view, observe


def river(cards, board, paid):
    h = deal([500] * len(paid), rng=Random(36))
    h.board, h.street, h.price = board.split(), 3, 0
    for seat, pocket, contribution in zip(h.seats, cards, paid, strict=True):
        seat.cards = pocket.split()
        seat.paid, seat.street, seat.acted_at = contribution, 0, 0
        seat.stack = 0  # All players have committed their entire starting stack.
    advance(h, h.button)
    assert h.done and sum(s.stack for s in h.seats) == sum(paid)
    return h


def test_main_winner_gifts_after_multiple_side_pots_and_refund():
    h = river(["7♦ 2♥", "Q♥ J♣", "9♣ T♠", "A♥ K♦"],
              "7♣ 7♥ 2♣ Q♦ 9♦", [10, 25, 40, 60])
    assert [(p["kind"], p["amount"]) for p in h.pots] == [
        ("未跟注退款", 20), ("主池", 40), ("边池 1", 45), ("边池 2", 30)]
    assert h.gift == dict(winner=0, rate=88, total=95, payments=[
        dict(seat=1, amount=45), dict(seat=2, amount=30), dict(seat=3, amount=20)])
    assert [s.stack for s in h.seats] == [135, 0, 0, 0]
    restored = Hand.restore(json.loads(json.dumps(h.snapshot())))
    advance(restored, 0)
    assert restored.gift == h.gift and [s.stack for s in restored.seats] == [135, 0, 0, 0]


@pytest.mark.parametrize("pockets,board,paid", [
    (["7♦ 2♦", "Q♥ J♣"], "7♣ 7♥ 2♣ Q♦ 9♦", [10, 10]),
    (["7♦ 3♥", "Q♥ J♣"], "7♣ 7♥ 2♣ Q♦ 9♦", [10, 10]),
    (["7♦ 2♥", "Q♥ J♣"], "4♠ 5♠ 6♠ 7♠ 8♠", [10, 10]),
    (["7♠ Q♣", "7♦ 2♥", "A♥ K♦"], "7♣ 7♥ 2♣ Q♦ 9♦", [10, 25, 40]),
])
def test_no_gift_for_suited_other_ranks_shared_board_or_side_only(pockets, board, paid):
    h = river(pockets, board, paid)
    if len(paid) == 3:
        assert next(p for p in h.pots if p["kind"] == "边池 1")["awards"] == {1: 30}
    assert "gift" not in human_view(h, 0) and "gift" not in h.snapshot()


def test_old_live_hand_settles_once_and_old_finished_hand_is_grandfathered():
    h = deal(rng=Random(36))
    while h.actor != 1:
        act(h, h.actor, "fold")
    old = h.snapshot()
    assert "gift" not in old and "gift" not in human_view(h, 0)
    h = Hand.restore(old)
    act(h, 1, "call")
    act(h, 2, "fold")
    assert h.gift["winner"] == 1 and h.gift["total"] == 352
    assert "gift" not in observe(h, 2)  # Human-only settlement annotation.
    settled = h.snapshot()
    gift = settled.pop("gift")
    for payment in gift["payments"]:
        settled["seats"][payment["seat"]]["stack"] += payment["amount"]
    settled["seats"][1]["stack"] -= gift["total"]
    loaded = Hand.restore(settled)
    advance(loaded, 0)
    assert loaded.snapshot() == settled and "gift" not in human_view(loaded, 0)


def test_qualifying_win_when_all_payers_are_busted():
    h = river(["7♦ 2♥", "Q♥ J♣", "9♣ T♠"], "7♣ 7♥ 2♣ Q♦ 9♦", [10, 10, 10])
    assert h.gift == dict(winner=0, rate=88, total=0, payments=[
        dict(seat=1, amount=0), dict(seat=2, amount=0)])
    assert [s.stack for s in h.seats] == [30, 0, 0]
