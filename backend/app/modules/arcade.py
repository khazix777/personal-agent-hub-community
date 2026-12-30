"""Versioned local saves for single-player arcade campaigns."""
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from ..db import transaction
from .frostline import Frostline
from .ebbwatch import Ebbwatch
from .prism import Prism
from .tidebound import Tidebound

Game = Literal["spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound"]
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


class SparkCampaign(Spark):
    cleared: int = Field(ge=0, le=8)
    best: list[SparkScore] = Field(min_length=8, max_length=8)


class AeroCampaign(Aero):
    best: list[AeroScore] = Field(min_length=7, max_length=7)


class Dew(Record):
    amber: int = Field(ge=0, le=999_999)
    rank: int = Field(ge=0, le=5)
    cleared: int = Field(ge=0, le=25)
    stars: list[Annotated[int, Field(ge=0, le=3)]] = Field(min_length=26, max_length=26)
    deck: list[Annotated[int, Field(ge=0, le=15)]] = Field(max_length=6)
    sound: bool


class Save(Record):
    revision: int = Field(ge=0, le=2**53 - 1)
    profile: Spark | Aero | SparkCampaign | AeroCampaign | Dew | Frostline | Ebbwatch | Prism | Tidebound


# Keep the existing local format, including the optional preference in Spark.
# A legacy server can update the short row without deleting the extension.
class ExtraChapters(Record):
    cleared: int = Field(ge=0, le=4)
    best: list[SparkScore] = Field(min_length=4, max_length=4)


class ExtraRoutes(Record):
    best: list[AeroScore] = Field(min_length=4, max_length=4)


EXTENSIONS = {
    "spark": ("spark.rift", ExtraChapters, 4),
    "aero": ("aero.routes", ExtraRoutes, 3),
}
UPSERT = """INSERT INTO arcade_profile (game, revision, profile) VALUES (?, ?, ?)
            ON CONFLICT(game) DO UPDATE SET revision=excluded.revision, profile=excluded.profile"""


def restore(db, game, revision, base):
    if not isinstance(revision, int) or not 0 <= revision < 2**53:
        raise ValueError
    data = base.model_dump(exclude_unset=True) if base else None
    if game in EXTENSIONS:
        key, model, count = EXTENSIONS[game]
        row = db.execute("SELECT revision, profile FROM arcade_profile WHERE game=?", (key,)).fetchone()
        if row:
            if not data or not isinstance(row[0], int) or not 0 < row[0] <= revision:
                raise ValueError
            extension = model.model_validate_json(row[1])
            data["best"].extend(extension.best)
            if game == "spark" and extension.cleared:
                data["cleared"] = count + extension.cleared
    return data


def persist(db, game, revision, previous, profile):
    data = profile.model_dump(exclude_unset=True)
    if game == "frostline" and previous and len(data["scores"]) == 6:
        # A classic-only client cannot replace records it did not send.
        data["scores"].extend(previous["scores"][6:])
    if game == "spark" and previous and "strategy" in previous:
        data.setdefault("strategy", previous["strategy"])
    if game in EXTENSIONS:
        key, model, count = EXTENSIONS[game]
        if len(data["best"]) > count:
            extra = {"best": data["best"][count:]}
            data["best"] = data["best"][:count]
            if game == "spark":
                extra["cleared"] = max(0, data["cleared"] - count)
                data["cleared"] = min(count, data["cleared"])
            db.execute(UPSERT, (key, revision, model(**extra).model_dump_json()))
        elif previous and len(previous["best"]) > count:
            data["best"] = [max(a, b) for a, b in zip(data["best"], previous["best"])]
            if game == "spark":
                # The four-chapter client maps an unfamiliar unlock count
                # to zero and then silently resets the two unlocked outfits.
                if previous["cleared"] > count and previous["skin"] > 1 and data["cleared"] < count and not data["skin"]:
                    data["skin"] = previous["skin"]
                data["cleared"] = max(data["cleared"], min(count, previous["cleared"]))
    db.execute(UPSERT, (game, revision, SCHEMAS[game](**data).model_dump_json(exclude_unset=True)))


SCHEMAS = {
    "spark": Spark, "aero": Aero, "dew": Dew,
    "frostline": Frostline, "ebbwatch": Ebbwatch, "prism": Prism, "tidebound": Tidebound,
}


def arcade_router(game_path, lock):
    router = APIRouter(prefix="/api/arcade")

    def access(request: Request, game: Game, save: Save | None = None):
        with lock, transaction(game_path(request.state.user)) as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS arcade_profile (
                game TEXT PRIMARY KEY, revision INTEGER NOT NULL, profile TEXT NOT NULL)""")
            row = db.execute("SELECT revision, profile FROM arcade_profile WHERE game=?", (game,)).fetchone()
            revision = row[0] if row else 0
            # Never replace an unreadable save with a blank one.
            try:
                profile = SCHEMAS[game].model_validate_json(row[1]) if row else None
                profile = restore(db, game, revision, profile)
            except ValueError:
                raise HTTPException(409, "存档格式不兼容，原数据已保留。") from None
            if save is None:
                return {"revision": revision, "profile": profile}
            if save.revision != revision:
                raise HTTPException(409, "另一页面已更新存档，请刷新后继续。")
            persist(db, game, revision + 1, profile, save.profile)
            return {"revision": revision + 1}

    @router.get("/{game}")
    def load(game: Game, request: Request):
        return access(request, game)

    @router.put("/{game}")
    def store(game: Game, request: Request, save: Save):
        if not isinstance(save.profile, SCHEMAS[game]):
            raise HTTPException(422, "存档与游戏不匹配。")
        return access(request, game, save)

    return router
