"""One-step value corrections on a seat observation, shared with the online table."""
import json
from pathlib import Path

from .showdown import best


def load_policy():
    try:
        return json.loads(Path(__file__).with_name("strategy.json").read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {}


MODEL = load_policy()


def proposal(view, seat, base):
    board, actions, seats = view["board"], view["actions"], view["seats"]
    if not board or base[0] not in ("check", "call"):
        return None
    me = seats[seat]
    others = [i for i, s in enumerate(seats) if i != seat and s["dealt"] and not s["folded"]]
    cards = me["cards"] + board
    strength = best(cards)[0]
    if strength > 2 or not others:
        return None
    street, pot = len(board), view["pot"]
    draw = street < 5 and any(sum(t[1] == c[1] for t in cards) == 4 for c in me["cards"])
    group = "draw" if draw else ("high", "pair", "two")[strength]
    if base[0] == "call" and actions.get("fold") and actions["call"] >= 10:
        if street == 5 and best(board) == best(cards):
            return None
        pressure = "large" if actions["call"] * 4 >= pot + actions["call"] else "small"
        return f"release-{street}-{group}-{pressure}", ("fold", None)
    if base[0] != "check" or view["price"] or "raise" not in actions or len(others) > 3:
        return None

    def position(i):
        return (i - view["button"] - 1) % len(seats)

    if any(seats[i]["stack"] * 2 < pot or position(i) > position(seat) for i in others):
        return None
    size = max(actions["raise"]["min"], (2 * pot + 2) // 5)
    if size > actions["raise"]["max"] or size * 4 > me["stack"]:
        return None
    return f"probe-{street}-{group}-{'one' if len(others) == 1 else 'many'}", ("raise", size)


def adjust(view, seat, base, roll, model=MODEL):
    try:
        if model.get("version") != "P1.1" or model.get("enabled") is not True:
            return base
        if not any(e["kind"] == "board" for e in view.get("events", ())):
            return base
        if base[0] == "call" and sum(s["dealt"] and not s["folded"] for s in view["seats"]) >= 5:
            return base
        alt = proposal(view, seat, base)
        if not alt:
            return base
        weight = model["weights"][alt[0]]["weight"]
        if type(weight) is not int or not 0 < weight <= 20000:
            return base
        me, probe = view["seats"][seat], base[0] == "check"
        style = ((0, -8, 0, -15, 12) if probe else (0, -12, 0, 12, -6))[me["profile"]]
        limit = min(96, 45 + weight // 30 + style + (1 if probe else -1) * me["mood"] * 2)
        return alt[1] if roll(view, seat) * 100 < limit else base
    except (KeyError, TypeError, ValueError, IndexError, AttributeError, ArithmeticError):
        return base
