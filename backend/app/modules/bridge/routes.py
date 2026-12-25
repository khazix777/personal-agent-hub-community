"""One isolated local bridge table, revision-checked actions and board history."""
from copy import deepcopy
import json
from pathlib import Path
import sqlite3
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from ...db import transaction
from .engine import SEATS, SOUTH, call, controller, legal_calls, legal_cards, new_board, observed, play, player_seat
from .bots import choose_bid, choose_card

HISTORY_LIMIT = 100


class Revision(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    rev: int = Field(ge=0)


class Action(Revision):
    value: str = Field(default="", max_length=8)


class Deal(Revision):
    value: Literal["club", "casual"]
    seat: int = Field(default=SOUTH, ge=0, lt=len(SEATS))


def public(g, rev, history):
    player = player_seat(g)
    v = deepcopy(observed(g, player))
    live = g["turn"] is not None
    human = live and controller(g, g["turn"]) == player
    v.update(rev=rev, number=g["number"], dealer=g["dealer"], won=g["won"], history=history,
             human=human, legal_calls=legal_calls(g) if human else [],
             legal_cards=legal_cards(g) if human else [],
             counts=[len(h) for h in g["hands"]], score_ns=g["score_ns"])
    if g["phase"] == "done":
        v["review"] = [[*[card for t in g["tricks"] for i, card in t["cards"] if i == seat],
                        *g["hands"][seat]] for seat in range(4)]
    return v


def deal(g, arg: Deal):
    if g and g["phase"] != "done":
        raise HTTPException(422, "本副尚未结束，结算后才能换座或发牌")
    seat = player_seat(g) if g and "seat" not in arg.model_fields_set else arg.seat
    return new_board(g["number"] + 1 if g else 1, arg.value, human_seat=seat)


def move(g, op, arg: Action):
    if not g or g["phase"] not in ("auction", "play"):
        raise HTTPException(422, "当前没有进行中的牌副")
    seat = controller(g, g["turn"])
    if (seat == player_seat(g)) == (op == "ai"):
        raise HTTPException(422, "还没轮到这个座位")
    if op != "ai" and (op == "bid") != (g["phase"] == "auction"):
        raise HTTPException(422, "当前阶段不可执行此操作")
    if g["phase"] == "auction":
        call(g, choose_bid(observed(g, seat), legal_calls(g)) if op == "ai" else arg.value)
    else:
        play(g, choose_card(observed(g, seat), legal_cards(g)) if op == "ai" else arg.value)


def bridge_router(game_path, game_lock):
    def authorize(request: Request):
        if not request.state.user.can("bridge") or request.headers.getlist("x-hub-session") != [request.state.tag]:
            raise HTTPException(403, "请从本机应用中心进入桥牌")
        if request.query_params.keys() & {"seat", "viewer", "human_seat", "observer"}:
            raise HTTPException(422, "只能在发牌前选择座位")

    router = APIRouter(prefix="/api/bridge", dependencies=[Depends(authorize)])

    def run(database: Path, op=None, arg=None):
        try:
            with game_lock, transaction(database) as db:
                db.execute("BEGIN IMMEDIATE")
                db.execute("CREATE TABLE IF NOT EXISTS bridge_local (id INTEGER PRIMARY KEY CHECK(id=1), rev INTEGER NOT NULL, state TEXT NOT NULL)")
                db.execute("CREATE TABLE IF NOT EXISTS bridge_history (board INTEGER PRIMARY KEY, state TEXT NOT NULL)")
                row = db.execute("SELECT rev, state FROM bridge_local WHERE id=1").fetchone()
                rev, g = (row[0], json.loads(row[1])) if row else (0, None)
                if op:
                    if arg.rev != rev:
                        raise HTTPException(409, "牌桌已更新，已同步最新局面")
                    if op == "next":
                        g = deal(g, arg)
                    else:
                        move(g, op, arg)
                    rev += 1
                    if g["phase"] == "done":
                        db.execute("INSERT INTO bridge_history VALUES (?,?)", (g["number"], json.dumps(g)))
                        db.execute("DELETE FROM bridge_history WHERE board <= ?", (g["number"] - HISTORY_LIMIT,))
                    db.execute("INSERT OR REPLACE INTO bridge_local VALUES (1,?,?)", (rev, json.dumps(g)))
                if g is None:
                    return dict(phase="ready", rev=rev, seat=SOUTH, level="club")
                history = []
                for (raw,) in db.execute("""SELECT state FROM bridge_history
                        WHERE json_extract(state, '$.phase')='done'
                        ORDER BY board DESC LIMIT 12"""):
                    h = json.loads(raw)
                    history.append(dict(number=h["number"], contract=h["contract"], score_ns=h["score_ns"],
                                        seat=player_seat(h), multiplier=h["multiplier"], won=h["won"]))
                return public(g, rev, history)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except (OSError, sqlite3.Error) as exc:
            raise HTTPException(503, "桥牌存档暂不可用，请重试") from exc

    @router.get("/state")
    def get_state(request: Request):
        return run(game_path(request.state.user))

    @router.get("/history/{board}")
    def replay(board: int, request: Request):
        database = game_path(request.state.user)
        if not database.exists() or not 1 <= board < 2**63:
            raise HTTPException(404, "找不到这副已完成的牌")
        with transaction(database) as db:
            exists = db.execute("SELECT 1 FROM sqlite_master WHERE name='bridge_history'").fetchone()
            row = db.execute("SELECT state FROM bridge_history WHERE board=?", (board,)).fetchone() if exists else None
            saved = json.loads(row[0]) if row else None
            if not saved or saved["phase"] != "done" or saved["number"] != board:
                raise HTTPException(404, "找不到这副已完成的牌")
            return public(saved, 0, [])

    @router.post("/next")
    def next_board(arg: Deal, request: Request):
        return run(game_path(request.state.user), "next", arg)

    @router.post("/{op}")
    def action(op: str, arg: Action, request: Request):
        if op not in ("bid", "play", "ai"):
            raise HTTPException(404)
        return run(game_path(request.state.user), op, arg)

    return router
