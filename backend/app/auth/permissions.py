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
    dict(id="spark", name="霆芽荒野", description="带着小雷兽穿越末日荒野，连杀爆发、锻造装备，迎击八地首领。",
         status="可玩", route="/apps/spark"),
    dict(id="aero", name="星隼航线", description="驾驶星隼冲破弹幕，搭配主炮、僚机与导弹，在七条航线迎战旗舰。",
         status="可玩", route="/apps/aero"),
    dict(id="dew", name="露庭守望", description="培育花草伙伴，收集露滴。在五座花园布置防线，迎战变异兽与五位首领。",
         status="可玩", route="/apps/dew"),
    dict(id="frostline", name="霜线疾降", description="穿越三条雪道，掠过旗门、腾空翻转，挑战个人最佳用时。",
         status="可玩", route="/apps/frostline"),
    dict(id="ebbwatch", name="潮碑守夜", description="率领三位守灯人远航，在六章海岛战棋中利用地形与队友配合。",
         status="可玩", route="/apps/ebbwatch"),
    dict(id="prism", name="星炉对决", description="长风擂台支持单挑、三人接力与训练，也可切换合成竞技。",
         status="可玩", route="/apps/prism"),
    dict(id="tidebound", name="潮痕", description="在海岛遗迹间奔跑，转弯、跳跃和滑铲，摆脱身后的追逐。",
         status="可玩", route="/apps/tidebound"),
    dict(id="news", name="AI 新闻角", description="查看采集状态。启用后可按日期和分类查找官方 AI 新闻原题。", status="可查看", route="/apps/news"),
    dict(id="atlas", name="Code Atlas", description="在隔离的浏览器页面查看代码关系、风险和差异。只导入获准公开的报告。", status="可分析", route="/apps/atlas"),
)


@dataclass(frozen=True)
class User:
    id: str
    username: str
    role: str

    def can(self, capability: str) -> bool:
        if capability == "updates":
            return self.role == "admin" and self.username == ADMIN
        return self.role in ("user", "admin") and capability in ("poker", "bridge", "japanese", "spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound", "news", "atlas")

    def applications(self):
        return [app for app in APPLICATIONS if self.can(app["id"])]

    def profile(self, tag: str):
        return dict(username=self.username, role=self.role, applications=self.applications(),
                    permissions=[p for p in ("poker", "updates", "bridge", "japanese", "spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound", "news", "atlas") if self.can(p)],
                    sessionTag=tag)
