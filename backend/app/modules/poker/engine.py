"""No-limit hold'em. Amounts passed to raise are street totals, never deltas."""
from dataclasses import asdict, dataclass, field
from random import SystemRandom

from .showdown import RANKS, SUITS, best, distribute

SMALL, BIG, BUY_IN = 5, 10, 500
SEVEN_DEUCE_GIFT = 88
NEW_NAMES = ["", "青禾", "岚舟", "云栖", "南星", "照野", "听雨", "知秋"]
NAMES = ["你", "松跟", "稳健", "紧手", "进取", "晚舟", "潮生", "远山"]
STREETS = ["翻牌前", "翻牌", "转牌", "河牌"]


@dataclass
class Seat:
    stack: int
    cards: list = field(default_factory=list)
    folded: bool = False
    street: int = 0
    paid: int = 0
    # Price at last voluntary action. None preserves the option of an unacted seat.
    acted_at: int | None = None
    generation: int = 0
    mood: int = 0


@dataclass
class Hand:
    seats: list
    deck: list
    button: int
    small: int
    big: int
    number: int
    board: list = field(default_factory=list)
    street: int = 0
    price: int = BIG
    increment: int = BIG
    actor: int | None = None
    done: bool = False
    log: list = field(default_factory=list)
    pots: list = field(default_factory=list)
    events: list = field(default_factory=list)
    arrivals: list = field(default_factory=list)
    gift: dict | None = None

    @classmethod
    def restore(cls, saved):
        return cls(**{**saved, "seats": [Seat(**s) for s in saved["seats"]]})

    def snapshot(self):
        saved = asdict(self)
        if self.gift is None:
            del saved["gift"]
        return saved


def clockwise(indices, after, size):
    return min(indices, key=lambda i: (i - after - 1) % size)


def name(seat, i):
    if not seat.generation:
        return NAMES[i]
    return NEW_NAMES[i] + (str(seat.generation) if seat.generation > 1 else "")


def profile(seat, i):
    return 1 + (i - 1 + seat.generation) % 4 if i else 0


def adjust_mood(seat, change):
    seat.mood = max(-3, min(3, seat.mood + change))


def pay(h, i, amount, action):
    s = h.seats[i]
    s.stack -= amount
    s.street += amount
    s.paid += amount
    h.events.append(dict(kind="chips", seat=i, amount=amount, total=s.street,
                         street=h.street, action=action))


def next_hand(previous, rebuy=False, rng=None):
    if not previous.done or rebuy != (previous.seats[0].stack == 0):
        raise ValueError("请先结算；真人筹码用尽时须确认重新买入")
    stacks = [s.stack or BUY_IN for s in previous.seats]
    return deal(stacks, previous, rng)


def deal(stacks=None, previous=None, rng=None, *, allow_empty_human=False, replacements=()):
    stacks = stacks if stacks is not None else [BUY_IN] * 5
    live = [i for i, stack in enumerate(stacks) if stack]
    if len(live) < 2 or (0 not in live and not allow_empty_human):
        raise ValueError("本桌已结束")
    size = len(stacks)
    button = clockwise(live, previous.button if previous else -1, size)
    if len(live) == 2 and previous:
        big = clockwise(live, previous.big, size)
        button = clockwise(live, big, size)
    small = button if len(live) == 2 else clockwise(live, button, size)
    big = clockwise(live, small, size)
    deck = [r + s for r in RANKS for s in SUITS]
    (rng or SystemRandom()).shuffle(deck)
    h = Hand([Seat(stack, folded=not stack) for stack in stacks], deck, button, small, big,
             previous.number + 1 if previous else 1)
    if previous:
        for i, (old, seat) in enumerate(zip(previous.seats, h.seats)):
            seat.generation = old.generation
            if (old.stack == 0 and seat.stack) or i in replacements:
                if i:
                    if old.cards:
                        cashout = f"，带走 {old.stack} 筹码" if old.stack else ""
                        h.arrivals.append(f"{name(old, i)} · 离桌{cashout}")
                    seat.generation += 1
                h.arrivals.append(f"{name(seat, i)} · 买入 {seat.stack} 虚拟筹码")
            else:
                seat.mood = old.mood - (1 if old.mood > 0 else -1 if old.mood < 0 else 0)
    order = sorted(live, key=lambda i: (i - button - 1) % size)
    for _ in range(2):
        for i in order:
            h.seats[i].cards.append(deck.pop())
            h.events.append(dict(kind="hole", seat=i))
    for i, blind, label in [(small, SMALL, "小盲"), (big, BIG, "大盲")]:
        amount = min(blind, h.seats[i].stack)
        pay(h, i, amount, label)
        h.log.append(f"{name(h.seats[i], i)} · {label} {amount}")
    advance(h, big)
    return h


def legal(h, i):
    if h.done or h.actor != i or not h.seats[i].stack or h.seats[i].folded:
        return {}
    s = h.seats[i]
    owed = max(0, h.price - s.street)
    actions = {"fold": True, "call": min(s.stack, owed)} if owed else {"check": True, "fold": True}
    total = s.stack + s.street
    reopened = s.acted_at is None or h.price - s.acted_at >= h.increment
    can_respond = any(j != i and not t.folded and t.stack for j, t in enumerate(h.seats))
    if total > h.price and reopened and can_respond:
        actions["raise"] = {"min": min(total, h.price + h.increment), "max": total}
    return actions


