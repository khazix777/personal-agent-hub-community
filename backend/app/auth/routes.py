"""Only the loopback UI may send authenticated requests to this single-process app."""
import asyncio
import re
import sqlite3

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

from .store import Accounts, AuthError, SESSION_SECONDS

COOKIE = "hub_session"
PUBLIC = {("POST", "/api/auth/register"), ("POST", "/api/auth/login")}
SHARED = {("GET", "/api/auth/session"), ("POST", "/api/auth/logout"), ("GET", "/api/apps")}
UPDATES = {("GET", "/api/updates/session"), ("POST", "/api/updates/check"), ("POST", "/api/updates/apply")}
BRIDGE = {("GET", "/api/bridge/state"), ("POST", "/api/bridge/bid"), ("POST", "/api/bridge/play"),
          ("POST", "/api/bridge/ai"), ("POST", "/api/bridge/next")}
JAPANESE = {("GET", "/api/japanese/state"), ("POST", "/api/japanese/favorite"),
            ("POST", "/api/japanese/study"), ("POST", "/api/japanese/quiz")}
ARCADE = {(method, "/api/arcade/" + game): game
          for game in ("spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound") for method in ("GET", "PUT")}


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    username: str = Field(min_length=1, max_length=128)
    password: SecretStr = Field(min_length=1, max_length=128)

    @field_validator("password")
    @classmethod
    def valid_unicode(cls, value):
        value.get_secret_value().encode("utf-8")
        return value


def error(code, detail):
    return JSONResponse({"detail": detail}, status_code=code)


def install_auth(app: FastAPI, accounts: Accounts, ui_port: int, poker_routes: set):
    host = f"127.0.0.1:{ui_port}"

    async def authorize(request):
        method = request.method
        path = request.scope["path"]
        route = (method, path)
        if route == ("GET", "/api/health"):
            return
        headers = request.headers
        origins = headers.getlist("origin")
        if (not request.client or request.client.host not in ("127.0.0.1", "::1")
                or headers.getlist("host") != [host]
                or headers.getlist("sec-fetch-site") not in ([], ["same-origin"])
                or ((origins or method != "GET") and origins != ["http://" + host])):
            return error(403, "请从本机页面访问")
        if route in PUBLIC:
            length = headers.get("content-length", "")
            if not length.isdecimal() or len(length) > 5 or int(length) > 4096 or "transfer-encoding" in headers:
                return error(413, "请求大小无效")
            if headers.get("content-type", "").split(";")[0].strip() != "application/json":
                return error(415, "请使用 JSON 请求")
            return

        session = await asyncio.to_thread(accounts.session, request.cookies.get(COOKIE, ""))
        if not session:
            return error(401, "请登录")
        user, tag = session
        # An older tab can still have another player's UI while the cookie has changed.
        if headers.getlist("x-hub-session") not in ([], [tag]):
            return error(401, "账号已切换，请刷新")
        request.state.user, request.state.tag = session
        if route in {("GET", "/api/news"), ("GET", "/api/atlas/workspace")}:
            if request.scope["query_string"] or not user.can(path.split("/")[2]):
                return error(403, "无权访问")
            if path == "/api/news" and headers.getlist("x-hub-session") == [tag]:
                return
            if (path == "/api/atlas/workspace" and headers.getlist("sec-fetch-dest") == ["iframe"]
                    and headers.getlist("sec-fetch-site") == ["same-origin"]):
                return
            return error(403, "请从应用中心进入")
        if route in SHARED or (route in poker_routes and user.can("poker")):
            return
        if path.startswith("/api/ai/"):
            if not (route in {("GET", "/api/ai/state"), ("GET", "/api/ai/local")} or method == "POST" and path in {
                    "/api/ai/start", "/api/ai/finish", "/api/ai/cancel", "/api/ai/models",
                    "/api/ai/select", "/api/ai/usage", "/api/ai/test", "/api/ai/logout", "/api/ai/local/test"}):
                return error(404, "没有这个接口")
            if headers.getlist("x-hub-session") != [tag]:
                return error(403, "请重新登录")
            if method == "POST":
                length = headers.get("content-length", "")
                if (not length.isdecimal() or len(length) > 5 or int(length) > 4096
                        or "transfer-encoding" in headers):
                    return error(413, "请求大小无效")
                if headers.get("content-type", "").split(";")[0].strip() != "application/json":
                    return error(415, "请使用 JSON 请求")
            return
        # Reject missing tags and unprivileged users before parsing any learning payload.
        if route in JAPANESE:
            if not user.can("japanese") or headers.getlist("x-hub-session") != [tag]:
                return error(403, "无权访问")
            return
        if route in ARCADE:
            if not user.can(ARCADE[route]) or headers.getlist("x-hub-session") != [tag]:
                return error(403, "无权访问")
            if request.query_params:
                return error(422, "不接受额外参数")
            if method == "PUT":
                length = headers.get("content-length", "")
                if (not length.isdecimal() or len(length) > 5 or int(length) > 4096
                        or "transfer-encoding" in headers):
                    return error(413, "请求大小无效")
                if headers.get("content-type", "").split(";")[0].strip() != "application/json":
                    return error(415, "请使用 JSON 请求")
            return
        if path.startswith("/api/bridge/") and headers.getlist("x-hub-session") != [tag]:
            return error(403, "无权访问")
        bridge_history = method == "GET" and re.fullmatch(r"/api/bridge/history/[0-9]+", path)
        if (route in BRIDGE or bridge_history) and user.can("bridge"):
            return
        if not user.can("updates"):
            return error(403, "无权访问")
        if route not in UPDATES:
            return error(404, "没有这个接口")

    @app.middleware("http")
    async def boundary(request, call_next):
        try:
            denied = await authorize(request)
            response = denied if denied is not None else await call_next(request)
        except (OSError, sqlite3.Error):
            response = error(503, "本机数据库不可用")
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        # FastAPI validation details can echo the entire invalid payload, including passwords.
        return error(422, "请求字段或格式不正确")

    def sign_in(body, request, response, *, register):
        try:
            user, token, tag = accounts.authenticate(
                body.username, body.password.get_secret_value(), register=register,
                previous=request.cookies.get(COOKIE, ""))
        except AuthError as exc:
            raise HTTPException(exc.status, str(exc)) from None
        response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, path="/api", httponly=True, samesite="strict")
        return user.profile(tag)

    @app.post("/api/auth/register")
    def register(body: Credentials, request: Request, response: Response):
        return sign_in(body, request, response, register=True)

    @app.post("/api/auth/login")
    def login(body: Credentials, request: Request, response: Response):
        return sign_in(body, request, response, register=False)

    @app.post("/api/auth/logout", status_code=204)
    def logout(request: Request, response: Response):
        accounts.revoke(request.cookies[COOKIE])
        response.delete_cookie(COOKIE, path="/api", httponly=True, samesite="strict")

    @app.get("/api/auth/session")
    def session(request: Request):
        return request.state.user.profile(request.state.tag)

    @app.get("/api/apps")
    def apps(request: Request):
        return request.state.user.applications()
