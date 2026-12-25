"""Exercise actual request building and SSE handling with no live HTTP or credentials."""
from email.message import Message
from io import BytesIO
import json
from types import SimpleNamespace

import pytest

from backend.app.modules.ai import plan_inference as plan
from backend.app.modules.ai.runtime import Failure, encode

TOKEN = "synthetic-access-token"
ARGS = (TOKEN, "example-new", "返回 JSON", "公开资料")
TEXT = '{"word":"日本語"}'


@pytest.fixture
def transport(monkeypatch):
    fake = SimpleNamespace(status=200, body=b"", media="text/event-stream", size=16384, calls=[], closed=0)

    class Connection:
        def __init__(self, host, timeout):
            assert host == "api.openai.com" and 0 < timeout <= 30

        def request(self, method, path, body, headers):
            fake.calls.append((method, path, body, headers))

        def getresponse(self):
            headers = Message()
            headers["Content-Type"] = fake.media + "; charset=utf-8"
            headers["x-request-id"] = "test-request"
            body = BytesIO(fake.body)
            return SimpleNamespace(status=fake.status, headers=headers, read1=lambda n: body.read(min(n, fake.size)))

        def close(self):
            fake.closed += 1

    monkeypatch.setattr(plan, "HTTPSConnection", Connection)
    return fake


def sse(kind, **fields):
    return f"event: {kind}\r\ndata: {encode(dict(type=kind, **fields))}\r\n\r\n".encode()


def delta(text=TEXT):
    return sse("response.output_text.delta", delta=text)


def complete(**data):
    return sse("response.completed", response=data)


