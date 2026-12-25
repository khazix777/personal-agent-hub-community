"""Stateless ChatGPT plan transport. No redirects, proxy, tools, billing fallback or retries."""
from contextlib import closing
from http.client import HTTPSConnection, HTTPException
import json
import re
from time import monotonic

from .runtime import Failure, encode, token_count, unique_fields

SLUG = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
MAX_TEXT = 6000
LIMIT = "subscription_sharing_usage_limit_exceeded"
UNAVAILABLE = "subscription_sharing_usage_unavailable"
DENIED = {
    "subscription_sharing_user_not_eligible", "subscription_sharing_invalid_user",
    "subscription_sharing_route_not_supported", "chatpass_v2_scope_not_authorized",
    "chatpass_v2_invalid_authorization_context", "invalid_token", "insufficient_scope",
}


class PlanError(Failure):
    """Only the fixed message is safe to show or persist. Keep diagnostics out of logs."""

    def __init__(self, message, *, status=None, code=None, param=None, shape=None, request_id=None):
        self.status, self.code, self.param = status, code, param
        self.shape, self.request_id = shape, request_id
        self.pause = status in (401, 402, 403, 429) or code in DENIED | {LIMIT, UNAVAILABLE}
        super().__init__(message)


def _object(raw):
    value = json.loads(raw, object_pairs_hook=unique_fields)
    if not isinstance(value, dict):
        raise ValueError
    # Reject non-finite numbers and invalid Unicode, including escaped lone surrogates.
    encode(value).encode()
    return value


def _failure(data, response, token):
    def label(value):
        if isinstance(value, str) and token not in value and re.fullmatch(r"[a-zA-Z0-9._\[\]-]{1,128}", value):
            return value

    shape = "error" if isinstance(data.get("error"), dict) else "detail" if "detail" in data else "other"
    error = data["error"] if shape == "error" else data
    code, status = label(error.get("code")), response.status
    if code == LIMIT or status == 429:
        message = "ChatGPT 用量受限，请前往 ChatGPT 设置管理用量"
    elif code == UNAVAILABLE:
        message = "暂时无法核对 ChatGPT 用量，请稍后再试"
    elif status in (401, 402, 403) or code in DENIED:
        message = "ChatGPT 拒绝请求，请核对所选账号、工作区和套餐授权"
    elif code == "subscription_sharing_unsupported_capability":
        message = "当前模型或请求能力不受支持，请刷新 ChatGPT 模型列表"
    else:
        message = "ChatGPT 请求失败，请检查连接和模型权限"
    if status != 200:
        message += f"（HTTP {status}）"
    return PlanError(message, status=status, code=code, param=label(error.get("param")),
                     shape=shape, request_id=label(response.headers.get("x-request-id")))


def _chunks(response, check, deadline, limit):
    while chunk := response.read1(16384):
        check()
        limit -= len(chunk)
        if monotonic() >= deadline or limit < 0:
            raise PlanError("ChatGPT 响应超出时间或大小限制")
        yield chunk


def _request(token, check, body=None):
    if not isinstance(token, str) or not re.fullmatch(r"[!-~]+", token):
        raise PlanError("请先连接 ChatGPT 并授权使用套餐")
    streaming = body is not None
    path = "/v1/responses" if streaming else "/v1/models"
    media = "text/event-stream" if streaming else "application/json"
    headers = {"Accept": media, "Authorization": "Bearer " + token}
    if streaming:
        if token.encode() in body:
            raise PlanError("ChatGPT 输入包含凭据，已取消请求")
        headers["Content-Type"] = "application/json"
    deadline = monotonic() + (90 if streaming else 15)
    try:
        with closing(HTTPSConnection("api.openai.com", timeout=30 if streaming else 15)) as conn:
            check()
            conn.request("POST" if streaming else "GET", path, body, headers)
            response = conn.getresponse()
            check()
            if response.status != 200:
                # A non-JSON or truncated error body must not hide a 401/403/429.
                data = {}
                try:
                    data = _object(b"".join(_chunks(response, check, deadline, 16384)))
                except (OSError, HTTPException, RecursionError, ValueError, PlanError):
                    pass
                raise _failure(data, response, token)
            if response.headers.get_content_type() != media:
                raise ValueError
            chunks = _chunks(response, check, deadline, 4 * 1024 * 1024)
            if streaming:
                result = _stream(chunks, response, token)
            else:
                result = _catalog(_object(b"".join(chunks)), response, token)
            check()
            return result
    except (OSError, HTTPException, RecursionError, ValueError, KeyError, TypeError, AttributeError):
        raise PlanError("ChatGPT 网络不可用或返回格式无效") from None


