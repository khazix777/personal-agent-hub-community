"""Session-bound loopback callbacks and per-user model access over the real local API."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import json
from time import monotonic
from urllib.parse import parse_qsl, urlencode, urlsplit

import pytest

from backend.app.main import create_app
from backend.tests.ai_server import offline
from backend.tests.clients import local_client, new_password, register

ROOT = "/api/ai/"
MODEL = "demo-model"


def post(client, endpoint, **body):
    return client.post(ROOT + endpoint, json=body)


def state(client):
    response = client.get(ROOT + "state")
    assert response.is_success and response.headers["cache-control"] == "no-store"
    return response.json()


def start(client, profile=None):
    result = post(client, "start", consent=True, profile=profile)
    assert result.is_success
    data = result.json()
    params = dict(parse_qsl(urlsplit(data["url"]).query))
    assert params["redirect_uri"].startswith("http://127.0.0.1:")
    assert not {"id_token_hint", "login_hint", "access_token", "refresh_token"}.intersection(params)
    return data["attempt"], params


def callback(params, *, host=None, origin=None, extra="", **fields):
    uri = urlsplit(params["redirect_uri"])
    headers = {"Host": host or uri.netloc}
    if origin:
        headers["Origin"] = origin
    conn = HTTPConnection("127.0.0.1", uri.port, timeout=4)
    try:
        query = urlencode(dict(state=params["state"]) | fields)
        conn.request("GET", uri.path + "?" + query + extra, headers=headers)
        response = conn.getresponse()
        assert response.headers["cache-control"] == "no-store"
        page = response.read().decode()
        assert params["state"] not in page and "demo-code" not in page
        return response.status
    finally:
        conn.close()


def sign_in(client, client_id="oaiapp_demo", *, profile=None, first=True):
    key, params = start(client, profile)
    assert params["client_id"] == (client_id if profile else "dynamic_agent_client")
    assert callback(params, code="demo-code", client_id=client_id) == 200
    response = post(client, "finish", attempt=key)
    assert response.is_success, response.text
    data = response.json()
    assert data["first_sign_in"] is first
    assert post(client, "finish", attempt=key).status_code == 409
    return data["profile"]


def enable(client, profile, limit=2):
    assert post(client, "models", profile=profile).is_success
    assert post(client, "usage", profile=profile, paused=False, daily_limit=limit).is_success


@pytest.fixture
def hub(tmp_path, monkeypatch):
    stub = offline(tmp_path / "isolated", monkeypatch)
    path = tmp_path / "hub.sqlite3"
    with register(create_app(path), "student") as client:
        yield client, stub


def test_loopback_exchange_requires_the_original_live_session(hub, caplog):
    client, stub = hub
    other = register(client.app, "student2")
    assert not state(client)["profiles"]
    assert post(client, "start", consent=False, profile=None).status_code == 422
    assert client.get(ROOT + "state?user=other").status_code == 422
    for headers, code in [({"origin": "https://evil.invalid"}, 403), ({"host": "evil.invalid"}, 403),
                          ({"x-hub-session": "bad"}, 401)]:
        assert client.post(ROOT + "start", headers=headers, json={}).status_code == code
    assert local_client(client.app).get(ROOT + "state").status_code == 401
    untagged = local_client(client.app, cookies=client.cookies)
    del untagged.headers["x-hub-session"]
    assert untagged.get(ROOT + "state").status_code == 403
    key, params = start(client)
    assert post(client, "finish", attempt=key).json() == {"pending": True}
    assert callback(params, code="demo-code", state="wrong") == 400
    assert callback(params, extra="&state=duplicate") == 400
    assert callback(params, host="localhost") == 400
    assert callback(params, origin="https://evil.invalid") == 400
    assert callback(params, error="access_denied", code="demo-code") == 200
    assert post(other, "finish", attempt=key).status_code == 409
    assert post(client, "finish", attempt=key).status_code == 409
    key, params = start(client)
    assert callback(params, code="demo-code", client_id="oaiapp_demo") == 200
    assert client.post("/api/auth/logout").status_code == 204
    assert post(client, "finish", attempt=key).status_code == 401
    assert post(other, "finish", attempt=key).status_code == 409
    assert not stub.issuer.calls and not stub.calls
    assert "demo-code" not in caplog.text and params["state"] not in caplog.text


def test_expiry_cancel_replay_and_parallel_finish(hub):
    client, stub = hub
    key, params = start(client)
    assert post(client, "cancel", attempt=key).is_success
    assert post(client, "finish", attempt=key).status_code == 409
    key, params = start(client)
    plan, = client.app.state.connections.clients.values()
    plan.pending.deadline = monotonic() - 1
    assert post(client, "finish", attempt=key).status_code == 409
    assert not stub.issuer.calls
    key, params = start(client)
    assert callback(params, code="demo-code", client_id="oaiapp_demo") == 200
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda _: post(client, "finish", attempt=key).status_code, range(2)))
    assert sorted(results) == [200, 409]
    assert len(stub.issuer.calls) == 2 and not stub.calls


def test_users_cannot_view_select_redeem_or_spend_each_others_grant(hub, tmp_path, caplog):
    client, stub = hub
    second = register(client.app, "second")
    before = client.get("/api/auth/session").json()
    pid = sign_in(client)
    assert state(client)["paused"] and not stub.calls
    assert post(client, "test", model=MODEL, profile=pid, consent=True).status_code == 409
    assert post(client, "usage", profile=pid, paused=False, daily_limit=1).status_code == 409
    enable(client, pid, 1)
    assert state(client)["catalog"] == [{"display_name": "Demo Model", "slug": MODEL}]
    assert len(stub.calls) == 1
    assert not state(second)["profiles"]
    for endpoint, body in [("select", {}), ("models", {}), ("logout", {}), ("start", {"consent": True}),
                           ("usage", {"paused": False, "daily_limit": 1}),
                           ("test", {"consent": True, "model": MODEL})]:
        assert post(second, endpoint, profile=pid, **body).status_code == 409
    assert len(stub.calls) == 1 and len(stub.issuer.calls) == 2
    assert post(client, "test", model="hidden", profile=pid, consent=True).status_code == 409
    assert post(client, "test", model=MODEL, profile=pid, consent=False).status_code == 422
    assert post(client, "test", model=MODEL, profile=pid, consent=True, prompt="no").status_code == 422
    assert post(client, "test", model=MODEL, profile=pid, consent=True).json()["total_tokens"] == 10
    assert post(client, "test", model=MODEL, profile=pid, consent=True).status_code == 409
    assert state(client)["today"] == 1 and state(second)["today"] == 0
    stub.issuer.claims["email"] = "other@example.invalid"
    own = sign_in(second, "oaiapp_other")
    enable(second, own, 1)
    assert post(second, "test", model=MODEL, profile=own, consent=True).is_success
    assert len(stub.calls) == 4 and own != pid and state(client)["active"] == pid
    assert "other@example.invalid" not in str(state(client)) and "demo@example.invalid" not in str(state(second))
    assert client.get("/api/auth/session").json() == before
    for key in ("access_token", "refresh_token"):
        value = stub.issuer.grant[key]
        assert value not in caplog.text + json.dumps(state(client))
        assert all(value.encode() not in path.read_bytes() for path in tmp_path.rglob("*.sqlite3"))
    assert all(b"@example.invalid" not in path.read_bytes() for path in tmp_path.rglob("*.sqlite3"))


def test_switch_is_explicit_and_never_transfers_permission(hub):
    client, stub = hub
    original = sign_in(client)
    enable(client, original)
    key, params = start(client)
    assert callback(params, error="access_denied") == 200
    assert post(client, "finish", attempt=key).status_code == 409
    assert state(client)["active"] == original and state(client)["available"]
    second = sign_in(client, "oaiapp_second", first=False)
    assert len(state(client)["profiles"]) == 2
    assert state(client)["active"] == second and state(client)["paused"] and not state(client)["catalog"]
    assert post(client, "test", profile=original, model=MODEL, consent=True).status_code == 409
    stub.slug = "another"
    enable(client, second)
    assert post(client, "select", profile=original).is_success
    assert state(client)["paused"] and not state(client)["catalog"]
    assert post(client, "logout", profile=original).json() == {"revoked": True}
    assert state(client)["active"] is None
    assert sign_in(client, profile=original, first=False) == original
    assert len(state(client)["profiles"]) == 2 and len(stub.calls) == 2


def test_parallel_sessions_same_owner_cannot_inherit_usage_or_pending_login(tmp_path, monkeypatch):
    stub = offline(tmp_path / "isolated", monkeypatch)
    app = create_app(tmp_path / "hub.sqlite3")
    password = new_password()
    body = dict(username="test-sessions", password=password)
    with local_client(app) as first:
        first.headers["x-hub-session"] = first.post("/api/auth/register", json=body).json()["sessionTag"]
        other = local_client(app)
        other.headers["x-hub-session"] = other.post("/api/auth/login", json=body).json()["sessionTag"]
        key, params = start(first)
        assert callback(params, code="demo-code", client_id="oaiapp_demo") == 200
        assert post(other, "finish", attempt=key).status_code == 409
        pid = post(first, "finish", attempt=key).json()["profile"]
        enable(first, pid)
        assert not state(other)["available"]
        assert post(other, "test", profile=pid, model=MODEL, consent=True).status_code == 409
        assert post(other, "usage", profile=pid, paused=False, daily_limit=1).status_code == 409
        assert first.post("/api/auth/logout").status_code == 204
        assert state(other)["paused"]
        assert post(other, "test", profile=pid, model=MODEL, consent=True).status_code == 409
        assert len(stub.calls) == 1


def ask(client, **patch):
    return post(client, "local/test", **(dict(model="qwen3.5:4b", prompt="one-off", consent=True) | patch))


def test_local_works_before_account_link_requires_consent_and_keeps_no_transcript(hub, tmp_path, caplog):
    client, stub = hub
    assert not stub.local_calls
    assert local_client(client.app).get(ROOT + "local").status_code == 401
    assert not stub.local_calls
    other = register(client.app, "other")
    assert not state(client)["profiles"]
    result = client.get(ROOT + "local").json()
    assert result["models"] == ["qwen3.5:4b"] and result["recommend"] == "qwen3.5:4b"
    assert not any(path.endswith("generate") for _, path, _ in stub.local_calls)
    for fields in (dict(consent=False), dict(profile="not-an-owner"), dict(url="https://invalid.invalid"),
                   dict(prompt="x" * 401), dict(key="invalid")):
        assert ask(client, **fields).status_code == 422
    for model in ("qwen3.5:4b-cloud", "qwen3.5:4b\n", "../qwen", "host.invalid/qwen3.5:4b", "qwen3.5:9b"):
        assert ask(client, model=model).status_code == 409
    assert ask(client).json() == {"answer": "本机模拟回复"}
    assert ask(other, prompt="second-only").is_success
    bodies = [body for _, path, body in stub.local_calls if path == "/api/generate"]
    assert [b.get("prompt") for b in bodies] == [None, "one-off", None, "second-only"]
    assert all(set(b) <= {"model", "prompt", "stream", "keep_alive", "options", "think"} for b in bodies)
    assert not stub.calls and not stub.issuer.calls
    assert all(state(who)["today"] == 0 for who in (client, other))
    assert all(b"one-off" not in p.read_bytes() for p in tmp_path.rglob("*.sqlite3"))
    assert "one-off" not in caplog.text
    enable(client, sign_in(client))
    assert ask(client).status_code == 409
    assert ask(other).is_success
    assert len(stub.calls) == 1


@pytest.mark.parametrize("issue", ["show", "tags", "ps", "redirect", "digest", "memory", "unloaded", "daemon"])
def test_fail_closed_before_sending_local_text(hub, issue, monkeypatch):
    from backend.app.modules.ai import local
    client, stub = hub
    if issue == "show":
        stub.replies["show"]["remote_model"] = "cloud"
    elif issue in ("tags", "ps"):
        stub.replies[issue]["models"][0]["remote_host"] = "https://invalid.invalid"
    elif issue == "redirect":
        stub.local_status = 302
    elif issue == "digest":
        stub.replies["ps"]["models"][0]["digest"] = "b" * 64
    elif issue == "memory":
        stub.replies["ps"]["models"].clear()
        monkeypatch.setattr(local, "resources", lambda: (2, 1))
        assert client.get(ROOT + "local").json()["status"] == "资源不足"
    elif issue == "unloaded":
        stub.replies["ps"]["models"].clear()
    else:
        monkeypatch.setattr(local, "offline_service", lambda: None)
        monkeypatch.setattr(local.shutil, "which", lambda _: None)
        assert client.get(ROOT + "local").json()["status"] == "未装运行器"
    assert ask(client).status_code == 409
    assert not stub.calls and not stub.issuer.calls and "one-off" not in str(stub.local_calls)


def test_no_unsolicited_download_no_incomplete_replies(hub):
    client, stub = hub
    stub.replies["generate"]["done_reason"] = "length"
    assert ask(client).status_code == 409
    stub.replies["tags"]["models"].clear()
    assert client.get(ROOT + "local").json()["status"] == "未下载模型"
    assert ask(client).status_code == 409
    assert not stub.calls and all(path != "/api/pull" for _, path, _ in stub.local_calls)


def test_require_verified_same_user_daemon_offline_before_start(monkeypatch, tmp_path):
    from pathlib import Path
    from types import SimpleNamespace
    from backend.app.modules.ai import local
    from backend.app.modules.ai.runtime import Failure
    listener = SimpleNamespace(status=local.psutil.CONN_LISTEN, pid=10,
                               laddr=SimpleNamespace(ip="127.0.0.1", port=11434))
    service = SimpleNamespace(pid=10, username=lambda: "owner", exe=lambda: "ollama.exe",
                              create_time=lambda: 2**32)
    monkeypatch.setattr(local.psutil, "net_connections", lambda kind: [listener])
    monkeypatch.setattr(local.psutil, "Process", lambda pid=None: service if pid else SimpleNamespace(username=lambda: "owner"))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    config = tmp_path / ".ollama" / "server.json"
    config.parent.mkdir()
    for data in ("{}", '{"disable_ollama_cloud": false}', '{"disable_ollama_cloud": "true"}'):
        config.write_text(data)
        with pytest.raises(Failure):
            local.offline_service()
    config.write_text('{"disable_ollama_cloud":true}')
    assert local.offline_service() == (10, 2**32)
    listener.laddr.ip = "0.0.0.0"
    with pytest.raises(Failure):
        local.offline_service()
    listener.laddr.ip = "127.0.0.1"
    for name, bad in [("exe", lambda: "proxy"), ("username", lambda: "other"), ("create_time", lambda: 1)]:
        with monkeypatch.context() as patch:
            patch.setattr(service, name, bad)
            with pytest.raises(Failure):
                local.offline_service()
