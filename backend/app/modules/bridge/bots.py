"""Offline natural bidding and play using only a seat's observation."""
from .engine import BIDS, RANKS, SUITS, winner
from .policy import adjust

PERSONAS = (("steady", 0), ("bold", -1), ("steady", 0), ("careful", 1))


def points(hand):
    return sum({"A": 4, "K": 3, "Q": 2, "J": 1}.get(c[0], 0) for c in hand)


def choose_bid(view, legal):
    return adjust(view, legal, baseline_bid(view, legal))


def baseline_bid(view, legal):
    hand, seat = view["hand"], view["seat"]
    p = points(hand)
    ls = {s: sum(c[1] == s for c in hand) for s in SUITS}
    longest = max(SUITS, key=lambda s: (ls[s], SUITS.index(s)))
    major = max("HS", key=lambda s: (ls[s], s))
    balanced = sorted(ls.values()) in ([2, 3, 4, 4], [3, 3, 3, 4], [2, 3, 3, 5])
    shift = PERSONAS[seat][1] if view["level"] == "club" else 0
    bids = [(i, b) for i, b in view["auction"] if b in BIDS]
    ours = [b for i, b in bids if i % 2 == seat % 2]
    my = [b for i, b in bids if i == seat]
    partner = [b for i, b in bids if i == (seat + 2) % 4]
    their = [b for i, b in bids if i % 2 != seat % 2]
    def available(*choices):
        return next((b for b in choices if b in legal), "P")
    if not bids:
        if p < 12 + shift:
            return "P"
        if balanced and 15 <= p <= 17:
            return available("1NT")
        if balanced and 20 <= p <= 21:
            return available("2NT")
        suit = major if ls[major] >= 5 else ("D" if ls["D"] > ls["C"] or ls["D"] == 4 else "C")
        return available("1" + suit)
    if not ours:
        last = their[-1]
        stopper = last[1:] != "NT" and any(c[1] == last[1:] and c[0] in "AK" for c in hand)
        if "1NT" in legal and 15 <= p <= 18 and balanced and stopper:
            return "1NT"
        if ls[longest] >= 5 and p >= 10 + shift:
            return available("1" + longest, "2" + longest if ls[longest] >= 6 and p >= 12 else "P")
        if view["level"] == "club" and "X" in legal and int(last[0]) >= 4 and p >= 14 and ls.get(last[1:], 0) >= 4:
            return "X"
        return "P"
    if not partner:
        if len(my) == 1 and p >= 16 and ls[longest] >= 6:
            return available("2" + longest, "3" + longest if p >= 18 else "P")
        return "P"
    pb = partner[-1]
    ps = pb[1:]
    if len(my) >= 2 or int(pb[0]) >= 4:
        return "P"
    if ps == "NT":
        # Only leading passes may precede the opening. Keep doubles in the sequence.
        calls = [bid for _, bid in view["auction"]]
        if (my == ["1NT"] and balanced and p == 17
                and calls[-4:] == ["1NT", "P", "2NT", "P"]
                and all(bid == "P" for bid in calls[:-4])):
            return available("3NT")
        estimate = 20 if pb == "2NT" else 15
        if not my and p + estimate >= 25:
            return available("4" + major if ls[major] >= 6 else "3NT")
        if not my and pb == "1NT" and p >= 8:
            return available("2NT")
        return "P"
    fit = ls[ps] >= (3 if ps in "HS" else 5)
    total = p + (12 if len(partner) == 1 else 14)
    if fit:
        game = 4 if ps in "HS" else 5
        if total >= (25 if game == 4 else 29):
            return available(str(game) + ps)
        if not my and p >= 6 + shift:
            return available(("3" if p >= 10 else "2") + ps)
    if not my and p >= 6 + shift:
        if ls[major] >= 4:
            response = available("1" + major, "2" + major if p >= 11 and ls[major] >= 5 else "P")
            if response != "P":
                return response
        return available("3NT" if balanced and total >= 25 else "1NT")
    if len(my) == 1 and not their and balanced and total >= 25:
        return available("3NT")
    return "P"


def choose_card(v, legal):
    return adjust(v, legal, baseline_card(v, legal))


def baseline_card(v, legal):
    if len(legal) == 1:
        return legal[0]
    turn, current = v["turn"], v["current"]
    contract = v["contract"]
    trump, declarer = contract["strain"], contract["declarer"]
    rank = lambda c: RANKS.index(c[0])
    played = {c for trick in v["tricks"] for _, c in trick["cards"]} | {c for _, c in current}
    controlled = set(v["hand"]) | (set(v["dummy_hand"]) if v["seat"] == declarer else set())
    remaining = {s: [c for c in RANKS if c+s not in played | controlled] for s in SUITS}
    declarer_side = turn % 2 == declarer % 2
    if current:
        w = winner(current, trump)
        winning = [c for c in legal if winner(current + [[turn, c]], trump) == turn]
        if w % 2 != turn % 2 and winning:
            if len(current) == 1 and v["level"] == "club" and trump not in {c[1] for c in winning}:
                # Second hand low unless covering an honor or playing in an exposed hand with a known winner.
                lead = current[0][1]
                if rank(lead) < rank("T") and len(winning) != len(legal):
                    return min(legal, key=rank)
            if len(current) == 2 and v["level"] == "club":
                highs = [c for c in winning if c[1] == current[0][1][1] and rank(c) >= rank("J")]
                if highs:
                    top = max(highs, key=rank)
                    while rank(top) > 0 and RANKS[rank(top)-1] + top[1] in highs:
                        top = RANKS[rank(top)-1] + top[1]
                    return top
            return min(winning, key=lambda c: (c[1] == trump, rank(c)))
        return min(legal, key=lambda c: (c[1] == trump, rank(c)))
    suits = {s: sorted((c for c in legal if c[1] == s), key=rank, reverse=True) for s in SUITS}
    if declarer_side and trump in SUITS and suits[trump] and remaining[trump]:
        top = suits[trump][0]
        if not any(RANKS.index(r) > rank(top) for r in remaining[trump]):
            return top
    cash = [cards[0] for s, cards in suits.items() if cards and
            not any(RANKS.index(r) > rank(cards[0]) for r in remaining[s])]
    if cash:
        return max(cash, key=lambda c: (c[1] != trump, rank(c)))
    if not declarer_side and v["level"] == "club":
        partner = (turn + 2) % 4
        # Return a suit partner previously led, or give a known ruff.
        prior = [t["cards"][0][1][1] for t in v["tricks"] if t["cards"][0][0] == partner]
        voids = {t["cards"][0][1][1] for t in v["tricks"]
                 for i, c in t["cards"] if i == partner and c[1] != t["cards"][0][1][1]}
        ruff = [s for s in SUITS if s in voids and s != trump and suits[s] and remaining[trump]] if trump in SUITS else []
        if ruff:
            return suits[ruff[0]][-1]
        for s in reversed(prior):
            if suits[s] and s != trump:
                return suits[s][-1]
    # Top of an honor sequence, otherwise develop a long suit.
    _, cards = max(((s, cs) for s, cs in suits.items() if cs),
                   key=lambda item: (item[0] != trump, len(item[1]), rank(item[1][0])))
    if len(cards) > 1 and rank(cards[0]) >= rank("J") and rank(cards[0])-rank(cards[1]) == 1:
        return cards[0]
    return cards[min(3, len(cards)-1)]
