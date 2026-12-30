"""Permanent runner progress only. Do not store live runs or inputs."""
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

Count = Annotated[int, Field(ge=0, le=9_999_999_999)]
Option = Annotated[int, Field(ge=0, le=2)]


class Tidebound(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    coins: Count
    best: Count
    distance: Count
    runs: Count
    total: Count
    turns: Count
    collected: Count
    skin: Option
    owned: int = Field(ge=1, le=7)
    levels: list[Annotated[int, Field(ge=0, le=3)]] = Field(min_length=3, max_length=3)
    sound: bool
    reduced: bool
    quality: Option
    target: int

    @model_validator(mode="after")
    def validate_run(self):
        if self.distance > self.total or self.target not in (60, 120):
            raise ValueError("距离或帧率无效")
        if not self.owned & 1 or not self.owned & (1 << self.skin):
            raise ValueError("未解锁该装束")
        return self
