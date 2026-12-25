"""Per-account storage and review scheduling for offline study."""
from contextlib import contextmanager
from datetime import date, timedelta
import json

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from ..db import transaction


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: str = Field(min_length=1, max_length=80)
    rev: int = Field(ge=0)


def today():
    return date.today()


def schedule(progress, remembered: bool):
    day = today()
    # Unrecalled items stay due. Repeating a success on the same day doesn't skip stages.
    stage = progress.get("stage", 0)
    if remembered:
        if not stage or progress.get("last") != day.isoformat():
            stage = min(stage + 1, 6)
    else:
        stage = 0
    interval = (0, 1, 3, 7, 14, 30, 60)[stage]
    progress.update(last=day.isoformat(), stage=stage, due=(day + timedelta(days=interval)).isoformat(),
                    sessions=progress.get("sessions", 0) + 1)


class CourseStore:
    def __init__(self, name, game_path, game_lock):
        self.name, self.game_path, self.lock = name, game_path, game_lock
        self.router = APIRouter(prefix=f"/api/{name}", dependencies=[Depends(self.authorize)])

    def authorize(self, request: Request):
        if not request.state.user.can(self.name) or request.headers.getlist("x-hub-session") != [request.state.tag]:
            raise HTTPException(403, "请从本机应用中心进入")
        if request.query_params:
            raise HTTPException(422, "不接受额外参数")

    @contextmanager
    def connect(self, request):
        with self.lock, transaction(self.game_path(request.state.user)) as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS learning_revision (
                course TEXT PRIMARY KEY, rev INTEGER NOT NULL)""")
            db.execute("""CREATE TABLE IF NOT EXISTS learning_progress (
                course TEXT NOT NULL, item TEXT NOT NULL, progress TEXT NOT NULL,
                PRIMARY KEY (course, item))""")
            row = db.execute("SELECT rev FROM learning_revision WHERE course=?", (self.name,)).fetchone()
            yield db, row[0] if row else 0

    def state(self, request):
        with self.connect(request) as (db, rev):
            rows = db.execute("SELECT item, progress FROM learning_progress WHERE course=?", (self.name,))
            return dict(today=today().isoformat(), rev=rev, progress={k: json.loads(v) for k, v in rows})

    def update(self, request, command, items, apply):
        item = items.get(command.id)
        if not item:
            raise HTTPException(404, "没有这条学习内容")
        with self.connect(request) as (db, rev):
            if rev != command.rev:
                raise HTTPException(409, "学习记录已更新，请刷新页面后确认。")
            row = db.execute("SELECT progress FROM learning_progress WHERE course=? AND item=?",
                             (self.name, command.id)).fetchone()
            progress = json.loads(row[0]) if row else {}
            extra = apply(item, progress) or {}
            db.execute("INSERT OR REPLACE INTO learning_progress VALUES (?,?,?)",
                       (self.name, command.id, json.dumps(progress, ensure_ascii=False)))
            db.execute("INSERT OR REPLACE INTO learning_revision VALUES (?,?)", (self.name, rev + 1))
            return dict(rev=rev + 1, today=today().isoformat(), record=progress, **extra)
