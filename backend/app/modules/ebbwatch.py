"""Tidal campaign save envelope. The client replays and validates each order."""
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator


Choice = Annotated[int, Field(ge=0, le=2)]
TalentMask = Annotated[int, Field(ge=0, le=15)]
Order = Annotated[int, Field(ge=0, le=29_999)]


class Ebbwatch(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    version: int = Field(ge=1, le=1)
    medals: list[Choice] = Field(min_length=6, max_length=6)
    gear: list[Choice] = Field(min_length=3, max_length=3)
    talents: list[TalentMask] = Field(min_length=3, max_length=3)
    chapter: int = Field(ge=-1, le=5)
    orders: list[Order] = Field(max_length=144)
    reduced: bool

    @model_validator(mode="after")
    def check_campaign(self):
        cleared = next((i for i, medal in enumerate(self.medals) if not medal), len(self.medals))
        if any(self.medals[cleared:]) or self.chapter > cleared:
            raise ValueError("请按顺序解锁章节")
        if self.chapter == -1 and self.orders:
            raise ValueError("未进入战场时不能保存战斗指令")
        points = min(3, (sum(self.medals) + 1) // 2)
        for mask in self.talents:
            if mask.bit_count() > points or ((mask >> 2) & ~mask):
                raise ValueError("技艺点数或前置技艺不符")
        for order in self.orders:
            kind, target = divmod(order % 10_000, 1_000)
            if not ((kind == 1 and target < 72) or
                    (kind in (2, 3) and target < 10) or
                    (kind == 4 and target == 0)):
                raise ValueError("指令格式无效")
        return self


class EbbwatchSave(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    revision: int = Field(ge=0, le=2**53 - 1)
    profile: Ebbwatch
