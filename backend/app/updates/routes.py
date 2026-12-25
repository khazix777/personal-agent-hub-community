from contextlib import closing
from secrets import compare_digest, token_urlsafe
import sqlite3
from threading import Lock
from time import monotonic

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .checkout import Checkout, Manual, UpdateError


def in_hand(database):
    if not database.exists():
        return False
    try:
        with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='bridge_local'").fetchone():
                row = db.execute("SELECT json_extract(state, '$.phase') FROM bridge_local WHERE id=1").fetchone()
                if row and row[0] in ("auction", "play"):
                    return True
                if row and row[0] != "done":
                    raise Manual("无法确认桥牌状态，请稍后重试。")
            if db.execute("SELECT 1 FROM sqlite_master WHERE name='poker_rooms'").fetchone():
                if db.execute("""SELECT 1 FROM poker_rooms
                              WHERE json_extract(state,'$.member') IN ('active','leaving')
                              AND json_extract(state,'$.hand.done')=0""").fetchone():
                    return True
            if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='poker_table'").fetchone():
                return False
            row = db.execute("SELECT json_extract(hand, '$.done') FROM poker_table WHERE id=1").fetchone()
            if row is None or row[0] == 1:
                return False
            if row[0] == 0:
                return True
    except sqlite3.Error:
        pass
    raise Manual("无法确认牌局状态，请稍后重试。")


class Approval(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticket: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


def update_router(checkout: Checkout, game_paths, game_lock, ui_port=5173):
    router = APIRouter(prefix="/api/updates")
    mutex = Lock()
    csrf = token_urlsafe(32)
    offer = None
    ticket = None
    checked = float("-inf")
    cached = {}
    host = f"127.0.0.1:{ui_port}"

    def guard(req):
        origin = req.headers.getlist("origin")
        if (not req.client or req.client.host not in ("127.0.0.1", "::1") or
                req.headers.getlist("host") != [host] or req.headers.get("x-hub-client") != "local-ui"
                or req.headers.get("sec-fetch-site", "same-origin") != "same-origin"
                or (origin and origin != ["http://" + host])):
            raise HTTPException(403, "请求来源无效")
        if req.method == "POST" and (origin != ["http://" + host] or
                not compare_digest(req.headers.get("x-hub-csrf", "").encode(), csrf.encode())):
            raise HTTPException(403, "请从本机页面重新检查更新")

    @router.get("/session")
    def session(request: Request, response: Response):
        guard(request)
        response.headers["Cache-Control"] = "no-store"
        return {"csrf": csrf}

    @router.post("/check")
    def check(request: Request):
        nonlocal offer, ticket, checked, cached
        guard(request)
        with mutex:
            interval = 60 if request.headers.get("x-hub-check") == "manual" else 3600
            if monotonic() - checked >= interval:
                offer, ticket = None, None
                cached = {"current": None, "candidate": None}
                try:
                    cached["current"] = checkout.head()
                    offer = checkout.inspect()
                    ticket = token_urlsafe(32) if offer.mode == "ready" else None
                    cached.update(mode=offer.mode, candidate=offer.candidate, current=offer.current)
                except Manual as exc:
                    cached.update(mode="manual", message=str(exc))
                except UpdateError as exc:
                    cached.update(mode="offline", message=str(exc))
                checked = monotonic()
            try:
                playing = any(in_hand(path) for path in game_paths())
            except Manual as exc:
                return {**cached, "mode": "manual", "message": str(exc)}
            return {**cached, "ticket": ticket, "playing": playing}

    @router.post("/apply")
    def apply(body: Approval, request: Request):
        nonlocal offer, ticket, checked
        guard(request)
        with mutex:
            if (not ticket or not compare_digest(body.ticket, ticket) or
                    monotonic() - checked > 3600 or not offer):
                raise HTTPException(409, "确认已过期，请重新检查。")
            approved = offer
            ticket, offer, checked = None, None, float("-inf")
            try:
                if any(in_hand(path) for path in game_paths()):
                    raise Manual("请先完成当前手牌。")
                if checkout.inspect() != approved:
                    raise Manual("候选版本或工作区已变化，请重新检查。")
                # Serialize the final hand-state read and checkout with all game commands.
                with game_lock:
                    if any(in_hand(path) for path in game_paths()):
                        raise Manual("请先完成当前手牌。")
                    checkout.apply(approved)
            except UpdateError as exc:
                raise HTTPException(409, str(exc)) from exc
            return {"current": approved.candidate}

    return router