def message(text):
    return {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": text}]}


def test_catalog_only_server_visible_models_in_server_order(transport):
    transport.media = "application/json"
    choices = [{"slug": "example-z", "display_name": "示例 Z"}, {"slug": "example-a", "display_name": "示例 A"}]
    transport.body = encode({"models": [
        dict(choices[0], visibility="list", extra=TOKEN), dict(slug="hidden", visibility="hide"),
        dict(choices[1], visibility="list"), dict(slug="absent"),
    ]}).encode()
    assert plan.catalog(TOKEN) == choices
    assert transport.calls == [("GET", "/v1/models", None, {
        "Accept": "application/json", "Authorization": "Bearer " + TOKEN})]
    transport.body = b'{"models":[]}'
    assert plan.catalog(TOKEN) == []


@pytest.mark.parametrize("item", [
    {"slug": TOKEN}, {"slug": "../host"}, {"display_name": TOKEN}, {"display_name": "x\ny"},
])
def test_no_invalid_or_reflected_credentials_in_picker(transport, item):
    transport.media = "application/json"
    entry = dict(visibility="list", slug="listed", display_name="Listed")
    entry.update(item)
    transport.body = encode({"models": [entry]}).encode()
    with pytest.raises(plan.PlanError):
        plan.catalog(TOKEN)


def test_minimal_plan_request_and_chunked_stream(transport):
    transport.size = 1
    usage = dict(input_tokens=22, output_tokens=6, total_tokens=30)
    transport.body = (b": keepalive\r\n\r\n" + sse("response.created") + delta(TEXT[:7]) + delta(TEXT[7:])
                      + complete(status="completed", output=[{"type": "reasoning"}, message(TEXT)], usage=usage))
    assert plan.respond(*ARGS) == (TEXT, usage)
    assert plan.parse_json(TEXT, TOKEN) == {"word": "日本語"}
    (method, path, body, headers), = transport.calls
    assert (method, path, headers) == ("POST", "/v1/responses", {
        "Accept": "text/event-stream", "Content-Type": "application/json", "Authorization": "Bearer " + TOKEN})
    assert json.loads(body) == {"model": ARGS[1], "instructions": ARGS[2], "store": False, "stream": True,
                                "input": [{"role": "user", "content": ARGS[3]}]}
    assert transport.closed == 1


def test_completion_only_and_unknown_usage(transport):
    transport.body = complete(output=[message(TEXT)], usage=dict(input_tokens=True, output_tokens=-1))
    assert plan.respond(*ARGS) == (TEXT, dict(input_tokens=None, output_tokens=None, total_tokens=None))


def test_multiline_sse_fields_and_comments(transport):
    transport.body = (b'event: message\ndata: {"type":"response.output_text.delta",\n'
                      b': ignored\ndata: "delta":"{}"}\n\n' + complete())
    text, _ = plan.respond(*ARGS)
    assert text == "{}"


@pytest.mark.parametrize("status,body,pause", [
    (302, {}, False), (401, {"detail": TOKEN}, True), (403, {"error": {"message": TOKEN}}, True),
    (429, None, True), (503, {"detail": "retry later"}, False),
])
def test_status_preserved_without_leaking_provider_errors_or_retry(transport, caplog, status, body, pause):
    transport.status = status
    transport.body = encode(body).encode() if body else b"invalid response"
    with pytest.raises(plan.PlanError) as exc:
        plan.respond(*ARGS)
    assert exc.value.status == status and exc.value.pause == pause
    assert exc.value.request_id == "test-request"
    assert TOKEN not in str(exc.value) + caplog.text
    assert len(transport.calls) == transport.closed == 1


@pytest.mark.parametrize("code", [plan.LIMIT, plan.UNAVAILABLE, "subscription_sharing_user_not_eligible"])
def test_late_usage_error_pauses_even_after_complete_json(transport, code):
    transport.body = delta() + sse("response.failed", response={"error": {"code": code, "message": TOKEN}})
    with pytest.raises(plan.PlanError) as exc:
        plan.respond(*ARGS)
    assert exc.value.status == 200 and exc.value.code == code and exc.value.pause
    assert TOKEN not in str(exc.value) and len(transport.calls) == 1


def test_structured_admission_error_metadata_stays_out_of_public_message(transport):
    transport.status = 400
    code = "subscription_sharing_unsupported_capability"
    transport.body = encode({"error": {"code": code, "param": "model", "message": TOKEN}}).encode()
    with pytest.raises(plan.PlanError) as exc:
        plan.respond(*ARGS)
    assert (exc.value.shape, exc.value.code, exc.value.param) == ("error", code, "model")
    assert all(value not in str(exc.value) for value in (TOKEN, code, "test-request"))


@pytest.mark.parametrize("body", [
    delta(), delta() + b"data: [DONE]\n\n", delta() + complete()[:-2], complete(), delta(" ") + complete(),
    delta() + sse("response.incomplete"), delta() + sse("response.cancelled") + complete(),
    delta() + sse("error", code="stream_error") + complete(), delta() + complete(status="failed"),
    delta() + complete(output=[message("other")]), delta() + complete(output=[{"type": "function_call"}]),
    delta() + sse("response.refusal.done") + complete(), delta(TOKEN) + complete(), delta("x" * 6001) + complete(),
])
def test_no_partial_text_or_tool_output(transport, body):
    transport.body = body
    with pytest.raises(plan.PlanError):
        plan.respond(*ARGS)
    assert transport.closed == 1


@pytest.mark.parametrize("text", ['{"x":1,"x":2}', "[]", '{"x":NaN}', '{"x":1e500}',
                                  '{"x":"\\u0073ynthetic-access-token"}', TEXT + "more"])
def test_only_single_unambiguous_json_object(transport, text):
    with pytest.raises(plan.PlanError):
        plan.parse_json(text, TOKEN)


def test_local_checks_no_send_and_cancel_during_stream(transport):
    checks = 0

    def cancel():
        nonlocal checks
        checks += 1
        raise Failure("已取消")

    for args in [("", *ARGS[1:]), (TOKEN + "\r\n", *ARGS[1:]), (*ARGS[:3], TOKEN), (*ARGS[:3], "あ" * 4100)]:
        with pytest.raises(plan.PlanError):
            plan.respond(*args)
    with pytest.raises(Failure, match="已取消"):
        plan.respond(*ARGS, check=cancel)
    assert not transport.calls and checks == 1

    def cancel_stream():
        nonlocal checks
        checks += 1
        if checks == 5:
            cancel()

    transport.size = len(delta())
    transport.body = delta() + complete()
    with pytest.raises(Failure, match="已取消"):
        plan.respond(*ARGS, check=cancel_stream)
    assert len(transport.calls) == 1
