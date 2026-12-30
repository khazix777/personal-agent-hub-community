"""Inner LAN API with disposable stores. No socket, live login or external service."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from secrets import token_urlsafe
from threading import Barrier, Event
from time import monotonic, sleep
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from backend.app.auth.permissions import ADMIN
from backend.app.auth.store import Accounts, AuthError, SESSION_SECONDS, token_hash
from backend.app.lan_api import allowed_route, create_api
from backend.app.lan_auth import Attempts, COOKIE, LAN_ID, open_accounts

TAG = "X-Hub-Session"
REGISTER = "/api/auth/register"
LOGIN = "/api/auth/login"
LOGOUT = "/api/auth/logout"
SESSION = "/api/auth/session"
APPS = "/api/apps"


def new_client(app, peer="192.168.1.21"):
    return TestClient(app, base_url="https://192.168.1.20:8443", client=(peer, 12345))


def credentials(name):
    return {"username": name, "password": token_urlsafe(24) + "Aa1!"}


def sign_in(client, data, url=REGISTER):
    response = client.post(url, json=data)
    assert response.status_code == 200
    client.headers[TAG] = response.json()["sessionTag"]
    return response


@pytest.fixture
def site(tmp_path):
    return create_api(tmp_path / "hub.sqlite3")


def test_deny_before_dispatch(site):
    @site.get("/api/extra")
    def unexpected():
        pytest.fail("unlisted handler executed")

    client = new_client(site)
    for path in (SESSION, APPS, "/api/health", "/api/poker/rooms", "/api/bridge/history/1",
                 "/api/japanese/state", "/api/arcade/dew"):
        assert client.get(path).status_code == 401
    assert client.post(LOGOUT).status_code == 401
    sign_in(client, credentials("花间访客"))
    for path in ("/api/extra", "/api/auth/init-admin", "/api/updates/session", "/api/updates/apply",
                 "/api/ai/state", "/api/ai/test", "/api/ai/local", "/api/ai/start", "/api/admin",
                 "/api/poker/rooms/other", "/api/bridge/history/0", "/api/bridge/history/1/more",
                 "/api/arcade/spark.rift", "/api/arcade/new", "/docs", "/redoc", "/openapi.json"):
        for method in ("GET", "POST"):
            assert client.request(method, path).status_code == 404
    for method, path in [("GET", LOGOUT), ("GET", LOGIN), ("DELETE", SESSION), ("POST", APPS),
                         ("POST", "/api/arcade/spark"), ("GET", "/api/poker/actions")]:
        assert not allowed_route(method, path)
        assert client.request(method, path).status_code == 404


@pytest.mark.parametrize("kind", ["main", "local_accounts", "orphan_players", "admin"])
def test_refuse_existing_non_lan_stores(tmp_path, kind):
    path = tmp_path / "hub.sqlite3"
    accounts = Accounts(path)
    if kind == "main":
        path.write_bytes(b"unrelated content")
    elif kind == "orphan_players":
        accounts.players.mkdir()
    else:
        if kind == "admin":
            create_api(path)
        with accounts.connect() as db:
            db.execute("INSERT INTO users VALUES(?,?,?,'admin',?,1,?)",
                       (uuid4().hex, ADMIN, ADMIN, bytes(16), bytes(32)))
    before = {p: p.read_bytes() for p in tmp_path.iterdir() if p.is_file()}
    with pytest.raises(ValueError):
        create_api(path)
    assert {p: p.read_bytes() for p in tmp_path.iterdir() if p.is_file()} == before


def test_account_file_loss_and_replacement_fail_closed(site, tmp_path):
    path = tmp_path / "hub.sqlite3"
    accounts = open_accounts(path)
    with pytest.raises(PermissionError):
        accounts.initialize_admin(token_urlsafe(24) + "Aa1!")
    client = new_client(site)
    sign_in(client, credentials("测试访客"))
    accounts.path.rename(tmp_path / "backup.sqlite3")
    assert client.get(SESSION).status_code == 503
    assert not accounts.path.exists()
    with Accounts(path).connect() as db:
        assert db.execute("PRAGMA application_id").fetchone() == (0,)
    assert client.post(REGISTER, json=credentials("新访客")).status_code == 503
    with Accounts(path).connect() as db:
        assert db.execute("SELECT count(*) FROM users").fetchone() == (0,)


def test_registration_ordinary_only_and_no_credential_echo(site, caplog):
    client = new_client(site)
    password = token_urlsafe(24) + "Aa1!"
    for name in (ADMIN, " ＫＨＡＺＩＸ７７７ "):
        assert client.post(REGISTER, json=credentials(name)).status_code == 409
    for bad in (dict(role="admin"), dict(id=uuid4().hex), dict(permissions=["updates"])):
        r = client.post(REGISTER, json=dict(username="访客甲", password=password, **bad))
        assert r.status_code == 422 and password not in r.text
    assert client.post(REGISTER, json=dict(username="访客甲", password=password[:11])).status_code == 400
    assert COOKIE not in client.cookies
    r = sign_in(client, dict(username="访客甲", password=password))
    assert r.json()["role"] == "user" and password not in r.text
    expected = ["poker", "bridge", "japanese", "spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound"]
    assert r.json()["permissions"] == expected
    assert [a["id"] for a in client.get(APPS).json()] == expected
    assert r.json()["applications"] == client.get(APPS).json()
    assert "单人牌室" in r.json()["applications"][0]["description"]
    assert client.get(SESSION).json() == r.json()
    invalid = new_client(site)
    for name in ("访客甲", "访客乙", ADMIN):
        err = invalid.post(LOGIN, json=credentials(name))
        assert err.status_code == 401 and err.json()["detail"] == "用户名或密码错误"
    assert password not in caplog.text and COOKIE not in invalid.cookies


def test_cookie_rotation_stale_tabs_logout_and_expiry(site, tmp_path):
    player = new_client(site)
    data = credentials("漫游者")
    r = sign_in(player, data)
    cookie = r.headers["set-cookie"]
    assert cookie.startswith(COOKIE + "=") and "domain=" not in cookie.lower()
    assert {"httponly", "secure", "samesite=strict", "path=/", f"max-age={SESSION_SECONDS}"} <= {
        field.strip().lower() for field in cookie.split(";")}
    token, tag = player.cookies[COOKIE], player.headers[TAG]
    old = new_client(site)
    old.cookies.update(player.cookies)
    assert old.get(SESSION).json()["sessionTag"] == tag
    assert old.get(APPS).status_code == old.post(LOGOUT).status_code == 403
    assert player.get(SESSION, headers={"cookie": f"{COOKIE}={token}; {COOKIE}={token}"}).status_code == 400
    assert player.get(APPS, headers=[(TAG, tag), (TAG, tag)]).status_code == 401
    r = sign_in(player, data, LOGIN)
    assert token != player.cookies[COOKIE] and tag != player.headers[TAG]
    assert old.get(SESSION).status_code == 401
    assert player.post(LOGOUT, headers={TAG: tag}).status_code == 401
    old.cookies.update(player.cookies)
    r = player.post(LOGOUT)
    assert r.status_code == 204 and "Max-Age=0" in r.headers["set-cookie"]
    assert old.get(SESSION).status_code == 401 and COOKIE not in player.cookies
    sign_in(player, data, LOGIN)
    with Accounts(tmp_path / "hub.sqlite3").connect() as db:
        assert db.execute("PRAGMA application_id").fetchone() == (LAN_ID,)
        assert db.execute("SELECT digest FROM sessions").fetchone() == (token_hash(player.cookies[COOKIE]),)
        db.execute("UPDATE sessions SET expires=0")
    assert player.get(SESSION).status_code == player.get("/api/health").status_code == 401


def test_seven_games_isolated_across_accounts_devices_and_restart(site, tmp_path):
    path = tmp_path / "hub.sqlite3"
    first, second, other_device = [new_client(site) for _ in range(3)]
    owner = credentials("营地访客甲")
    sign_in(first, owner)
    sign_in(second, credentials("营地访客乙"))
    sign_in(other_device, owner, LOGIN)
    games = {
        "spark": dict(coins=55, cleared=8, skin=1, starter=2, forge=[1] * 5,
                      best=[20] * 8, auto=True, mode=0, strategy=1, sound=True, high=True),
        "aero": dict(credits=99, best=[300] * 7, frame=1, cannon=1, hull=1, gun=1, wing=1,
                     rocket=1, hard=False, sound=False, high=True),
        "dew": dict(amber=35, rank=0, cleared=1, stars=[3] + [0] * 25, deck=[1], sound=True),
    }
    fixtures = Path(__file__).resolve().parents[2] / "frontend/tests/arcade/campaign-saves.json"
    games.update({game: case["profile"] for game, case in json.loads(fixtures.read_text()).items()})
    records = fixtures.parent.parent / "frostline" / "score-cases.json"
    games["frostline"]["scores"] = json.loads(records.read_text())["valid"]
    for game, profile in games.items():
        url = "/api/arcade/" + game
        save = dict(revision=0, profile=profile)
        assert first.put(url, json=save).json() == {"revision": 1}
        assert other_device.put(url, json=save).status_code == 409
        assert other_device.get(url).json() == dict(revision=1, profile=profile)
        forged = {TAG: first.headers[TAG]}
        assert second.get(url, headers=forged).status_code == 401
        assert second.put(url, json=save, headers=forged).status_code == 401
        assert second.put(url, json={**save, "user": owner["username"]}).status_code == 422
        assert second.get(url).json() == {"revision": 0, "profile": None}
        changed = dict(profile, reduced=True) if game == "ebbwatch" else dict(profile, sound=not profile["sound"])
        assert second.put(url, json=dict(revision=0, profile=changed)).is_success
    assert not path.exists() and len(list(Accounts(path).players.glob("*.sqlite3"))) == 2
    restored = new_client(create_api(path))
    sign_in(restored, owner, LOGIN)
    for game, profile in games.items():
        response = restored.get("/api/arcade/" + game)
        assert response.headers["cache-control"] == "no-store"
        assert response.json() == dict(revision=1, profile=profile)


def test_cards_learning_and_room_clock(site, monkeypatch):
    monkeypatch.setattr("backend.app.modules.poker.rooms.PACE", 0.02)
    with new_client(site) as first:
        second = new_client(site)
        sign_in(first, credentials("练习访客甲"))
        sign_in(second, credentials("练习访客乙"))
        deal = dict(id=str(uuid4()), action="create", version=0)
        assert first.post("/api/poker/actions", json=deal).json()["hand"]
        assert second.get("/api/poker/table").json()["hand"] is None
        assert len(first.get("/api/poker/rooms").json()) == 3
        limit = monotonic() + 5
        while first.get("/api/poker/rooms/pine?watch=true").json()["version"] == 1:
            assert monotonic() < limit
            sleep(0.1)
        assert first.post("/api/bridge/next", json=dict(rev=0, value="club", seat=2)).status_code == 200
        assert first.post("/api/bridge/ai", json=dict(rev=1)).status_code == 200
        assert second.get("/api/bridge/state").json()["phase"] == "ready"
        item = first.get("/api/japanese/state").json()["items"][0]["id"]
        result = first.post("/api/japanese/favorite", json=dict(id=item, rev=0, favorite=True))
        assert result.json()["record"]["favorite"] is True
        assert second.get("/api/japanese/state").json()["progress"] == {}


def test_limits_applied_before_validation_and_independent_of_forwarding_headers(site):
    # Invalid payloads count too. Never run expensive hashes in a rate-limit probe.
    client = new_client(site)
    for i in range(10):
        r = client.post(LOGIN if i % 2 else REGISTER, headers={"X-Forwarded-For": f"192.168.1.{i + 1}"}, json={})
        assert r.status_code == 422
    assert client.post(LOGIN, json={}).status_code == client.post(REGISTER, json={}).status_code == 429
    assert new_client(site, "192.168.1.22").post(REGISTER, json={}).status_code == 422


def test_sustained_attempts_are_bounded_and_expire(monkeypatch):
    clock = [0]
    monkeypatch.setattr("backend.app.lan_auth.monotonic", lambda: clock[0])
    budget = Attempts()
    for i in range(40):
        assert budget.allow(f"192.168.1.{i + 1}")
    assert not budget.allow("192.168.1.50")
    clock[0] = 60
    assert budget.allow("192.168.1.50")


def test_hashing_concurrency_is_bounded(site, monkeypatch):
    barrier, finish = Barrier(3, timeout=10), Event()

    def blocked(*args, **kwargs):
        barrier.wait()
        finish.wait(timeout=10)
        raise AuthError("请稍后重试", 429)

    monkeypatch.setattr(Accounts, "authenticate", blocked)

    def attempt():
        return new_client(site).post(LOGIN, json=credentials("压力测试")).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(attempt) for _ in range(2)]
        try:
            barrier.wait()
            assert attempt() == 429
            assert new_client(site).get(SESSION).status_code == 401
        finally:
            finish.set()
        assert [r.result() for r in requests] == [429, 429]


def test_lan_password_policy(site):
    player = new_client(site)
    for secret in ("aA1!" * 5, "abcdefghABCDEFGH1234", "abcdeABCDE!" * 2, "1234567890!@#$%^",
                   "访客甲" + token_urlsafe(24) + "Aa1!", "Ab3De5Gh7Jk9Mn!"):
        reply = player.post(REGISTER, json=dict(username="访客甲", password=secret))
        assert reply.status_code == 400 and secret not in reply.text
        assert COOKIE not in player.cookies
