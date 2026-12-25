"""Local-only ChatGPT plan permissions. A saved OAuth profile alone never enables a job."""
from dataclasses import dataclass
from hashlib import sha256
from threading import Event, RLock

from . import plan_auth, plan_inference
from .plan_callback import Pending
from .runtime import Failure, Throttle, connect, epoch, midnight


def used(db, now):
    return db.execute("SELECT COUNT(*) FROM ai_calls WHERE at>=?", (midnight(now),)).fetchone()[0]


class Connections:
    """Server-side partition by authenticated local user. No user id accepted from the UI."""

    def __init__(self, accounts):
        self.accounts = accounts
        self.lock = RLock()
        self.clients = {}

    def for_user(self, user):
        with self.lock:
            if user not in self.clients:
                self.clients[user] = Plan(self.accounts, user)
            return self.clients[user]

    def close(self):
        with self.lock:
            for client in self.clients.values():
                client.close()
            self.clients.clear()


@dataclass(frozen=True)
class Permission:
    tag: str
    profile: str
    daily_limit: int


class Plan:
    """An isolated connection set per local account. No session cookie or OAuth token in the local database."""

    def __init__(self, accounts, user):
        self.accounts, self.owner = accounts, user
        self.path = accounts.game_path(user)
        installation = sha256(f"{plan_auth.APP_NAME}\0{accounts.path.resolve()}".encode()).hexdigest()
        self.auth = plan_auth.Auth(installation + user.id, installation=installation)
        self.pending = None
        self.lock = RLock()
        self.throttle = Throttle(Event())
        self.now = epoch
        self.on_pause = None
        self.permission = None
        self.catalog = []
        self.catalog_for = None
        self.reason = ""
        with connect(self.path, write=True) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS ai_calls (
                       id INTEGER PRIMARY KEY, at INTEGER NOT NULL, model TEXT NOT NULL, profile TEXT NOT NULL,
                       input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER)""")
            db.execute("CREATE INDEX IF NOT EXISTS ai_day ON ai_calls(at)")
            db.execute("CREATE TABLE IF NOT EXISTS ai_welcome (seen INTEGER PRIMARY KEY)")

    def live(self, tag):
        if self.throttle.stop.is_set():
            return False
        with self.accounts.connect() as db:
            return bool(db.execute("""SELECT 1 FROM sessions JOIN users ON users.id=sessions.user_id
                                   WHERE tag=? AND expires>? AND users.id=? AND username=? AND role=?""",
                                   (tag, epoch(), self.owner.id, self.owner.username, self.owner.role)).fetchone())

    def session(self, tag):
        if not self.live(tag):
            raise Failure("本机会话已失效，请重新登录并确认用量")

    def expire(self):
        permission = self.permission
        if permission and not self.live(permission.tag):
            with self.lock:
                if self.permission is permission:
                    self.pause("本机会话已结束，请重新确认用量")

    def pause(self, reason="", *, clear=False):
        self.permission = None
        self.reason = reason
        if clear:
            self.catalog, self.catalog_for = [], None
        if self.on_pause:
            self.on_pause()

    def close(self):
        with self.lock:
            self.throttle.stop.set()
            self.permission = None
            self.cancel_pending()

    def status(self, tag):
        self.expire()
        with self.lock:
            try:
                status = self.auth.status()
            except Failure as error:
                status = dict(active=None, profiles=[])
                self.reason = str(error)
            active = status["active"]
            connected = any(p["id"] == active and p["connected"] for p in status["profiles"])
            if self.permission and (not connected or self.permission.profile != active):
                self.pause("连接失效，请重新授权", clear=True)
            permission = self.permission
            available = bool(permission and permission.tag == tag)
            with connect(self.path) as db:
                today = used(db, self.now())
            label = "已连接，用量已暂停" if connected else "未连接"
            if permission:
                label = "已启用 ChatGPT 套餐" if available else "另一本机会话已启用，请先暂停"
            return dict(status, catalog=self.catalog if connected and self.catalog_for == active else [],
                        paused=not permission, available=available, today=today,
                        daily_limit=permission.daily_limit if permission else 1, status=self.reason or label)

    def cancel_pending(self):
        if self.pending:
            self.pending.cancel()
            self.pending = None

    def begin(self, tag, profile):
        with self.lock:
            self.session(tag)
            self.cancel_pending()
            try:
                self.pending = Pending(self.auth, profile, tag)
            except OSError:
                raise Failure("无法启动本机回调，请检查本机权限") from None
            return dict(attempt=self.pending.key, url=self.pending.flow.url)

    def finish(self, tag, key, *, cancel=False):
        with self.lock:
            pending = self.pending
            if not pending or pending.key != key or pending.tag != tag:
                raise Failure("授权请求无效或会话已变化")
            if cancel:
                self.cancel_pending()
                return {"ok": True}

            def check():
                pending.check()
                self.session(tag)

            check()
            pair = pending.take()
            if pair is None:
                return {"pending": True}
            try:
                profile = self.auth.complete(*pair, check)
                self.pause(clear=True)
                with connect(self.path, write=True) as db:
                    first = db.execute("INSERT OR IGNORE INTO ai_welcome VALUES(1)").rowcount
                return dict(pending=False, profile=profile, first_sign_in=bool(first))
            finally:
                self.cancel_pending()

    def select(self, tag, profile):
        with self.lock:
            self.session(tag)
            self.cancel_pending()
            self.auth.select(profile)
            self.pause(clear=True)

    def logout(self, tag, profile):
        with self.lock:
            self.session(tag)
            self.cancel_pending()
            if self.auth.status()["active"] == profile:
                self.pause(clear=True)
            return self.auth.logout(profile)

    def require_active(self, tag, profile):
        self.session(tag)
        status = self.auth.status()
        if status["active"] != profile or not any(p["id"] == profile and p["connected"]
                                                  for p in status["profiles"]):
            raise Failure("请先选择已连接的 ChatGPT 账号")

    def denied(self, profile, error):
        if error.pause:
            self.pause(str(error))
            if error.status == 401 or error.code in {"subscription_sharing_invalid_user", "invalid_token"}:
                self.auth.invalidate(profile)

    def models(self, tag, profile):
        with self.lock:
            self.require_active(tag, profile)
            try:
                items = plan_inference.catalog(self.auth.access(profile), lambda: self.session(tag))
            except plan_inference.PlanError as error:
                self.denied(profile, error)
                raise
            self.catalog_for, self.catalog = profile, items

    def usage(self, tag, profile, paused, limit):
        with self.lock:
            self.session(tag)
            if paused:
                if not self.permission or self.permission.profile != profile:
                    raise Failure("连接已变化，请刷新用量状态")
                self.pause()
                return
            self.require_active(tag, profile)
            if self.catalog_for != profile or not self.catalog:
                raise Failure("请先刷新 ChatGPT 模型列表")
            if self.permission and self.permission.tag != tag:
                raise Failure("请先暂停另一会话的套餐授权")
            self.reason = ""
            self.permission = Permission(tag, profile, limit)

    # These checks may run inside a game transaction. Never wait for self.lock
    # or the credential store here. Permission replacement cancels in-flight work.
    def check(self, permission, profile, model):
        if (not permission or permission is not self.permission or profile != permission.profile
                or self.catalog_for != profile or not any(item["slug"] == model for item in self.catalog)):
            raise Failure("请核对 ChatGPT 连接、用量开关及可用模型")
        self.session(permission.tag)

    def authorize(self, tag, profile, model):
        permission = self.permission
        if not permission or tag is not None and tag != permission.tag:
            raise Failure("请在当前会话中明确授权使用 ChatGPT 套餐")
        self.check(permission, profile, model)
        return permission

    def respond(self, permission, model, instructions, prompt, *, validate=None, record=None):
        def check():
            self.check(permission, permission.profile, model)
            if validate:
                validate()

        self.throttle.wait()
        with connect(self.path, write=True) as db:
            check()
            now = self.now()
            if used(db, now) >= permission.daily_limit:
                raise Failure("ChatGPT 套餐今日已达本机次数上限")
            # An interrupted request can still incur usage. Reserve before any network activity.
            call_id = db.execute("INSERT INTO ai_calls(at,model,profile) VALUES(?,?,?)",
                                 (now, model, permission.profile)).lastrowid
        try:
            check()
            token = self.auth.access(permission.profile)
            raw, counts = plan_inference.respond(token, model, instructions, prompt, check)
            with connect(self.path, write=True) as db:
                db.execute("""UPDATE ai_calls SET input_tokens=?,output_tokens=?,total_tokens=? WHERE id=?""",
                           (counts["input_tokens"], counts["output_tokens"], counts["total_tokens"], call_id))
            if record:
                record(counts)
                return plan_inference.parse_json(raw, token)
            return counts
        except plan_inference.PlanError as error:
            with self.lock:
                if self.permission is permission:
                    self.denied(permission.profile, error)
            raise
        except Failure:
            with self.lock:
                if self.permission is permission:
                    self.pause("请求已停止，请核对账号和连接后重新确认用量")
            raise

    def test(self, tag, profile, model):
        permission = self.authorize(tag, profile, model)
        return self.respond(permission, model, "只回复 OK。", "确认连接")
