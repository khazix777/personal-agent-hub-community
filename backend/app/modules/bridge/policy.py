"""B1 learns only from generated boards. Inference receives a legal view and actions."""
import json
from pathlib import Path

from .engine import BIDS, RANKS, winner


def load_policy():
    try:
        return json.loads(Path(__file__).with_name("strategy.json").read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {}


MODEL = load_policy()


def rank(card):
    return RANKS.index(card[0])


def alternative(v, legal, base):
    if v["phase"] == "auction":
        bids = [(i, b) for i, b in v["auction"] if b in BIDS]
        if base not in BIDS or not bids or any(b.endswith("NT") for _, b in bids):
            return None
        points = sum(max(0, rank(c) - 8) for c in v["hand"])
        partnership = any(i % 2 == v["seat"] % 2 for i, _ in bids)
        suit = "nt" if base.endswith("NT") else "suit" if partnership else "over"
        band = "weak" if points <= 9 else "mid" if points <= 13 else "strong"
        return "bid", f"bid-{suit}-{base[0]}-{band}", "P"
    if len(legal) < 2:
        return None
    turn, contract, current = v["turn"], v["contract"], v["current"]
    trump = contract["strain"]
    role = "declare" if turn % 2 == contract["declarer"] % 2 else "defend"
    if not current:
        trumps = [c for c in legal if c[1] == trump]
        if role == "declare" and trumps and base[1] != trump:
            ours = sum(c[1] == trump for c in v["hand"] + v["dummy_hand"])
            seen = sum(c[1] == trump for t in v["tricks"] for _, c in t["cards"])
            if ours + seen < 13:
                return role, role + "-trump-" + ("long" if ours >= 7 else "short"), min(trumps, key=rank)
        suit = [c for c in legal if c[1] == base[1]]
        if len(suit) < 2 or base[1] == trump:
            return None
        top = max(suit, key=rank)
        kind = "lead" if v["tricks"] else "opening"
        action = "low" if base == top else "high"
        strength = "honor" if rank(top) >= 11 else "spot"
        return role, f"{role}-{kind}-{action}-{strength}", min(suit, key=rank) if base == top else top
    if len(current) >= 3 or legal[0][1] != current[0][1][1]:
        return None
    top = max(legal, key=rank)
    if winner(current + [[turn, top]], trump) != turn:
        return None
    kind = "duck" if winner(current + [[turn, base]], trump) == turn else "cover"
    card = min(legal, key=rank) if kind == "duck" else top
    if card == base:
        return None
    side = "ally" if winner(current, trump) % 2 == turn % 2 else "other"
    strength = "honor" if rank(top) >= 11 else "spot"
    return role, f"{role}-{len(current)}-{kind}-{side}-{strength}", card


def adjust(view, legal, base, model=MODEL):
    if view["level"] != "club":
        return base
    try:
        if model["version"] != "B1":
            return base
        alt = alternative(view, legal, base)
        if not alt:
            return base
        role, key, action = alt
        w = model["weights"][key]["weight"]
        if model["enabled"][role] is True and type(w) is int and 0 < w <= 20000 and action in legal:
            return action
    except (KeyError, TypeError, ValueError, IndexError, AttributeError, ArithmeticError):
        return base
    return base