def act(h, i, kind, amount=None):
    allowed = legal(h, i)
    if kind not in allowed or (kind != "raise" and amount is not None):
        raise ValueError("此行动当前不可用")
    s = h.seats[i]
    if kind == "raise":
        bounds = allowed[kind]
        if type(amount) is not int or not bounds["min"] <= amount <= bounds["max"]:
            raise ValueError("金额超出合法范围")
        increase = amount - h.price
        label = "加注至" if h.price else "下注至"
        added = amount - s.street
        pay(h, i, added, label)
        h.price = amount
        h.increment = max(h.increment, increase)
        message = f"{label} {amount}（新增 +{added}）"
    elif kind == "fold":
        s.folded = True
        message = "弃牌"
    elif kind == "call":
        pay(h, i, allowed[kind], "跟注")
        message = f"跟注 {allowed[kind]}"
    else:
        message = "过牌"
    if i and kind in ("call", "fold") and allowed.get("call", 0) >= 2 * BIG:
        adjust_mood(s, -1)
    s.acted_at = h.price
    h.log.append(f"{name(s, i)} · {message}" + ("（全下）" if not s.stack else ""))
    advance(h, i)


def settle_seven_deuce(h):
    if h.gift is not None:
        return
    main = next((pot for pot in h.pots if pot["kind"] == "主池"), None)
    if main is None or len(main["awards"]) != 1:
        return
    winner = next(iter(main["awards"]))
    first, second = h.seats[winner].cards
    if {first[0], second[0]} != {"2", "7"} or first[1] == second[1]:
        return
    payments = []
    total = 0
    for i, seat in enumerate(h.seats):
        if i == winner or not seat.cards:
            continue
        amount = min(SEVEN_DEUCE_GIFT, seat.stack)
        seat.stack -= amount
        payments.append(dict(seat=i, amount=amount))
        total += amount
    h.seats[winner].stack += total
    h.gift = dict(winner=winner, rate=SEVEN_DEUCE_GIFT, total=total, payments=payments)


def advance(h, after):
    if h.done:
        return
    while True:
        live = [i for i, s in enumerate(h.seats) if not s.folded]
        ready = [i for i in live if h.seats[i].stack > 0]
        if len(ready) == 1:
            # Nobody can match a new bet. Only an actual unmatched wager needs a response.
            h.price = max((h.seats[i].street for i in live if i != ready[0]), default=0)
        pending = [i for i in ready if h.seats[i].street < h.price
                   or (len(ready) > 1 and h.seats[i].acted_at is None)]
        if len(live) > 1 and pending:
            h.actor = clockwise(pending, after, len(h.seats))
            return
        if len(live) == 1 or h.street == 3:
            ranks = {i: best(h.seats[i].cards + h.board) if len(live) > 1 else () for i in live}
            h.pots = distribute([s.paid for s in h.seats], live, ranks, h.button)
            for pot in h.pots:
                for i, value in pot["awards"].items():
                    h.seats[i].stack += value
            for i, seat in enumerate(h.seats[1:], 1):
                net = sum(p["awards"].get(i, 0) for p in h.pots) - seat.paid
                if net:
                    adjust_mood(seat, 2 if net > 0 else -2)
            settle_seven_deuce(h)
            h.done = True
            h.actor = None
            return
        h.street += 1
        h.deck.pop()  # burn before each board street
        for _ in range(3 if h.street == 1 else 1):
            h.events.append(dict(kind="board", index=len(h.board)))
            h.board.append(h.deck.pop())
        h.price, h.increment = 0, BIG
        for s in h.seats:
            s.street, s.acted_at = 0, None
        h.log.append(STREETS[h.street] + " · " + " ".join(h.board))
        after = h.button


def observe(h, viewer):
    showdown = h.done and sum(not s.folded for s in h.seats) > 1
    seats = []
    for i, s in enumerate(h.seats):
        cards = list(s.cards) if i == viewer or (showdown and not s.folded) else []
        seats.append(dict(name=name(s, i), stack=s.stack, street=s.street, paid=s.paid,
                          folded=s.folded, dealt=bool(s.cards), cards=cards))
        if i == viewer and i > 0:
            seats[-1].update(profile=profile(s, i), mood=s.mood)
    return dict(number=h.number, street=STREETS[h.street], board=list(h.board), seats=seats,
                actor=h.actor, button=h.button, small=h.small, big=h.big, done=h.done,
                pot=0 if h.done else sum(s.paid for s in h.seats), price=h.price,
                actions=legal(h, viewer), pots=h.pots, log=list(h.log), events=list(h.events),
                arrivals=list(h.arrivals),
                ended=h.done and not h.seats[0].stack)


def human_view(hand, viewer):
    view = observe(hand, viewer)
    if hand.done and hand.gift is not None:
        view["gift"] = hand.gift
    live = [i for i, seat in enumerate(hand.seats) if not seat.folded]
    if hand.done and len(live) == 1:
        winner = live[0]
        view["practiceWinner"] = winner
        view["seats"][winner]["cards"] = list(hand.seats[winner].cards)
    return view


def remaining_board(hand):
    """Review a fold win from the saved shuffle, without changing the hand."""
    if not hand or not hand.done or sum(not s.folded for s in hand.seats) != 1:
        raise ValueError("仅可复盘已弃牌结束的牌局")
    if len(hand.board) not in (3, 4):
        raise ValueError("仅支持翻牌或转牌后提前结束的牌局")
    deck = list(hand.deck)
    cards = []
    for _ in range(5 - len(hand.board)):
        deck.pop()  # burn, exactly as in advance()
        cards.append(deck.pop())
    return cards
