"""Compare the best five cards and distribute each independently contestable pot."""
from collections import Counter
from itertools import combinations

RANKS = "23456789TJQKA"
SUITS = "♣♦♥♠"
CATEGORIES = ["高牌", "一对", "两对", "三条", "顺子", "同花", "葫芦", "四条", "同花顺"]


def rank_five(cards):
    ranks = sorted((RANKS.index(c[0]) + 2 for c in cards), reverse=True)
    groups = sorted(((n, r) for r, n in Counter(ranks).items()), reverse=True)
    pattern = [n for n, _ in groups]
    high = 0
    if len(groups) == 5:
        if ranks[0] - ranks[-1] == 4:
            high = ranks[0]
        elif ranks == [14, 5, 4, 3, 2]:
            high = 5
    flush = len({c[1] for c in cards}) == 1
    if flush and high:
        return (8, high)
    if pattern == [4, 1]:
        category = 7
    elif pattern == [3, 2]:
        category = 6
    elif flush:
        return (5, *ranks)
    elif high:
        return (4, high)
    elif pattern[0] == 3:
        category = 3
    else:
        category = pattern.count(2)
    return (category, *(r for _, r in groups))


def best(cards):
    return max(map(rank_five, combinations(cards, 5)))


def distribute(paid, live, ranks, button):
    """Merge layers with identical eligibility before dividing odd chips."""
    pots = []
    result = []
    previous = 0
    for level in sorted(set(paid) - {0}):
        contributors = [i for i, value in enumerate(paid) if value >= level]
        amount = (level - previous) * len(contributors)
        previous = level
        if len(contributors) == 1:
            result.append(dict(kind="未跟注退款", amount=amount, awards={contributors[0]: amount}))
            continue
        eligible = tuple(i for i in contributors if i in live)
        if len(live) == 1:
            eligible = tuple(live)
        if pots and pots[-1][0] == eligible:
            pots[-1][1] += amount
        else:
            pots.append([eligible, amount])

    for index, (eligible, amount) in enumerate(pots):
        top = max(ranks[i] for i in eligible)
        winners = sorted((i for i in eligible if ranks[i] == top),
                         key=lambda i: (i - button - 1) % len(paid))
        share, odd = divmod(amount, len(winners))
        awards = {i: share + (position < odd) for position, i in enumerate(winners)}
        reason = "其余座位弃牌" if len(live) == 1 else CATEGORIES[top[0]]
        result.append(dict(kind="主池" if index == 0 else f"边池 {index}", amount=amount,
                           awards=awards, reason=reason))
    return result
