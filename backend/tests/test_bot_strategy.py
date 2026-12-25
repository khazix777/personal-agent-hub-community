from random import Random

from backend.app.modules.poker.bots import decide
from backend.app.modules.poker.engine import act, deal, observe


def spot(cards, board, *, cost=0, opponents=1, pot=80, stack=500, style=2):
    view = observe(deal(rng=Random(19)), 1)
    view.update(actor=1, board=board.split(), button=1, pot=pot, price=cost)
    view["actions"] = {"fold": True, "raise": {"min": max(10, cost * 2), "max": stack}}
    view["actions"].update({"call": cost} if cost else {"check": True})
    for i, seat in enumerate(view["seats"]):
        seat.update(folded=i > opponents, paid=0, street=0)
    # Public contributions include the outstanding bet.
    view["seats"][0]["paid"] = (pot - cost) // 2 + cost
    view["seats"][1].update(cards=cards.split(), paid=(pot - cost) // 2, stack=stack, profile=style)
    return view


def test_late_value_sizes_grow_with_pot_and_respect_short_raise():
    decisions = [decide(spot("K♠ K♥", "K♦ 6♠ 2♥ 9♣", pot=p), 1) for p in (40, 100, 200)]
    assert all(kind == "raise" for kind, _ in decisions)
    small, medium, large = (target for _, target in decisions)
    assert 10 <= small < medium < large <= 500
    short = spot("A♠ A♥", "", cost=25, stack=33)
    short["actions"]["raise"] = {"min": 33, "max": 33}
    assert decide(short, 1) == ("raise", 33)
    del short["actions"]["raise"]
    assert decide(short, 1) == ("call", None)


def test_flush_draw_price_and_multiway_restraint():
    cards, board = "A♥ 7♥", "2♥ 9♥ K♣"
    assert decide(spot(cards, board), 1)[0] == "raise"
    assert decide(spot(cards, board, opponents=4), 1)[0] == "check"
    assert decide(spot(cards, board, cost=10, pot=90), 1)[0] == "call"
    assert decide(spot(cards, board, cost=150, pot=200), 1)[0] == "fold"
    assert decide(spot(cards, board+" 4♣ 3♠", cost=40), 1)[0] == "fold"


def test_limpers_pay_more_and_weak_hand_releases_to_pressure():
    targets = []
    for limpers in (0, 2):
        h = deal(rng=Random(9))
        for _ in range(limpers):
            act(h, h.actor, "call")
        view = observe(h, h.actor)
        view["seats"][h.actor].update(cards=["A♠", "K♥"], profile=2, mood=0)
        kind, target = decide(view, h.actor)
        assert kind == "raise"
        targets.append(target)
    assert targets[1] > targets[0]
    assert decide(spot("7♠ 2♥", "", cost=40, opponents=4), 1)[0] == "fold"


def test_four_flush_river_prices_low_and_high_flushes_differently():
    board = "K♥ 8♥ 6♥ 2♥ 4♠"
    low = spot("3♥ Q♣", board, cost=140, pot=200)
    high = spot("A♥ Q♣", board, cost=140, pot=200)
    assert decide(low, 1)[0] != "raise"
    assert decide(high, 1)[0] == "raise"
    royal = spot("2♦ 3♣", "T♥ J♥ Q♥ K♥ A♥", cost=500, pot=600)
    royal["actions"] = {"call": 500, "fold": True}
    assert decide(royal, 1) == ("call", None)


def test_position_and_profile_change_marginal_open():
    v = spot("A♠ T♦", "", cost=10, opponents=4, pot=30)
    v["button"] = 0
    assert decide(v, 1)[0] == "call"
    v["button"] = 1
    assert decide(v, 1)[0] == "raise"
    v["seats"][1]["profile"] = 3
    assert decide(v, 1)[0] == "call"


def test_limped_pot_weak_ace_checks_then_bets_small_after_checked_flop():
    hand = deal(rng=Random(93))
    while hand.street == 0:
        act(hand, hand.actor, "check" if hand.actor == hand.big else "call")
    assert sum(s.paid for s in hand.seats) == 50 and hand.big == 2
    hand.board = ["A♣", "J♦", "7♠"]
    hand.seats[2].cards = ["A♦", "4♠"]
    act(hand, hand.actor, "check")
    assert decide(observe(hand, 2), 2) == ("check", None)
    while hand.street == 1:
        act(hand, hand.actor, "check")
    hand.board[-1] = "9♦"
    act(hand, hand.actor, "check")
    view = observe(hand, 2)
    kind, small = decide(view, 2)
    assert kind == "raise" and 10 <= small <= 22
    view["seats"][2]["cards"] = ["A♦", "K♠"]
    assert decide(view, 2)[1] > small
    view["board"][-1] = "T♠"
    view["board"][2] = "Q♠"  # Four to a straight makes thin value far less attractive.
    view["seats"][2]["cards"] = ["A♦", "4♠"]
    assert decide(view, 2) == ("check", None)
    heads_up = spot("A♦ 4♠", "A♣ J♦ 7♠", pot=50)
    assert decide(heads_up, 1)[0] == "raise"


def test_public_initiative_enables_occasional_dry_board_bluff():
    v = spot("Q♠ T♦", "A♥ 7♣ 2♦")
    v["events"] = [dict(kind="chips", street=0, seat=1, action="加注至")]
    bluffs = []
    for number in range(1, 81):
        v["number"] = number
        if decide(v, 1)[0] == "raise":
            bluffs.append(number)
    assert 2 <= len(bluffs) < 32
    v["number"] = bluffs[0]
    assert decide(v, 1) == ("raise", 26)
    v["seats"][0]["stack"] = 15
    assert decide(v, 1)[0] == "check"
    v["seats"][0]["stack"] = 500
    v["seats"][3]["folded"] = False
    assert decide(v, 1)[0] == "check"
    v["seats"][3]["folded"] = True
    v["events"][0]["seat"] = 0
    assert decide(v, 1)[0] == "check"


def test_bluff_catcher_distinguishes_late_stab_from_two_barrels():
    v = spot("8♥ 7♣", "A♠ 8♣ 2♦ 4♥ 9♠", cost=20, pot=100)
    v["button"] = 0
    bet = dict(kind="chips", street=3, seat=0, action="下注至")
    v["events"] = [dict(kind="board", index=0), bet]
    assert decide(v, 1) == ("call", None)
    v["events"].insert(1, {**bet, "street": 2})
    assert decide(v, 1) == ("fold", None)


def test_draw_can_raise_small_stab_but_never_bluff_short_all_in():
    view = spot("A♥ 7♥", "2♥ 9♥ K♣", cost=10, pot=90)
    view["events"] = [dict(kind="chips", street=1, seat=0, action="下注至")]
    numbers = []
    for number in range(1, 65):
        view["number"] = number
        if decide(view, 1)[0] == "raise":
            numbers.append(number)
    assert 0 < len(numbers) < 24
    view["number"] = numbers[0]
    view["seats"][0]["stack"] = 0
    view["actions"].pop("raise")
    assert decide(view, 1) == ("call", None)


def test_preflop_same_price_response_to_open_and_reraise():
    view = spot("J♠ J♦", "", cost=30, pot=60)
    opening = dict(kind="chips", street=0, seat=0, action="加注至")
    view["events"] = [opening]
    assert decide(view, 1)[0] == "raise"
    view["events"].insert(0, {**opening, "seat": 1})
    assert decide(view, 1)[0] == "call"


def test_postflop_public_line_independent_of_opponents_cards_and_remaining_deck():
    hand = deal(rng=Random(93))
    while hand.street == 0:
        act(hand, hand.actor, "check" if hand.actor == hand.big else "call")
    viewer = hand.actor
    before = observe(hand, viewer)
    decision = decide(before, viewer)
    for i, s in enumerate(hand.seats):
        if i != viewer:
            s.cards, hand.deck[:2] = hand.deck[:2], s.cards
    hand.deck.reverse()
    after = observe(hand, viewer)
    assert after == before and decide(after, viewer) == decision


def test_seven_seat_suited_connector_enters_cheaply_after_two_limpers():
    for previous_action, amount, expected in [("call", None, "call"), ("raise", 80, "fold")]:
        h = deal([500] * 7, rng=Random(85))
        act(h, h.actor, "call")
        act(h, h.actor, previous_action, amount)
        viewer = h.actor
        assert h.seats[viewer].cards == ["7♣", "8♣"]
        observation = observe(h, viewer)
        assert decide(observation, viewer) == (expected, None)
        for i, seat in enumerate(h.seats):
            if i != viewer:
                seat.cards, h.deck[:2] = h.deck[:2], seat.cards
        h.deck.reverse()
        assert observe(h, viewer) == observation


def test_seven_way_flop_private_pair_and_nut_draw_peel_only_small_price():
    for seed, hole in [(50, ["6♦", "3♦"]), (261, ["2♦", "A♦"])]:
        for size, expected in [(15, "call"), (220, "fold")]:
            h = deal([500] * 7, rng=Random(seed))
            while h.street == 0:
                act(h, h.actor, "check" if h.actor == h.big else "call")
            act(h, h.actor, "raise", size)
            assert h.seats[h.actor].cards == hole
            assert decide(observe(h, h.actor), h.actor) == (expected, None)


def test_marginal_preflop_calls_mix_by_style_and_public_memory():
    hand = deal([500] * 7, rng=Random(0))
    seat = hand.actor
    view = observe(hand, seat)
    player = view["seats"][seat]
    player["cards"] = ["T♣", "9♦"]

    def calls(style, tendency=0):
        player["profile"] = style
        return {n for n in range(1, 101)
                if decide({**view, "number": n}, seat, tendency=tendency)[0] == "call"}

    neutral = calls(2)
    assert calls(3) < neutral < calls(1)
    assert calls(2, -0.04) < neutral < calls(2, 0.04)
    assert neutral == calls(2)


def test_small_open_respects_all_in_stack_depth_and_hand_strength():
    for opener, stack, price, expected in [(500, 500, 25, "call"), (25, 500, 25, "fold"),
                                           (500, 80, 25, "fold"), (500, 500, 100, "fold")]:
        hand = deal([500, 500, 500, opener, stack, 500, 500], rng=Random(1))
        act(hand, hand.actor, "raise", price)
        seat = hand.actor
        view = observe(hand, seat)
        player = view["seats"][seat]
        player.update(cards=["Q♥", "T♠"], profile=2)
        assert decide(view, seat)[0] == expected
        player.update(cards=["7♠", "2♦"], profile=1)
        assert decide(view, seat)[0] == "fold"


def test_preflop_participation_across_deals():
    from backend.tests.simulate_preflop import sample

    for size in (5, 6, 7, 8):
        hands = list(sample(size, "mixed", 250))
        cheap = [r for r in hands if r.cheap]
        assert len(cheap) > len(hands) / 2
        assert 0.5 < sum(r.flop >= 3 for r in cheap) / len(cheap) < 1
        assert 0.25 < sum(r.vpip >= 3 for r in hands) / len(hands) < 0.9
        assert sum(r.bots for r in sample(size, "open10", 100)) < 0.1 * (size - 1) * 100
