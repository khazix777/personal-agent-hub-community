"""Persisted local rooms. Each transaction advances at most one action per room."""
import json
import time
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, StrictInt

from ...db import transaction
from . import bankroll
from .routes import review
from .bots import decide
from .engine import BUY_IN, STREETS, Hand, act, deal, human_view, observe

ROOMS = {"pine": ("松间", 7, 6), "lake": ("听潮", 8, 6), "hill": ("山岚", 8, 7)}
PACE = 1.5


class Order(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    version: StrictInt
    action: Literal["buy_in", "rebuy500", "join", "leave", "next", "rebuy", "fold", "call", "check", "raise"]
    amount: StrictInt | None = None


class Rooms:
    def __init__(self, database: Path, lock, clock=time.monotonic, rng=None):
        self.database, self.lock, self.clock, self.rng = database, lock, clock, rng

    def start(self):
        with self.lock, transaction(self.database) as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("CREATE TABLE IF NOT EXISTS poker_rooms (id TEXT PRIMARY KEY, version INTEGER, due REAL, state TEXT)")
            db.execute("CREATE TABLE IF NOT EXISTS room_receipts (id TEXT PRIMARY KEY, room TEXT, payload TEXT)")
            bankroll.initialize(db)
            for key, (_, size, bots) in ROOMS.items():
                if db.execute("SELECT 1 FROM poker_rooms WHERE id=?", (key,)).fetchone():
                    continue
                stacks = [0] + [BUY_IN] * bots + [0] * (size - bots - 1)
                h = deal(stacks, allow_empty_human=True, rng=self.rng)
                state = dict(hand=h.snapshot(), member="away", reserved=0, memory=[0.] * size,
                             incoming=size-1 if size > bots+1 else None)
                db.execute("INSERT INTO poker_rooms VALUES (?,1,0,?)", (key, json.dumps(state)))
            # Monotonic times belong to this server lifetime. Never replay elapsed downtime.
            db.execute("""UPDATE poker_rooms SET due=CASE WHEN json_extract(state,'$.hand.actor')=0
                       OR (json_extract(state,'$.hand.done')=1 AND json_extract(state,'$.member')='active')
                       THEN NULL ELSE ? END""", (self.clock() + PACE,))

    @staticmethod
    def load(db, key):
        if key not in ROOMS:
            raise HTTPException(404, "没有这个房间")
        version, raw = db.execute("SELECT version,state FROM poker_rooms WHERE id=?", (key,)).fetchone()
        state = json.loads(raw)
        hand = Hand.restore(state.pop("hand"))
        return version, state, hand

    def save(self, db, key, state, hand, *, reset_clock=True):
        if state["member"] == "leaving" and hand.done:
            bankroll.transfer(db, f"settle:{key}:{hand.number}", hand.seats[0].stack)
            state["member"] = "away"
        raw = json.dumps(dict(state, hand=hand.snapshot()), ensure_ascii=False)
        paused = hand.actor == 0 or (hand.done and state["member"] == "active")
        if paused:
            db.execute("UPDATE poker_rooms SET state=?,version=version+1,due=NULL WHERE id=?", (raw, key))
        elif reset_clock:
            db.execute("UPDATE poker_rooms SET state=?,version=version+1,due=? WHERE id=?",
                       (raw, self.clock() + PACE, key))
        else:
            db.execute("UPDATE poker_rooms SET state=?,version=version+1,due=COALESCE(due,?) WHERE id=?", (raw, self.clock()+PACE, key))

    @staticmethod
    def info(key, version, state, h, wallet):
        active = sum(bool(s.cards) for s in h.seats)
        occupied = sum(bool(s.cards) for s in h.seats[1:]) + (state["member"] != "away")
        if state["incoming"] is not None and not h.seats[state["incoming"]].cards:
            occupied += 1
        return dict(key=key, title=ROOMS[key][0], capacity=len(h.seats), players=active,
                    vacant=len(h.seats)-occupied, member=state["member"], wallet=wallet,
                    number=h.number, street="已结算" if h.done else STREETS[h.street],
                    incoming=state["incoming"], version=version)

    def list(self):
        with transaction(self.database) as db:
            db.execute("BEGIN")
            wallet = bankroll.summary(db)
            return [self.info(key, *self.load(db, key), wallet) for key in ROOMS]

    def view(self, db, key, watch=False):
        if not db.in_transaction:
            db.execute("BEGIN")
        version, state, h = self.load(db, key)
        seated = state["member"] in ("active", "leaving") and not watch
        return dict(version=version, room=self.info(key, version, state, h, bankroll.summary(db)),
                    hand=human_view(h, 0 if seated else -1))

    def advance_hand(self, state, h, *, rebuy=False):
        stacks = [s.stack for s in h.seats]
        if state["member"] == "away":
            stacks[0] = 0
        elif rebuy:
            stacks[0] = BUY_IN
        if state["member"] == "waiting":
            stacks[0] = state["reserved"]
            state["reserved"] = 0
            state["member"] = "active"
        incoming = state["incoming"]
        replacements = []
        for i in range(1, len(stacks)):
            if stacks[i] == 0 or i == incoming:
                replacements.append(i)
                stacks[i] = BUY_IN
                state["memory"][i] = 0.
        nxt = deal(stacks, h, self.rng, allow_empty_human=True, replacements=replacements)
        state["incoming"] = 1 + (nxt.number // 4) % (len(stacks)-1) if nxt.number % 4 == 0 else None
        return nxt

    def move(self, state, h, kind, amount):
        actor = h.actor
        observers = [i for i, s in enumerate(h.seats) if i and i != actor and not s.folded]
        act(h, actor, kind, amount)
        # Bounded moving estimate of public aggression witnessed while still live.
        for i in observers:
            signal = 0.06 if kind == "raise" else -0.03
            state["memory"][i] = state["memory"][i] * 0.88 + signal * 0.12

    def tick(self):
        with self.lock, transaction(self.database) as db:
            db.execute("BEGIN IMMEDIATE")
            for (key,) in db.execute("SELECT id FROM poker_rooms WHERE due<=?", (self.clock(),)).fetchall():
                _, state, h = self.load(db, key)
                if h.done:
                    if state["member"] == "active":
                        continue  # settlement, next hand or rebuy requires explicit input
                    h = self.advance_hand(state, h)
                elif h.actor == 0:
                    continue
                else:
                    seat = h.actor
                    kind, amount = decide(observe(h, seat), seat, tendency=state["memory"][seat])
                    self.move(state, h, kind, amount)
                self.save(db, key, state, h)

    def command(self, key, cmd):
        with self.lock, transaction(self.database) as db:
            db.execute("BEGIN IMMEDIATE")
            version, state, h = self.load(db, key)
            payload = cmd.model_dump_json()
            receipt = db.execute("SELECT room,payload FROM room_receipts WHERE id=?", (str(cmd.id),)).fetchone()
            if receipt:
                if receipt != (key, payload):
                    raise HTTPException(409, "操作编号冲突")
                return self.view(db, key)
            if cmd.version != version:
                raise HTTPException(409, "牌桌已更新，请重试")
            member, action = state["member"], cmd.action
            if cmd.amount is not None and action != "raise":
                raise HTTPException(422, "此操作不接受金额")
            event = f"{action}:{key}:{cmd.id}"
            if action == "buy_in" and member == "away":
                if db.execute("SELECT 1 FROM poker_rooms WHERE json_extract(state,'$.member')!='away'").fetchone():
                    raise HTTPException(409, "请先从另一间房离席")
                bankroll.transfer(db, event, -BUY_IN)
                state.update(member="waiting", reserved=BUY_IN)
            elif action == "leave" and member != "away":
                if member == "waiting":
                    bankroll.transfer(db, event, state["reserved"])
                    state.update(member="away", reserved=0)
                elif h.done:
                    bankroll.transfer(db, event, h.seats[0].stack)
                    state["member"] = "away"
                else:
                    state["member"] = "leaving"
            elif action in ("rebuy500", "next") and member == "active" and h.done:
                busted = h.seats[0].stack == 0
                if (action == "rebuy500") != busted:
                    raise HTTPException(422, "请核对买入状态")
                if busted:
                    bankroll.transfer(db, event, -BUY_IN)
                h = self.advance_hand(state, h, rebuy=busted)
            elif member in ("active", "leaving") and h.actor == 0 and action in ("fold","check","call","raise"):
                try:
                    self.move(state, h, action, cmd.amount)
                except ValueError as exc:
                    raise HTTPException(422, str(exc)) from exc
            else:
                raise HTTPException(422, "此操作当前不可用")
            self.save(db, key, state, h, reset_clock=action not in ("buy_in", "leave"))
            db.execute("INSERT INTO room_receipts VALUES (?,?,?)", (str(cmd.id), key, payload))
            return self.view(db, key)


def room_router(get_rooms):
    router = APIRouter(prefix="/api/poker/rooms")

    @router.get("")
    def lobby(request: Request):
        return get_rooms(request).list()

    @router.get("/{key}")
    def table(key: str, request: Request, watch: bool = False):
        rooms = get_rooms(request)
        with transaction(rooms.database) as db:
            return rooms.view(db, key, watch)

    @router.get("/{key}/review")
    def review_room(key: str, version: int, request: Request, reply: Response):
        reply.headers["Cache-Control"] = "no-store"
        rooms = get_rooms(request)
        with transaction(rooms.database) as db:
            current, _, hand = rooms.load(db, key)
            return review(current, hand, version)

    @router.post("/{key}/actions")
    def command(key: str, cmd: Order, request: Request):
        return get_rooms(request).command(key, cmd)

    return router
