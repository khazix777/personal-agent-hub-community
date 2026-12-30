"""Bounded local records for three ski courses across two difficulties."""
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator

Score = Annotated[int, Field(ge=0, le=9_999_999)]
Milliseconds = Annotated[int, Field(ge=1_000, le=999_999)]
Leaderboard = Annotated[list[Milliseconds], Field(max_length=5)]


class Frostline(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    sound: bool
    high: bool
    hard: bool
    calm: bool
    xp: Score
    gear: list[Annotated[int, Field(ge=0, le=3)]] = Field(min_length=3, max_length=3)
    medals: list[Annotated[int, Field(ge=0, le=7)]] = Field(min_length=3, max_length=3)
    times: list[Leaderboard] = Field(min_length=6, max_length=6)
    scores: list[Score] = Field(min_length=6, max_length=6)

    @field_validator("times")
    @classmethod
    def fastest_first(cls, boards: list[Leaderboard]):
        if any(board != sorted(board) for board in boards):
            raise ValueError("各赛道用时须从短到长排列")
        return boards


class FrostlineSave(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    revision: int = Field(ge=0, le=2**53 - 1)
    profile: Frostline
