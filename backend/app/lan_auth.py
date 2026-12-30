"""Ordinary users only. The TLS boundary validates the peer, origin and framing first."""
from collections import deque
from contextlib import closing, contextmanager
from pathlib import Path
import re
import sqlite3
from threading import BoundedSemaphore, Lock
from time import monotonic
import unicodedata

from fastapi import FastAPI, HTTPException, Request, Response

from .auth.permissions import ADMIN
from .auth.routes import Credentials
from .auth.store import Accounts, AuthError, SESSION_SECONDS, checked, normalize

COOKIE = "__Host-lan_session"
LAN_ID = 0x4C414E31  # LAN1, reserved for the LAN account database
SIGN_IN = {("POST", "/api/auth/register"), ("POST", "/api/auth/login")}
SESSION = ("GET", "/api/auth/session")


class LanAccounts(Accounts):
    @contextmanager
    def connect(self):
        # A missing or replaced file must not reset authentication on a live server.
        if not checked(self.path).is_file():
            raise OSError("内网账号库已丢失")
        with closing(sqlite3.connect(self.path.as_uri() + "?mode=rw", uri=True)) as db:
            if db.execute("PRAGMA application_id").fetchone() != (LAN_ID,):
                raise OSError("内网账号库标记不匹配")
            db.execute("PRAGMA foreign_keys = ON")
            with db:
                yield db

    def initialize_admin(self, password: str) -> bool:
        raise PermissionError("内网版不提供管理员")


def open_accounts(database: Path) -> LanAccounts:
    # The launcher owns the exclusive directory lock. Check the marker before
    # Accounts.connect can initialize tables in an unrelated SQLite database.
    accounts = LanAccounts(database)
    path = checked(accounts.path)
    if database.exists() or database.is_symlink():
        raise ValueError("内网目录中不能有旧版主库")
    if path.exists():
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("PRAGMA application_id").fetchone() != (LAN_ID,):
                raise ValueError("账号库不是内网专用库")
    else:
        if accounts.players.exists() or accounts.players.is_symlink():
            raise ValueError("已有玩家目录，缺少原内网账号库")
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        path.touch(mode=0o600, exist_ok=False)
        with closing(sqlite3.connect(path)) as db:
            db.execute(f"PRAGMA application_id={LAN_ID}")
    # Initialize the existing schema once, only after checking the file marker.
    with Accounts.connect(accounts) as db:
        if db.execute("SELECT 1 FROM users WHERE role!='user' OR name_key=?", (ADMIN,)).fetchone():
            raise ValueError("内网账号库仅允许普通用户")
    return accounts


def session_token(request: Request) -> str | None:
    # Cookie parsers normally keep the last occurrence. Reject ambiguity instead.
    headers = request.headers.getlist("cookie")
    if len(headers) > 1:
        return None
    token = ""
    for field in headers[0].split(";") if headers else ():
        name, _, value = field.partition("=")
        if name.strip() == COOKIE:
            if token or not re.fullmatch(r"[A-Za-z0-9_-]{43}", value):
                return None
            token = value
    return token


def catalog(user):
    return [dict(app, description="三间单人牌室，使用虚拟筹码入座或旁观电脑对局。")
            if app["id"] == "poker" else app for app in user.applications()
            if app["id"] in {"poker", "bridge", "japanese", "spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound"}]


def profile(user, tag):
    apps = catalog(user)
    return {**user.profile(tag), "applications": apps, "permissions": [app["id"] for app in apps]}


class Attempts:
    """Bound all sign-in requests before parsing, including malformed and successful ones."""
    def __init__(self):
        self.recent = deque()
        self.lock = Lock()

    def allow(self, peer: str) -> bool:
        with self.lock:
            now = monotonic()
            while self.recent and self.recent[0][0] <= now - 60:
                self.recent.popleft()
            if len(self.recent) >= 40 or sum(ip == peer for _, ip in self.recent) >= 10:
                return False
            self.recent.append((now, peer))
            return True


def install_sign_in(app: FastAPI, accounts: Accounts):
    # These synchronous endpoints run on worker threads. Never queue a wave
    # of costly password hashes behind the event loop or the game handlers.
    verifying = BoundedSemaphore(2)

    def sign_in(body, request, response, *, register):
        if not verifying.acquire(blocking=False):
            raise HTTPException(429, "登录繁忙，请稍后重试")
        try:
            _, key = normalize(body.username)
            if key == ADMIN:
                raise AuthError("该用户名不可用", 409)
            password = body.password.get_secret_value()
            if register:
                value = unicodedata.normalize("NFKC", password).strip()
                if (min(len(password.strip()), len(value)) < 16 or len(set(value)) < 8 or key in value.casefold()
                        or not any(c.isalpha() for c in value) or not any(c.isdigit() for c in value)
                        or not any(not c.isalnum() and not c.isspace() for c in value)):
                    raise AuthError("密码须为 16–128 位，至少 8 种字符，包含文字、数字与符号，不能包含用户名。")
            user, token, tag = accounts.authenticate(
                body.username, password, register=register, previous=request.state.token)
        except AuthError as exc:
            if exc.status == 429:
                raise HTTPException(429, "尝试过于频繁，请一分钟后再试") from None
            if not register:
                raise HTTPException(401, "用户名或密码错误") from None
            raise HTTPException(exc.status, str(exc)) from None
        finally:
            verifying.release()
        if user.role != "user":
            accounts.revoke(token)
            raise HTTPException(401, "用户名或密码错误")
        response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, path="/",
                            secure=True, httponly=True, samesite="strict")
        return profile(user, tag)

    @app.post("/api/auth/register")
    def register(body: Credentials, request: Request, response: Response):
        return sign_in(body, request, response, register=True)

    @app.post("/api/auth/login")
    def login(body: Credentials, request: Request, response: Response):
        return sign_in(body, request, response, register=False)

    @app.post("/api/auth/logout", status_code=204)
    def logout(request: Request, response: Response):
        accounts.revoke(request.state.token)
        response.delete_cookie(COOKIE, path="/", secure=True, httponly=True, samesite="strict")

    @app.get("/api/auth/session")
    def session(request: Request):
        return profile(request.state.user, request.state.tag)
