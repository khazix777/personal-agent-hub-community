"""Deterministic contract bridge rules, independent of HTTP and AI."""
from random import Random
from secrets import randbits

SEATS = "NESW"
SUITS = "CDHS"
STRAINS = ("C", "D", "H", "S", "NT")
RANKS = "23456789TJQKA"
DECK = tuple(r + s for s in SUITS for r in RANKS)
BIDS = tuple(f"{n}{s}" for n in range(1, 8) for s in STRAINS)
VUL = ("-", "NS", "EW", "B", "NS", "EW", "B", "-", "EW", "B", "-", "NS", "B", "-", "NS", "EW")
SOUTH = 2


def new_board(number=1, level="club", seed=None, *, human_seat=SOUTH):
    rng = Random(randbits(128) if seed is None else seed)
    deck = list(DECK)
    rng.shuffle(deck)
    dealer = (number - 1) % 4
    return dict(number=number, level=level, phase="auction", dealer=dealer, human_seat=human_seat,
                vul=VUL[(number - 1) % 16], turn=dealer,
                hands=[sorted(deck[i::4], key=DECK.index, reverse=True) for i in range(4)],
                auction=[], contract=None, multiplier=1, tricks=[], current=[],
                won=[0, 0], score_ns=None)


def player_seat(g):
    """Boards saved before seat selection always belonged to South."""
    return g.get("human_seat", SOUTH)


def controller(g, seat):
    c = g["contract"]
    return c["declarer"] if g["phase"] == "play" and seat == c["dummy"] else seat


def legal_calls(g):
    if g["phase"] != "auction":
        return []
    c = g["contract"]
    calls = ["P"]
    if c:
        same = c["bidder"] % 2 == g["turn"] % 2
        if g["multiplier"] == 1 and not same:
            calls += ["X"]
        if g["multiplier"] == 2 and same:
            calls += ["XX"]
    return calls + list(BIDS[(BIDS.index(c["bid"]) + 1 if c else 0):])


def call(g, bid):
    if bid not in legal_calls(g):
        raise ValueError("该叫品当前不可用")
    seat = g["turn"]
    g["auction"].append([seat, bid])
    if bid in BIDS:
        g["contract"] = dict(bid=bid, bidder=seat)
        g["multiplier"] = 1
    elif bid in ("X", "XX"):
        g["multiplier"] = 2 if bid == "X" else 4
    c = g["contract"]
    if not c and len(g["auction"]) == 4:
        g.update(phase="done", turn=None, score_ns=0)
    elif c and all(b == "P" for _, b in g["auction"][-3:]) and len(g["auction"]) >= 4:
        strain = c["bid"][1:]
        declarer = next(i for i, b in g["auction"]
                        if b in BIDS and i % 2 == c["bidder"] % 2 and b[1:] == strain)
        c.update(declarer=declarer, dummy=(declarer + 2) % 4, strain=strain, target=6 + int(c["bid"][0]))
        g.update(phase="play", turn=(declarer + 1) % 4)
    else:
        g["turn"] = (seat + 1) % 4


def legal_cards(g):
    if g["phase"] != "play":
        return []
    hand = g["hands"][g["turn"]]
    if g["current"]:
        lead = g["current"][0][1][1]
        return [c for c in hand if c[1] == lead] or hand[:]
    return hand[:]


def winner(cards, strain):
    lead = cards[0][1][1]
    def key(entry):
        c = entry[1]
        return (2 if c[1] == strain else 1 if c[1] == lead else 0, RANKS.index(c[0]))
    return max(cards, key=key)[0]


def duplicate_score(level, strain, multiplier, vulnerable, won):
    """Score for the declaring side (WBF Law 77), not IMPs or matchpoints."""
    delta = won - 6 - level
    if delta < 0:
        n = -delta
        if multiplier == 1:
            return -n * (100 if vulnerable else 50)
        if vulnerable:
            penalty = 200 + 300 * (n - 1)
        else:
            penalty = 100 + 200 * min(n - 1, 2) + 300 * max(n - 3, 0)
        return -penalty * (multiplier // 2)
    unit = 20 if strain in ("C", "D") else 30
    points = (level * unit + (10 if strain == "NT" else 0)) * multiplier
    bonus = (500 if vulnerable else 300) if points >= 100 else 50
    slam = (750 if vulnerable else 500) if level == 6 else (1500 if vulnerable else 1000) if level == 7 else 0
    over = unit if multiplier == 1 else (200 if vulnerable else 100) * (multiplier // 2)
    return points + bonus + slam + 50 * (multiplier // 2 if multiplier > 1 else 0) + over * delta


def play(g, card):
    if card not in legal_cards(g):
        raise ValueError("该牌当前不能出，必须优先跟出首攻花色")
    seat = g["turn"]
    g["hands"][seat].remove(card)
    g["current"].append([seat, card])
    if len(g["current"]) != 4:
        g["turn"] = (seat + 1) % 4
        return
    c = g["contract"]
    w = winner(g["current"], c["strain"])
    g["won"][w % 2] += 1
    g["tricks"].append(dict(cards=g["current"], winner=w))
    g["current"] = []
    g["turn"] = w
    if len(g["tricks"]) == 13:
        side = c["declarer"] % 2
        raw = duplicate_score(int(c["bid"][0]), c["strain"], g["multiplier"],
                              g["vul"] in ("B", "NS" if side == 0 else "EW"), g["won"][side])
        g.update(phase="done", turn=None, score_ns=raw if side == 0 else -raw)


def observed(g, viewer):
    """Only the viewer's hand, exposed dummy, and public play/auction."""
    c = g["contract"]
    dummy = c["dummy"] if c and "dummy" in c and (g["current"] or g["tricks"]) else None
    return dict(seat=viewer, hand=g["hands"][viewer][:], dummy=dummy,
                dummy_hand=g["hands"][dummy][:] if dummy is not None else [],
                turn=g["turn"], phase=g["phase"], level=g["level"], vul=g["vul"],
                auction=g["auction"], contract=c, multiplier=g["multiplier"],
                current=g["current"], tricks=g["tricks"])
