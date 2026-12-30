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
    scores: list[Score] = Field(min_length=6, max_length=42)

    @field_validator("scores")
    @classmethod
    def challenge_records(cls, scores: list[int]) -> list[int]:
        # Six classic boards, followed only on a challenge finish by six blocks
        # of six boards each (three mountains x two difficulty levels).
        if len(scores) == 6:
            return scores
        if len(scores) != 42:
            raise ValueError("成绩必须为 6 或 42 项")
        if any(n > 999 for n in scores[12:18]):
            raise ValueError("连招次数超出范围")
        if any(n > 3 for n in scores[18:24] + scores[36:42]):
            raise ValueError("挑战星数超出范围")
        if any(n > cap for n, cap in zip(scores[24:30], (12, 15, 15) * 2)):
            raise ValueError("采晶数量超出赛道上限")
        if any(ms != 0 and not 1000 <= ms <= 999_999 for ms in scores[30:36]):
            raise ValueError("采晶用时超出范围")
        return scores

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
