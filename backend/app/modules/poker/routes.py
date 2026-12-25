from contextlib import closing
import json
import sqlite3
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictInt

from ...db import transaction
from .bots import run_opponents
from .engine import Hand, act, deal, human_view, next_hand, observe, remaining_board


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    version: StrictInt = Field(ge=0)
    action: Literal["create", "next", "rebuy", "check", "fold", "call", "raise"]
    amount: StrictInt | None = None


def prepare(db):
    db.execute("CREATE TABLE IF NOT EXISTS poker_table (id INTEGER PRIMARY KEY, version INTEGER, hand TEXT)")
    db.execute("CREATE TABLE IF NOT EXISTS poker_receipts (id TEXT PRIMARY KEY, command TEXT)")


def read(db):
    row = db.execute("SELECT version, hand FROM poker_table WHERE id=1").fetchone()
    return (row[0], Hand.restore(json.loads(row[1]))) if row else (0, None)


def response(version, hand):
    return {"version": version, "hand": human_view(hand, 0) if hand else None}


def review(version, hand, expected):
    if version != expected:
        raise HTTPException(409, "牌局已经更新")
    try:
        return {"version": version, "cards": remaining_board(hand)}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


def poker_router(get_rooms):
    router = APIRouter(prefix="/api/poker")

    @router.get("/table")
    def table(request: Request):
        with transaction(get_rooms(request).database) as db:
            prepare(db)
            return response(*read(db))

    @router.get("/review")
    def review_table(version: int, request: Request, reply: Response):
        reply.headers["Cache-Control"] = "no-store"
        database = get_rooms(request).database
        if not database.is_file():
            raise HTTPException(404, "尚无五人桌存档")
        with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            if not db.execute("SELECT 1 FROM sqlite_master WHERE name='poker_table'").fetchone():
                raise HTTPException(404, "尚无五人桌存档")
            return review(*read(db), version)

    @router.post("/actions")
    def update(cmd: Command, request: Request, reply: Response):
        rooms = get_rooms(request)
        with rooms.lock, transaction(rooms.database) as db:
            db.execute("BEGIN IMMEDIATE")
            prepare(db)
            version, hand = read(db)
            payload = cmd.model_dump_json()
            receipt = db.execute("SELECT command FROM poker_receipts WHERE id=?", (str(cmd.id),)).fetchone()
            if receipt:
                if receipt[0] != payload:
                    raise HTTPException(409, "操作编号已用于其他操作")
                # Return the latest committed view even when another tab has since acted.
                return response(version, hand)
            if cmd.version != version:
                raise HTTPException(409, "牌桌已更新，请读取最新局面")
            if cmd.amount is not None and cmd.action != "raise":
                raise HTTPException(422, "此行动不接受金额")
            try:
                if cmd.action == "create" and (hand is None or observe(hand, 0)["ended"]):
                    hand = deal()
                elif cmd.action in ("next", "rebuy") and hand:
                    hand = next_hand(hand, rebuy=cmd.action == "rebuy")
                elif hand and cmd.action in ("fold", "check", "call", "raise"):
                    act(hand, 0, cmd.action, cmd.amount)
                else:
                    raise ValueError("牌桌状态不允许此操作")
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
            turns = run_opponents(hand, record_turns=request.headers.get("x-hub-poker-turns") == "1")
            version += 1
            db.execute("INSERT OR REPLACE INTO poker_table VALUES (1, ?, ?)",
                       (version, json.dumps(hand.snapshot(), ensure_ascii=False)))
            db.execute("INSERT INTO poker_receipts VALUES (?, ?)", (str(cmd.id), payload))
            reply.headers["X-Hub-Poker-Applied"] = "1"
            result = response(version, hand)
            if turns:
                result["turns"] = turns
            return result

    return router
