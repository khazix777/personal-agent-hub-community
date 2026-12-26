"""Deterministic opponents that receive only their own seat's observation."""
from hashlib import blake2s

from .engine import BIG, act, observe
from .showdown import RANKS, best
from .policy import adjust


# Scores are policy weights, not calibrated showdown probabilities.
def preflop(high, low, suited):
    if high == low:
        return 0.47 + high * 0.033
    gap = high - low
    return (0.07 + high * 0.024 + low * 0.015 + 0.07 * suited
            + 0.09 * (low >= 10) + 0.055 * (high == 14)
            + 0.045 * (gap <= 2) + 0.025 * (suited and high == 14 and low <= 5))


def straight_windows(cards):
    ranks = {RANKS.index(c[0]) + 2 for c in cards}
    if 14 in ranks:
        ranks.add(1)
    return [set(range(low, low + 5)) - ranks for low in range(1, 11)]


def postflop(cards, board):
    combined = cards + board
    rank = best(combined)
    category = rank[0]
    public = [RANKS.index(c[0]) + 2 for c in board]
    hole = [RANKS.index(c[0]) + 2 for c in cards]
    suits = [c[1] for c in board]
    suited_board = max(suits.count(suit) for suit in suits)
    public_windows = straight_windows(board)
    dangerous = suited_board >= 3 or min(map(len, public_windows)) <= 1
    if len(board) == 5 and rank == best(board):
        made = 0.15
    elif category == 5 and suited_board >= 4:
        # On a four-flush board a low private flush is often just a bluff catcher.
        suit = max(suits, key=suits.count)
        high_flush_card = max(RANKS.index(c[0]) + 2 for c in cards if c[1] == suit)
        made = 0.53 + high_flush_card * 0.031
    elif category >= 3:
        made = 0.35 if category == 3 and public.count(rank[1]) == 3 else 0.85 + 0.023 * category
    elif category == 2:
        shared = sum(public.count(r) >= 2 for r in rank[1:3])
        made = 0.84 - 0.20 * shared - 0.08 * (shared and max(public) > rank[1])
    elif category == 1 and public.count(rank[1]) < 2:
        overcards = len({r for r in public if r > rank[1]})
        kicker = min(hole) if hole[0] == hole[1] else next(r for r in hole if r != rank[1])
        made = 0.66 - 0.11 * min(overcards, 3) + 0.008 * (kicker - 7)
    else:
        made = 0.12 + 0.065 * (max(hole) >= 13)
    if dangerous and category < 6:
        made -= 0.07
    if len(board) == 5:
        return made, 0, dangerous
    # Count distinct missing ranks, excluding straight draws shared by the board.
    outs = set().union(*(w for w, public_w in zip(straight_windows(combined), public_windows)
                         if len(w) == 1 and w != public_w))
    flush_draw = any(suits.count(c[1]) + sum(h[1] == c[1] for h in cards) == 4 for c in cards)
    draw = min(15, 4 * len(outs) + (9 - len(outs) if flush_draw else 0))
    return made, draw, dangerous


def public_wagers(view, street):
    return [e for e in view.get("events", ()) if e["kind"] == "chips"
            and e["street"] == street and e["action"] in ("下注至", "加注至")]


def hand_roll(view, seat):
    # A reproducible mix using only this seat's cards and the visible board.
    cards = sorted(view["seats"][seat]["cards"]) + view["board"]
    key = "|".join([str(view["number"]), str(seat), *cards]).encode()
    return int.from_bytes(blake2s(key, digest_size=2).digest(), "big") / 65536


def decide(view, seat, *, tendency=0):
    base = baseline(view, seat, tendency=tendency)
    return adjust(view, seat, base, hand_roll)


