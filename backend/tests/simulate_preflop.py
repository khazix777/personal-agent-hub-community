"""Run from repo root with python -m backend.tests.simulate_preflop [hands per cell].

Independent 50 BB deals. Rotate the button except for controlled human opens
(first to act). The five-seat table has no memory. Larger tables start neutral
and use the room's public action updates. No database, timers or postflop play.
"""
from random import Random
import sys
from typing import NamedTuple

from backend.app.modules.poker.bots import decide
from backend.app.modules.poker.engine import BIG, BUY_IN, act, deal, observe
from backend.app.modules.poker.rooms import Rooms

OPENS = {"open2.5": 25, "open10": 10 * BIG, "shove": BUY_IN}


def human(view, mode):
    if mode in OPENS and view["price"] == BIG:
        return "raise", OPENS[mode]
    if "check" in view["actions"]:
        return "check", None
    a, b = view["seats"][0]["cards"]
    selective = a[0] == b[0] or "A" in (a[0], b[0]) or a[1] == b[1] or all(c[0] in "TJQK" for c in (a, b))
    play = mode == "call" or (mode == "mixed" and selective)
    return ("call" if play and view["price"] <= 4 * BIG else "fold"), None


class Sample(NamedTuple):
    vpip: int
    bots: int
    flop: int
    cheap: bool


def sample(size, mode, count):
    stacks = [BUY_IN] * size
    previous = deal(stacks, rng=Random(0))  # neutral template for dealer rotation
    room = Rooms(None, None) if size > 5 else None
    for seed in range(count):
        previous.number = seed
        previous.button = (size - 4 if mode in OPENS else seed - 1) % size
        h = deal(stacks, previous, rng=Random(seed))
        state = {"memory": [0.] * size}
        voluntary = set()
        raises = 0
        while not h.done and not h.board:
            seat = h.actor
            view = observe(h, seat)
            if seat:
                kind, amount = decide(view, seat, tendency=state["memory"][seat])
            else:
                kind, amount = human(view, mode)
            if kind in ("call", "raise"):
                voluntary.add(seat)
            raises += kind == "raise"
            if room:
                room.move(state, h, kind, amount)
            else:
                act(h, seat, kind, amount)
            assert sum(s.stack + (0 if h.done else s.paid) for s in h.seats) == size * BUY_IN
        # A free BB check counts only at the flop. Include automatic runouts.
        flop = sum(not s.folded for s in h.seats) if h.board else 0
        peak = max(s.paid for s in h.seats)
        yield Sample(len(voluntary), len(voluntary - {0}), flop, raises <= 1 and peak <= 4 * BIG)


def report(size, mode, rows):
    n = len(rows)
    if n:
        print(f"{size} {mode:12} {n:5} {sum(r.bots for r in rows)/n/(size-1):7.2%} "
              f"{sum(r.vpip for r in rows)/n:5.2f} {sum(r.vpip >= 3 for r in rows)/n:7.2%} "
              f"{sum(r.flop for r in rows)/n:5.2f} {sum(r.flop >= 3 for r in rows)/n:7.2%}")


if __name__ == "__main__":
    hands = int(sys.argv[1]) if len(sys.argv) > 1 else 2000
    print("N human        hands botVPIP  VPIP VPIP>=3  flop flop>=3")
    for seats in (5, 6, 7, 8):
        for policy in ("mixed", "call", "check/fold", *OPENS):
            results = list(sample(seats, policy, hands))
            report(seats, policy, results)
            if policy in ("mixed", "call"):
                report(seats, policy + "/cheap", [r for r in results if r.cheap])
