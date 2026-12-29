from contextlib import asynccontextmanager
import asyncio
import logging
from pathlib import Path
import sqlite3
import os
from threading import RLock
from time import monotonic

from fastapi import FastAPI, Request, Response

from .modules.bulletin import Bulletin

from .auth.routes import install_auth
from .auth.store import Accounts
from .updates.checkout import Checkout
from .updates.routes import update_router
from .db import DEFAULT_DATABASE
from .modules.ai.plan import Connections
from .modules.ai.plan_routes import plan_router
from .modules.arcade import arcade_router
from .modules.bridge.routes import bridge_router
from .modules.japanese.routes import japanese_router
from .modules.poker.routes import poker_router
from .modules.poker.rooms import ROOMS, Rooms, room_router


def create_app(database: Path = DEFAULT_DATABASE, *, updater: Checkout | None = None, ui_port: int = 5173) -> FastAPI:
    accounts = Accounts(database)
    bulletin = Bulletin(database)
    game_lock = RLock()
    connections = Connections(accounts)
    room_factory = Rooms
    games = {}
    next_cleanup = 0.0

    def get_rooms(request: Request):
        user = request.state.user
        path = accounts.game_path(user)
        # No startup, health check or registration can initialize an unclaimed legacy save.
        with game_lock:
            if user.id not in games:
                rooms = room_factory(path, game_lock)
                rooms.start()
                games[user.id] = rooms
            return games[user.id]

    def tick():
        nonlocal next_cleanup
        with game_lock:
            # Only keep clocks for players with a live session. Restore lazily on return.
            if games and monotonic() >= next_cleanup:
                next_cleanup = monotonic() + 5
                try:
                    for user_id in games.keys() - accounts.active_ids():
                        del games[user_id]
                except (OSError, sqlite3.Error):
                    logging.getLogger(__name__).error("无法核对牌室会话")
            active = list(games.values())
        for rooms in active:
            try:
                rooms.tick()
            except (OSError, sqlite3.Error, ValueError, KeyError, IndexError, TypeError):
                logging.getLogger(__name__).error("本机牌室数据库无法访问")

    @asynccontextmanager
    async def lifespan(app):
        stop = asyncio.Event()

        async def clock():
            while not stop.is_set():
                await asyncio.to_thread(tick)
                try:
                    await asyncio.wait_for(stop.wait(), timeout=0.10)
                except asyncio.TimeoutError:
                    pass

        task = asyncio.create_task(clock())
        news_task = asyncio.create_task(bulletin.run(stop))
        try:
            yield
        finally:
            stop.set()
            await task
            await news_task
            await asyncio.to_thread(connections.close)

    app = FastAPI(lifespan=lifespan, title="Personal Agent Hub Community", openapi_url=None, redirect_slashes=False)
    poker_routes = {("GET", "/api/poker/table"), ("GET", "/api/poker/review"),
                    ("POST", "/api/poker/actions"), ("GET", "/api/poker/rooms")}
    for key in ROOMS:
        path = f"/api/poker/rooms/{key}"
        poker_routes.update({("GET", path), ("GET", path + "/review"), ("POST", path + "/actions")})
    install_auth(app, accounts, ui_port, poker_routes)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        with accounts.connect() as db:
            db.execute("PRAGMA schema_version").fetchone()
        return {"status": "ok"}

    @app.get("/api/atlas/workspace")
    def workspace():
        # A fixed build artifact only. No project path or report ever enters the API.
        root = Path(__file__).resolve().parents[2]
        page = root / ".cache" / "atlas.html"
        if page.resolve() != page or not page.is_file():
            return Response("请重启本机前端。", status_code=503)
        return Response(page.read_bytes(), media_type="text/html", headers={
            "Content-Security-Policy": "sandbox allow-scripts; frame-ancestors 'self'; connect-src 'none'; "
                                       "base-uri 'none'; form-action 'none'; object-src 'none'",
            "X-Frame-Options": "SAMEORIGIN",
            "X-DNS-Prefetch-Control": "off",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=()",
        })

    app.include_router(bulletin.router)
    app.state.connections = connections
    app.include_router(plan_router(connections))
    app.include_router(room_router(get_rooms))
    app.include_router(poker_router(get_rooms))
    app.include_router(bridge_router(accounts.game_path, game_lock))
    app.include_router(japanese_router(accounts.game_path, game_lock))
    app.include_router(arcade_router(accounts.game_path, game_lock))
    if updater is not None:
        app.include_router(update_router(updater, accounts.game_paths, game_lock, ui_port))
    return app


app = create_app(updater=Checkout(Path(__file__).resolve().parents[2])
                 if os.environ.get("HUB_LOCAL_UPDATES") == "1" else None)
