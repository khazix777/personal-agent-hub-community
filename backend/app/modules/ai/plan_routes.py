"""One model account manager per logged-in local user."""
from functools import wraps
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

from . import local
from .runtime import Failure

ProfileId = Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]


class Command(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class Consent(Command):
    consent: bool

    @field_validator("consent")
    @classmethod
    def accepted(cls, value):
        if not value:
            raise ValueError
        return value


class Question(Consent):
    model: str = Field(max_length=32)
    prompt: str = Field(min_length=1, max_length=400)


class Start(Consent):
    profile: ProfileId | None


class Attempt(Command):
    attempt: str = Field(pattern=r"^[A-Za-z0-9_-]{32}$")


class Selection(Command):
    profile: ProfileId


class Usage(Selection):
    paused: bool
    daily_limit: int = Field(ge=1, le=6)


class Test(Consent, Selection):
    model: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


def safe(handler):
    @wraps(handler)
    def dispatch(*args, **kwargs):
        try:
            return handler(*args, **kwargs)
        except Failure as error:
            # An upstream denial must not sign the local user out of the Hub.
            raise HTTPException(409, str(error)) from None
    return dispatch


def plan_router(connections):
    def current(request: Request):
        if request.headers.getlist("x-hub-session") != [request.state.tag]:
            raise HTTPException(403, "请重新登录")
        if request.query_params:
            raise HTTPException(422, "不接受查询参数")
        request.state.ai = connections.for_user(request.state.user)

    router = APIRouter(prefix="/api/ai", dependencies=[Depends(current)])

    @router.get("/local")
    @safe
    def local_models(request: Request):
        return local.probe(lambda: request.state.ai.session(request.state.tag))

    @router.post("/local/test")
    @safe
    def local_test(request: Request, body: Question):
        def check():
            request.state.ai.session(request.state.tag)
            if request.state.ai.permission:
                raise Failure("请先暂停套餐用量，再使用本机模型")
        check()
        return local.ask(body.model, body.prompt, check)

    @router.get("/state")
    @safe
    def state(request: Request):
        return request.state.ai.status(request.state.tag)

    @router.post("/start")
    @safe
    def start(request: Request, body: Start):
        return request.state.ai.begin(request.state.tag, body.profile)

    @router.post("/finish")
    @safe
    def finish(request: Request, body: Attempt):
        return request.state.ai.finish(request.state.tag, body.attempt)

    @router.post("/cancel")
    @safe
    def cancel(request: Request, body: Attempt):
        return request.state.ai.finish(request.state.tag, body.attempt, cancel=True)

    @router.post("/select")
    @safe
    def select(request: Request, body: Selection):
        request.state.ai.select(request.state.tag, body.profile)
        return {"ok": True}

    @router.post("/logout")
    @safe
    def logout(request: Request, body: Selection):
        return {"revoked": request.state.ai.logout(request.state.tag, body.profile)}

    @router.post("/models")
    @safe
    def models(request: Request, body: Selection):
        request.state.ai.models(request.state.tag, body.profile)
        return {"ok": True}

    @router.post("/usage")
    @safe
    def usage(request: Request, body: Usage):
        request.state.ai.usage(request.state.tag, body.profile, body.paused, body.daily_limit)
        return {"ok": True}

    @router.post("/test")
    @safe
    def test(request: Request, body: Test):
        return request.state.ai.test(request.state.tag, body.profile, body.model)

    return router