def baseline(view, seat, *, tendency=0):
    actions, board = view["actions"], view["board"]
    seats = view["seats"]
    player = seats[seat]
    others = [i for i, s in enumerate(seats) if i != seat and s["dealt"] and not s["folded"]]
    # Button acts last postflop. All-ins contest the pot but cannot act behind us.
    position = (seat - view["button"] - 1) % len(seats)
    behind = sum(seats[i]["stack"] > 0 and (i - view["button"] - 1) % len(seats) > position for i in others)
    style = player["profile"]
    mood = player["mood"] * 0.012
    aggression = (0, -0.025, 0, -0.035, 0.05)[style] + mood
    looseness = max(-0.06, min(0.06, tendency)) + (0, 0.045, 0, -0.035, 0.02)[style] + mood
    crowd = len(others) - 1
    price, cost = view["price"], actions.get("call", 0)
    # Exclude side-pot chips this stack can never win, even if it calls.
    cap = player["paid"] + cost
    pot = sum(min(s["paid"], cap) for s in seats) if cost else view["pot"]
    odds = cost / max(1, pot + cost)
    commitment = cost / max(1, player["stack"])
    if len(board) == 5 and best(board) == (8, 14):
        # Everyone plays the royal flush. Preserve our share, with no value raise.
        return ("call", None) if cost else ("check", None)
    if board:
        made, outs, wet = postflop(player["cards"], board)
        value = made + aggression - 0.035 * crowd - 0.015 * behind
        street = len(board) - 2
        previous = public_wagers(view, street - 1)
        # Old saves may lack an event history. No history is not evidence of checks.
        known_previous = any(e["kind"] == "board" and e["index"] == 0 for e in view.get("events", ()))
        checked_through = street > 1 and known_previous and not previous
        cards = player["cards"]
        top = max(board, key=lambda c: RANKS.index(c[0]))[0]
        top_pair = any(c[0] == top for c in cards) and sum(c[0] == top for c in board) == 1
        thin_value = (not price and top_pair and 0.53 <= made < 0.76 and not wet
                      and (checked_through or behind == 0))
        # Draws can semi-bluff in position against a single responsive opponent.
        responsive = not crowd and min(seats[others[0]]["stack"], player["stack"]) >= pot * 0.6
        wagers = public_wagers(view, street) if cost else []
        semi = False
        if responsive and not behind and outs >= 8 and aggression >= 0:
            if not price:
                semi = True
            elif len(wagers) == 1 and odds <= 0.20 and commitment <= 0.12:
                semi = hand_roll(view, seat) < 0.16 + aggression
        initiative = previous and previous[-1]["seat"] == seat
        blocker = any(c[0] in "AK" for c in cards)
        bluff = (responsive and not wet and not price and not behind and made < 0.30
                 and (initiative or (checked_through and blocker))
                 and hand_roll(view, seat) < 0.20 + aggression)
        attack = value >= (0.78 if price else 0.57) + 0.09 * commitment or semi or bluff or thin_value
        # A lone button betting after a checked street can be stealing. A repeat
        # bettor or a raise over a bet represents a stronger range at this price.
        read = 0
        if wagers and 0.32 <= made < 0.78:
            bettor = wagers[-1]["seat"]
            if len(wagers) > 1 or (previous and previous[-1]["seat"] == bettor):
                read = -0.10
            elif checked_through and not crowd and bettor == view["button"]:
                read = 0.09
        # A small first wager leaves room to realize a private draw or show down
        # a pair. Discount that option against repeat aggression and short stacks.
        affordable = max(0., 1 - odds / 0.28) * max(0., 1 - commitment / 0.15)
        peel = 0.10 * affordable if (made >= 0.32 or outs >= 4) and read >= 0 and len(wagers) <= 1 else 0.
        defend = made >= 0.94 or (made * 0.66 + outs / (52 - len(board) - 2) + looseness + read + peel
                  >= odds + 0.04 + 0.025 * crowd + 0.12 * commitment)
        fraction = 0.45 + 0.35 * made + 0.12 * wet + aggression
        if (thin_value and made < 0.68) or bluff:
            fraction = 0.32 + (0.05 if len(board) == 4 else 0) + aggression
    else:
        cards = player["cards"]
        high, low = sorted((RANKS.index(c[0]) + 2 for c in cards), reverse=True)
        suited = cards[0][1] == cards[1][1]
        quality = preflop(high, low, suited)
        raised = price > BIG
        wagers = public_wagers(view, 0)
        limpers = sum(e["kind"] == "chips" and e["street"] == 0 and e["action"] == "跟注"
                      for e in view.get("events", ()))
        # Isolate a few limpers in position, tighten again facing a re-raise.
        isolation = 0.045 if not raised and limpers and behind <= 1 else 0
        reraise = 0.075 if len(wagers) >= 2 else 0
        attack = (quality + isolation + aggression >= 0.64 + 0.018 * behind + 0.012 * crowd
                  + reraise + 0.13 * raised + 0.13 * commitment + 0.05 * (price >= 8 * BIG))
        # Prefer hands that can realize equity at a low entry price. A blind
        # discount is already reflected in cost; earlier bets earn no extra credit.
        playable = high == low or low >= 10 or (suited and (high == 14 or high - low <= 2))
        entry = 0.
        if playable and cost and len(wagers) <= 1 and price <= 4 * BIG:
            depth = max(0., 1 - commitment / 0.15)
            if not raised:
                entry = depth * (0.08 + 0.03 * (behind <= 2 or cost < BIG))
            elif odds <= 0.30:
                entry = depth * (0.06 + 0.03 * (behind <= 2))
        pressure = 0.028 * crowd + 0.015 * behind + 0.52 * odds + 0.19 * raised
        # A cheap first call needn't price every unacted seat as a committed
        # opponent. Mix marginal hands by seat, retaining position and style.
        potential = playable or high >= 13 or low >= 6 or (suited and high >= 9)
        if (cost and crowd and potential and len(wagers) <= 1
                and commitment < 0.15 and price < 6 * BIG and all(seats[i]["stack"] for i in others)):
            light = (0.008 * crowd + 0.010 * behind + 0.17 * odds
                     + 0.035 * (price / BIG - 1) + 0.10 * hand_roll(view, seat) - 0.03)
            # Phase back to normal pressure above 4 BB or 7% of this stack.
            weight = min(1., (6 - price / BIG) / 2, (0.15 - commitment) / 0.08)
            pressure += weight * (light - pressure)
        defend = quality >= 0.92 or (quality + looseness + entry >=
                                     0.32 + pressure + reraise + 0.16 * commitment)
        fraction = 0.72 + 0.30 * quality + aggression
    if attack and "raise" in actions:
        bounds = actions["raise"]
        target = price + max(BIG, round((pot + cost) * fraction))
        return "raise", min(bounds["max"], max(bounds["min"], target))
    if "check" in actions:
        return "check", None
    return ("call", None) if defend else ("fold", None)


def run_opponents(hand, *, record_turns=False):
    turns = []
    while hand.actor not in (0, None):
        if record_turns:
            turns.append(observe(hand, 0))
        seat = hand.actor
        kind, amount = decide(observe(hand, seat), seat)
        act(hand, seat, kind, amount)
    return turns
