"""Validated loadouts and persistent campaign progress for the forge arena."""
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator

Choice = Annotated[int, Field(ge=0, le=2)]
Rank = Annotated[int, Field(ge=0, le=3)]
Count = Annotated[int, Field(ge=0, le=999)]
Score = Annotated[int, Field(ge=0, le=999_999)]


class Prism(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    kind: Choice
    partner: Choice
    squad: bool
    core: Choice
    gear: int = Field(ge=-1, le=5)
    ranks: list[Rank] = Field(min_length=6, max_length=6)
    shards: list[Count] = Field(min_length=3, max_length=3)
    dust: int = Field(ge=0, le=9_999)
    cleared: list[Count] = Field(min_length=2, max_length=2)
    wins: Score
    losses: Score
    streak: Score
    best: Score
    sound: bool
    reduced: bool

    @model_validator(mode="after")
    def valid_loadout(self):
        if self.kind == self.partner:
            raise ValueError("接力伙伴须选择不同职业")
        if self.gear != -1 and not self.ranks[self.gear]:
            raise ValueError("只能装备已合成的星器")
        return self


class PrismSave(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    revision: int = Field(ge=0, le=2**53 - 1)
    profile: Prism
