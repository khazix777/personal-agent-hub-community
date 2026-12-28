"""Versioned local saves for the two arcade campaigns."""
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ..db import transaction

Game = Literal["spark", "aero"]
SparkScore = Annotated[int, Field(ge=0, le=9_999_999)]
AeroScore = Annotated[int, Field(ge=0, le=99_999_999)]
Part = Annotated[int, Field(ge=1, le=5)]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Settings(Record):
    sound: bool
    high: bool


class Spark(Settings):
    strategy: int = Field(default=0, ge=0, le=3)
    coins: SparkScore
    cleared: int = Field(ge=0, le=4)
    skin: int = Field(ge=0, le=3)
    starter: int = Field(ge=0, le=3)
    forge: list[Annotated[int, Field(ge=0, le=5)]] = Field(min_length=5, max_length=5)
    best: list[SparkScore] = Field(min_length=4, max_length=4)
    auto: bool
    mode: int = Field(ge=0, le=2)


class Aero(Settings):
    credits: AeroScore
    best: list[AeroScore] = Field(min_length=3, max_length=3)
    frame: int = Field(ge=0, le=1)
    cannon: int = Field(ge=0, le=1)
    hull: Part
    gun: Part
    wing: Part
    rocket: Part
    hard: bool


class Save(Record):
    revision: int = Field(ge=0, le=2**53 - 1)
    profile: Spark | Aero


def arcade_router(game_path, lock):
    router = APIRouter(prefix="/api/arcade")
    schema = {"spark": Spark, "aero": Aero}

    def access(request: Request, game: Game, save: Save | None = None):
        with lock, transaction(game_path(request.state.user)) as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS arcade_profile (
                game TEXT PRIMARY KEY, revision INTEGER NOT NULL, profile TEXT NOT NULL)""")
            row = db.execute("SELECT revision, profile FROM arcade_profile WHERE game=?", (game,)).fetchone()
            revision = row[0] if row else 0
            # Never replace an unreadable save with a blank one.
            try:
                profile = schema[game].model_validate_json(row[1]) if row else None
            except ValidationError:
                raise HTTPException(409, "存档格式不兼容，原数据已保留。") from None
            if save is None:
                return {"revision": revision, "profile": profile.model_dump(exclude_unset=True) if profile else None}
            if save.revision != revision:
                raise HTTPException(409, "另一页面已更新存档，请刷新后继续。")
            # A tab that omits optional settings should not reset an existing preference.
            incoming = save.profile
            if (isinstance(profile, Spark) and isinstance(incoming, Spark)
                    and "strategy" in profile.model_fields_set and "strategy" not in incoming.model_fields_set):
                incoming = incoming.model_copy(update={"strategy": profile.strategy})
            db.execute("""INSERT INTO arcade_profile (game, revision, profile) VALUES (?, ?, ?)
                          ON CONFLICT(game) DO UPDATE SET revision=excluded.revision, profile=excluded.profile""",
                       (game, revision + 1, incoming.model_dump_json(exclude_unset=True)))
            return {"revision": revision + 1}

    @router.get("/{game}")
    def load(game: Game, request: Request):
        return access(request, game)

    @router.put("/{game}")
    def store(game: Game, request: Request, save: Save):
        if not isinstance(save.profile, schema[game]):
            raise HTTPException(422, "存档与游戏不匹配。")
        return access(request, game, save)

    return router
