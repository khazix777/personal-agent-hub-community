"""The role comes only from the account joined to a live session."""
from dataclasses import dataclass

ADMIN = "khazix777"
APPLICATIONS = (
    dict(id="poker", name="德州扑克", description="三间本地牌室，使用虚拟筹码入座或旁观。",
         status="可玩", route="/apps/poker/rooms"),
    dict(id="bridge", name="合约桥牌", description="发牌前任选东、南、西、北，对家是你的电脑搭档。每个账号独立保存牌局，可续局和逐墩复盘。",
         status="可玩", route="/apps/bridge"),
    dict(id="japanese", name="日语学习馆", description="从通勤闲聊到技术评审，翻卡学表达，用假名和中文小测巩固记忆。",
         status="可学习", route="/apps/japanese"),
    dict(id="kart", name="逐风卡丁车", description="在海风环线挑战四名电脑车手，或到训练场练习漂移、连喷与氮气加速。",
         status="可玩", route="/apps/kart"),
)


@dataclass(frozen=True)
class User:
    id: str
    username: str
    role: str

    def can(self, capability: str) -> bool:
        if capability == "updates":
            return self.role == "admin" and self.username == ADMIN
        return self.role in ("user", "admin") and capability in ("poker", "bridge", "japanese", "kart")

    def applications(self):
        return [app for app in APPLICATIONS if self.can(app["id"])]

    def profile(self, tag: str):
        return dict(username=self.username, role=self.role, applications=self.applications(),
                    permissions=[p for p in ("poker", "updates", "bridge", "japanese", "kart") if self.can(p)],
                    sessionTag=tag)
