"""The LAN site's private ASGI component. Only the TLS launcher may serve it."""
import asyncio
from contextlib import asynccontextmanager
import logging
from pathlib import Path
import re
import sqlite3
from threading import RLock
from time import monotonic

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError

from .auth.routes import BRIDGE, JAPANESE, error
from .lan_auth import Attempts, SESSION, SIGN_IN, catalog, install_sign_in, open_accounts, session_token
from .modules.arcade import arcade_router
from .modules.bridge.routes import bridge_router
from .modules.japanese.routes import japanese_router
from .modules.poker.routes import poker_router
from .modules.poker.rooms import ROOMS, Rooms, room_router

_ROOM_PATHS = {f"/api/poker/rooms/{key}" for key in ROOMS}
ROUTES = frozenset({
    *SIGN_IN, SESSION, ("POST", "/api/auth/logout"), ("GET", "/api/apps"), ("GET", "/api/health"),
    *BRIDGE, *JAPANESE,
    ("GET", "/api/poker/table"), ("GET", "/api/poker/review"), ("POST", "/api/poker/actions"),
    ("GET", "/api/poker/rooms"),
    *(("GET", path) for path in _ROOM_PATHS),
    *(("GET", path + "/review") for path in _ROOM_PATHS),
    *(("POST", path + "/actions") for path in _ROOM_PATHS),
    *((method, "/api/arcade/" + game) for game in ("spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound") for method in ("GET", "PUT")),
})


def allowed_route(method: str, path: str) -> bool:
    return (method, path) in ROUTES or (
        method == "GET" and re.fullmatch(r"/api/bridge/history/[1-9][0-9]{0,8}", path) is not None)


class Tables:
    """Run only the ordinary player's own local tables while they visit the lobby or rooms."""
    def __init__(self, accounts, lock):
        self.accounts, self.lock = accounts, lock
        self.active = {}

    def get(self, request: Request):
        user = request.state.user
        path = self.accounts.game_path(user)
        with self.lock:
            if user.id not in self.active:
                rooms = Rooms(path, self.lock)
                rooms.start()
            else:
                rooms, _ = self.active[user.id]
            self.active[user.id] = (rooms, monotonic() + 30)
            return rooms

    def tick(self):
        # Visible clients refresh the room or lobby every 1–5 seconds.
        # Disconnected clients do not keep three simulated tables running for
        # the entire lifetime of the browser session.
        with self.lock:
            now = monotonic()
            for uid in list(self.active):
                if self.active[uid][1] <= now:
                    del self.active[uid]
            active = list(self.active.values())
        for rooms, _ in active:
            try:
                rooms.tick()
            except (OSError, sqlite3.Error, ValueError, KeyError, IndexError, TypeError):
                logging.getLogger(__name__).error("牌室存档暂不可用")

    @asynccontextmanager
    async def lifespan(self, app):
        stop = asyncio.Event()

        async def clock():
            while not stop.is_set():
                await asyncio.to_thread(self.tick)
                try:
                    await asyncio.wait_for(stop.wait(), timeout=0.10)
                except asyncio.TimeoutError:
                    pass

        task = asyncio.create_task(clock())
        try:
            yield
        finally:
            stop.set()
            await task
            self.active.clear()


def create_api(database: Path) -> FastAPI:
    accounts = open_accounts(database)
    attempts = Attempts()
    lock = RLock()
    tables = Tables(accounts, lock)
    app = FastAPI(lifespan=tables.lifespan, openapi_url=None, redirect_slashes=False)

    async def authorize(request):
        route = (request.method, request.scope["path"])
        if not allowed_route(*route):
            return error(404, "没有这个接口")
        token = session_token(request)
        if token is None:
            return error(400, "会话格式无效")
        request.state.token = token
        if route in SIGN_IN:
            if not request.client or not attempts.allow(request.client.host):
                return error(429, "尝试过于频繁，请一分钟后再试")
            return
        session = await asyncio.to_thread(accounts.session, token)
        if not session or session[0].role != "user":
            return error(401, "请登录")
        user, tag = session
        tags = request.headers.getlist("x-hub-session")
        if tags and tags != [tag]:
            return error(401, "账号已切换，请刷新")
        if not tags and route != SESSION:
            return error(403, "请重新登录")
        request.state.user, request.state.tag = user, tag

    @app.middleware("http")
    async def boundary(request, call_next):
        try:
            denied = await authorize(request)
            response = denied if denied is not None else await call_next(request)
        except (OSError, sqlite3.Error):
            response = error(503, "存档暂不可用")
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        return error(422, "请求字段或格式不正确")

    @app.get("/api/health")
    def health():
        # Every authenticated request already verified the account in SQLite.
        return {"status": "ok"}

    @app.get("/api/apps")
    def apps(request: Request):
        return catalog(request.state.user)

    install_sign_in(app, accounts)
    app.include_router(room_router(tables.get))
    app.include_router(poker_router(tables.get))
    app.include_router(bridge_router(accounts.game_path, lock))
    app.include_router(japanese_router(accounts.game_path, lock))
    app.include_router(arcade_router(accounts.game_path, lock))
    return app
