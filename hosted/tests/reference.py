"""Generate ephemeral, synthetic reference games with the local edition's public engines."""
from copy import deepcopy
from itertools import product
import json
from random import Random

from backend.app.modules.bridge.engine import (new_board, legal_calls, legal_cards, controller,
                                               duplicate_score, STRAINS, observed)
from backend.app.modules.bridge.bots import baseline_bid, baseline_card, choose_bid, choose_card
from backend.app.modules.bridge.policy import alternative
from backend.app.modules.bridge.routes import public, move, Action
from backend.app.modules.poker.engine import act, deal, human_view, observe
from backend.app.modules.poker.bots import decide, baseline
from backend.app.modules.poker.policy import proposal
from backend.app.modules.poker.showdown import RANKS, SUITS, best

rng = Random(314159)
deck = [r + s for s in SUITS for r in RANKS]
for _ in range(2500):
    cards = rng.sample(deck, rng.randint(5, 7))
    print(json.dumps(['rank', cards, best(cards)]))
for args in product(range(1, 8), STRAINS, (1, 2, 4), (False, True), range(14)):
    print(json.dumps(['score', args, duplicate_score(*args)]))

h = None
for i in range(160):
    h = deal([rng.randint(1, 500) for _ in range(2 + i % 7)], previous=h, rng=rng)
    before = h.snapshot()
    actions = []
    while h.actor is not None:
        actor = h.actor
        view = observe(h, actor)
        alt = None
        if actor:
            alt = proposal(view, actor, baseline(view, actor))
            kind, amount = decide(view, actor)
        else:
            kind = rng.choice(list(view['actions']))
            amount = rng.choice(list(view['actions']['raise'].values())) if kind == 'raise' else None
        act(h, actor, kind, amount)
        actions.append([actor, kind, amount, alt])
    print(json.dumps(['poker', before, actions, human_view(h, 0)]))

for i in range(64):
    g = new_board(i + 1, 'club' if i % 3 else 'casual', i, human_seat=i % 4)
    before = deepcopy(g)
    actions = []
    while g['phase'] != 'done':
        op, value = 'ai', ''
        if controller(g, g['turn']) == g['human_seat']:
            if g['phase'] == 'play':
                op, value = 'play', rng.choice(legal_cards(g))
            else:
                op, value = 'bid', rng.choice(legal_calls(g)[:4])
        expected = None
        if op == 'ai':
            v = observed(g, controller(g, g['turn']))
            auction = g['phase'] == 'auction'
            legal = legal_calls(g) if auction else legal_cards(g)
            base = (baseline_bid if auction else baseline_card)(v, legal)
            expected = [base, alternative(v, legal, base), (choose_bid if auction else choose_card)(v, legal)]
        actions.append([op, value, expected])
        move(g, op, Action(value=value, rev=0))
    print(json.dumps(['bridge', before, actions, public(g, 0, [])]))