def catalog(token, check=lambda: None):
    return _request(token, check)


def _catalog(data, response, token):
    if "error" in data:
        raise _failure(data, response, token)
    if not isinstance(data["models"], list):
        raise ValueError
    visible = {}
    for item in data["models"]:
        if item.get("visibility") != "list":
            continue
        slug, name = item["slug"], item["display_name"]
        if (not SLUG.fullmatch(slug) or slug in visible or not isinstance(name, str)
                or not name.strip() or len(name) > 160 or not name.isprintable()
                or token in name or token in slug):
            raise ValueError
        visible[slug] = name
    return [{"slug": slug, "display_name": name} for slug, name in visible.items()]


def respond(token, model, instructions, prompt, check=lambda: None):
    if not isinstance(model, str) or not SLUG.fullmatch(model) or not all(
            isinstance(s, str) and s.strip() for s in (instructions, prompt)):
        raise PlanError("ChatGPT 模型或输入无效")
    body = encode({"model": model, "instructions": instructions,
                   "input": [{"role": "user", "content": prompt}],
                   "store": False, "stream": True}).encode()
    if len(body) > 12288:
        raise PlanError("公开资料与结构超出请求限制")
    return _request(token, check, body)


def _events(chunks):
    """Frame complete SSE records before decoding UTF-8, including split CRLF / multibyte text."""
    tail = b""
    fields = []
    event = b""
    for chunk in chunks:
        *lines, tail = (tail + chunk).split(b"\n")
        if len(tail) > 128 * 1024:
            raise ValueError
        for line in lines:
            line = line.removesuffix(b"\r")
            if line:
                key, _, value = line.partition(b":")
                if key == b"data":
                    fields.append(value.removeprefix(b" "))
                elif key == b"event":
                    event = value.strip()
            elif fields:
                data = _object(b"\n".join(fields).decode())
                if event not in (b"", b"message") and event.decode() != data["type"]:
                    raise ValueError
                yield data
                fields, event = [], b""
            else:
                event = b""
    raise PlanError("ChatGPT 响应中断，未收到完成事件")


def _message(output):
    messages = [item for item in output if item["type"] != "reasoning"]
    message, = messages
    if (message["type"] != "message" or message.get("role", "assistant") != "assistant"
            or message.get("status", "completed") != "completed"):
        raise ValueError
    part, = message["content"]
    if part["type"] != "output_text" or not isinstance(part["text"], str):
        raise ValueError
    return part["text"]


def _stream(chunks, response, token):
    text = ""
    for event in _events(chunks):
        kind = event["type"]
        if kind in ("response.failed", "response.incomplete", "response.cancelled", "response.canceled", "error"):
            raise _failure(event.get("response") or event, response, token)
        if kind.startswith("response.refusal.") or ("call" in kind and kind.startswith("response.")):
            raise PlanError("ChatGPT 拒答或返回了不支持的工具请求")
        if kind in ("response.output_item.added", "response.output_item.done"):
            if event["item"]["type"] not in ("message", "reasoning"):
                raise ValueError
        if kind == "response.output_text.delta":
            text += event["delta"]
            if len(text) > MAX_TEXT:
                raise ValueError
        if kind == "response.completed":
            result = event["response"]
            if result.get("error") or result.get("status", "completed") != "completed":
                raise _failure(result, response, token)
            if "output" in result:
                final = _message(result["output"])
                if text and text != final:
                    raise ValueError
                text = final
            if not text.strip() or len(text) > MAX_TEXT or token in text:
                raise ValueError
            usage = result.get("usage") or {}
            return text, {k: token_count(usage.get(k)) for k in ("input_tokens", "output_tokens", "total_tokens")}


def parse_json(text, token):
    try:
        if len(text) <= MAX_TEXT and token not in text:
            data = _object(text)
            if token not in encode(data):
                return data
    except (ValueError, RecursionError, TypeError):
        pass
    raise PlanError("ChatGPT 未返回完整且可核对的 JSON")
