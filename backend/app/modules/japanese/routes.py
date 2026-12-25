"""Offline word bank, flashcards and objectively graded drills."""
from functools import cache
import json
from pathlib import Path
from typing import Literal

from fastapi import HTTPException, Request
from pydantic import Field

from ..learning import Change, CourseStore, schedule


@cache
def words():
    return {item["id"]: item for file in ("daily.json", "tech.json")
            for item in json.loads(Path(__file__).with_name(file).read_text(encoding="utf-8"))}


class Favorite(Change):
    favorite: bool


class Study(Change):
    remembered: bool


class Quiz(Change):
    mode: Literal["meaning", "reading"]
    choice: str = Field(min_length=1, max_length=80)


def japanese_router(game_path, game_lock):
    store = CourseStore("japanese", game_path, game_lock)
    router = store.router

    @router.get("/state")
    def state(request: Request):
        return dict(items=list(words().values()), **store.state(request))

    @router.post("/favorite")
    def favorite(request: Request, arg: Favorite):
        return store.update(request, arg, words(), lambda _, p: p.update(favorite=arg.favorite))

    @router.post("/study")
    def study(request: Request, arg: Study):
        def mark(_, progress):
            schedule(progress, arg.remembered and not progress.get("mistakes"))
        return store.update(request, arg, words(), mark)

    @router.post("/quiz")
    def quiz(request: Request, arg: Quiz):
        def grade(item, progress):
            if arg.mode == "reading" and item["term"] == item["reading"]:
                raise HTTPException(422, "该条目仅提供释义练习")
            choice = words().get(arg.choice)
            if not choice:
                raise HTTPException(422, "选项不存在")
            correct = choice[arg.mode] == item[arg.mode]
            mistakes = set(progress.get("mistakes", []))
            if correct:
                mistakes.discard(arg.mode)
            else:
                mistakes.add(arg.mode)
            progress.update(attempts=progress.get("attempts", 0) + 1,
                            correct=progress.get("correct", 0) + int(correct), mistakes=sorted(mistakes))
            schedule(progress, correct and not mistakes)
            return dict(correct=correct)
        return store.update(request, arg, words(), grade)

    return router
