"""Exercise the HTTP boundary and interactive bootstrap with disposable local stores."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import sqlite3

import pytest
from fastapi.testclient import TestClient

from backend.app.auth import init_admin
from backend.app.auth.permissions import ADMIN, User
from backend.app.auth.routes import COOKIE
from backend.app.auth.store import Accounts, AuthError, SESSION_SECONDS
from backend.app.db import transaction
from backend.app.main import create_app
from backend.tests.clients import HOST, local_client, new_password, register


@pytest.fixture
def service(tmp_path):
    database = tmp_path / "hub.sqlite3"
    return Accounts(database), local_client(create_app(database))


def credentials(name="Alex"):
    return {"username": name, "password": new_password()}


def test_anonymous_default_deny_and_no_http_bootstrap(service):
    accounts, client = service
    for method, path in [
        ("GET", "auth/session"), ("GET", "apps"), ("GET", "poker/table"),
        ("GET", "poker/rooms/pine"), ("GET", "updates/session"), ("POST", "auth/init-admin"),
        ("POST", "auth/logout"), ("POST", "poker/actions"), ("POST", "poker/rooms/lake/actions"),
        ("POST", "updates/apply"), ("GET", "../openapi.json"), ("GET", "../data/hub.sqlite3"),
    ]:
        response = client.request(method, "/api/" + path)
        assert response.status_code == 401 and response.headers["cache-control"] == "no-store"
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.post("/api/auth/login", json=credentials(ADMIN)).status_code == 401
    with accounts.connect() as db:
        assert not db.execute("SELECT * FROM users").fetchall()
    assert not accounts.legacy.exists() and not accounts.players.exists()


def test_catalog_and_unlisted_routes_fail_closed(service):
    accounts, client = service
    app = client.app

    @app.get("/api/poker/new")
    @app.get("/api/bridge/new")
    @app.get("/api/bridge/history/private")
    @app.get("/api/future")
    def unlisted():
        pytest.fail("unlisted route invoked")

    player = register(app, "普通用户")
    player.headers.update({"X-Hub-Role": "admin", "X-User-Id": ADMIN})
    profile = player.get("/api/auth/session?role=admin").json()
    catalog = ["poker", "bridge", "japanese", "spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound", "news", "atlas"]
    assert profile["role"] == "user" and profile["permissions"] == catalog
    apps = player.get("/api/apps?username=" + ADMIN).json()
    assert apps == profile["applications"] and [app["id"] for app in apps] == catalog
    for path in ("/api/poker/new",
                 "/api/bridge/new", "/api/bridge/history/private",
                 "/api/future", "/api/updates/session", "/api/admin", "/docs"):
        # The host-only cookie is scoped to /api, so other paths receive no credentials.
        assert player.get(path).status_code == (403 if path.startswith("/api/") else 401)
    admin = credentials(ADMIN)
    assert accounts.initialize_admin(admin["password"])
    profile = client.post("/api/auth/login", json=admin).json()
    assert profile["role"] == "admin"
    assert profile["permissions"] == ["poker", "updates", "bridge", "japanese", "spark", "aero", "dew", "frostline", "ebbwatch", "prism", "tidebound", "news", "atlas"]
    assert [a["id"] for a in client.get("/api/apps").json()] == catalog
    assert client.get("/api/bridge/new").status_code == 403
    client.headers["x-hub-session"] = profile["sessionTag"]
    for path in ("/api/future", "/api/poker/new", "/api/bridge/new", "/api/bridge/history/private"):
        assert client.get(path).status_code == 404
    assert not User("1", ADMIN, "admin").can("future")
    assert not User("2", "other", "admin").can("updates")
    assert client.get("/openapi.json", headers={"cookie": f"{COOKIE}={client.cookies[COOKIE]}"}).status_code == 404
    assert client.post("/api/auth/init-admin", json=admin).status_code == 404


@pytest.mark.parametrize("name", [ADMIN, " KhAzIx777 ", "ＫＨＡＺＩＸ７７７", "　Khazix777　",
                                  "khazix\u200b777", "khaz ix777", "../player", "a" * 33])
def test_reserved_names_and_invalid_paths(service, name):
    accounts, client = service
    result = client.post("/api/auth/register", json=credentials(name))
    assert result.status_code in (400, 409) and COOKIE not in client.cookies
    with accounts.connect() as db:
        assert db.execute("SELECT count(*) FROM users").fetchone() == (0,)


def test_credentials_not_echoed_and_strict_fields(service, caplog):
    accounts, client = service
    data = credentials()
    for endpoint in ("register", "login"):
        for extra in ({"role": "admin"}, {"is_admin": True}, {"permissions": ["updates"]}, {"user_id": 1},
                      {"username": []}, {"password": data["password"] * 8}):
            result = client.post("/api/auth/" + endpoint, json={**data, **extra})
            assert result.status_code == 422 and data["password"] not in result.text
        malformed = client.post("/api/auth/" + endpoint,
                                content=b'{"username":"abc","password":"\\ud800"}',
                                headers={"content-type": "application/json"})
        assert malformed.status_code == 422
        invalid = client.post("/api/auth/" + endpoint, content='{"password":"' + data["password"],
                              headers={"content-type": "application/json"})
        assert invalid.status_code == 422 and data["password"] not in invalid.text
    assert data["password"] not in caplog.text
    assert client.post("/api/auth/register", json={**data, "password": new_password()[:11]}).status_code == 400
    assert client.post("/api/auth/register", json={"username": "x" * 5000}).status_code == 413
    assert client.post("/api/auth/register", data=data).status_code == 415
    assert COOKIE not in client.cookies and not accounts.legacy.exists()


def test_password_salts_cookie_rotation_revocation_and_expiry(service):
    accounts, client = service
    data = credentials("  Ａlex ")
    response = client.post("/api/auth/register", json=data)
    cookie = response.headers["set-cookie"].lower()
    for attribute in ("httponly", "samesite=strict", "path=/api", f"max-age={SESSION_SECONDS}"):
        assert attribute in cookie
    token = client.cookies[COOKIE]
    assert len(token) == 43 and token not in response.text and "domain=" not in cookie
    assert response.json()["username"] == "Alex" and response.headers["cache-control"] == "no-store"
    assert client.get("/api/auth/session").json() == response.json()
    assert client.post("/api/auth/register", json=credentials("alex")).status_code == 409
    other = local_client(client.app)
    assert other.post("/api/auth/register", json={**data, "username": "Bob"}).is_success
    with accounts.connect() as db:
        rows = db.execute("SELECT salt, iterations, digest FROM users").fetchall()
        assert len(rows) == 2 and rows[0][0] != rows[1][0] and rows[0][2] != rows[1][2]
        for salt, iterations, digest in rows:
            assert len(salt) >= 16 and iterations >= 600_000 and len(digest) == 32
            assert digest == hashlib.pbkdf2_hmac("sha256", data["password"].encode(), salt, iterations)
        assert db.execute("SELECT 1 FROM sessions WHERE digest=?", (hashlib.sha256(token.encode()).digest(),)).fetchone()
    raw = accounts.path.read_bytes()
    assert data["password"].encode() not in raw and token.encode() not in raw

    for forged in (token[:-1] + ("A" if token[-1] != "A" else "B"), "admin", response.json()["sessionTag"]):
        assert local_client(client.app, headers={"cookie": f"{COOKIE}={forged}"}).get("/api/apps").status_code == 401
    assert client.post("/api/auth/login", json=credentials("alex")).status_code == 401
    login = client.post("/api/auth/login", json={**data, "username": "ALEX"})
    assert login.status_code == 200 and client.cookies[COOKIE] != token and not accounts.lookup(token)
    assert client.post("/api/auth/logout", headers={"x-hub-session": response.json()["sessionTag"]}).status_code == 401
    current = client.cookies[COOKIE]
    assert client.post("/api/auth/logout").status_code == 204
    assert COOKIE not in client.cookies and not accounts.lookup(current)
    assert local_client(client.app, headers={"cookie": f"{COOKIE}={current}"}).get("/api/apps").status_code == 401
    with accounts.connect() as db:
        db.execute("UPDATE sessions SET expires=0")
    assert other.get("/api/auth/session").status_code == 401
    assert other.get("/api/poker/rooms").status_code == 401


def test_origin_host_and_stale_tab_cannot_write(service):
    accounts, client = service
    data = credentials()
    client.headers.pop("origin")
    assert client.post("/api/auth/register", json=data).status_code == 403
    client.headers["origin"] = HOST
    for forged in ({"origin": "null"}, {"origin": HOST + ".example"}, {"host": "evil.example"},
                   {"origin": "http://127.0.0.1:8765"}, {"sec-fetch-site": "same-site"}):
        assert client.post("/api/auth/login", json=data, headers=forged).status_code == 403
    remote = TestClient(client.app, client=("192.0.2.1", 1234), base_url=HOST, headers={"origin": HOST})
    assert remote.post("/api/auth/register", json=data).status_code == 403
    assert client.post("/api/auth/register", json=data).is_success
    for forged in ({"origin": "https://example.org"}, {"x-hub-session": "old-tab"}):
        for path in ("poker/actions", "auth/logout", "poker/rooms/pine/actions"):
            assert client.post("/api/" + path, headers=forged).status_code in (401, 403)
    assert not accounts.players.exists() and client.get("/api/auth/session").is_success


def test_throttle_survives_restart_and_aliases(service):
    accounts, client = service
    for _ in range(8):
        assert client.post("/api/auth/login", json=credentials(ADMIN)).status_code == 401
    restarted = local_client(create_app(accounts.legacy))
    assert restarted.post("/api/auth/login", json=credentials(" ＫHAZIX777 ")).status_code == 429
    with accounts.connect() as db:
        db.execute("UPDATE attempts SET at=at-61")
    assert restarted.post("/api/auth/login", json=credentials(ADMIN)).status_code == 401


def test_registration_race(service):
    accounts, client = service
    def attempt(name):
        return local_client(client.app).post("/api/auth/register", json=credentials(name)).status_code
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(attempt, ("Straße", " STRASSE "))) == [200, 409]
    with accounts.connect() as db:
        assert db.execute("SELECT role FROM users").fetchall() == [("user",)]


def test_admin_bootstrap_once_with_snapshot_and_no_reset(service):
    accounts, client = service
    with transaction(accounts.legacy) as db:
        db.execute("CREATE TABLE history (chips INTEGER)")
        db.execute("INSERT INTO history VALUES (1234)")
    first, second = credentials(ADMIN), credentials(ADMIN)
    for weak in (new_password()[:12], "a" * 64, ADMIN + new_password()):
        with pytest.raises(AuthError):
            accounts.initialize_admin(weak)
    assert accounts.initialize_admin(first["password"])
    before = accounts.legacy.read_bytes()
    assert not accounts.initialize_admin(second["password"])
    assert accounts.legacy.read_bytes() == before
    backup, = accounts.legacy.parent.glob("*.before-accounts-*")
    with transaction(backup) as db:
        assert db.execute("SELECT chips FROM history").fetchone() == (1234,)
    assert client.post("/api/auth/login", json=second).status_code == 401
    assert client.post("/api/auth/login", json=first).json()["role"] == "admin"


def test_invalid_legacy_fails_closed_and_bad_paths_are_not_used(service):
    accounts, client = service
    accounts.legacy.write_bytes(b"broken database" * 100)
    with pytest.raises(sqlite3.DatabaseError):
        accounts.initialize_admin(new_password())
    with accounts.connect() as db:
        assert db.execute("SELECT * FROM users").fetchall() == []
    with pytest.raises(OSError):
        accounts.game_path(User("../invalid", "any", "user"))
    player = register(client.app, "player")
    path = accounts.game_path(accounts.lookup(player.cookies[COOKIE]))
    path.parent.mkdir()
    path.hardlink_to(accounts.legacy)
    assert player.get("/api/poker/rooms").status_code == 503
    assert player.get("/api/bridge/state").status_code == 503
    assert player.get("/api/bridge/history/1").status_code == 503


def test_interactive_only_and_password_confirmation(service, monkeypatch, capsys):
    accounts, _ = service
    password = new_password()
    monkeypatch.setattr(init_admin, "DEFAULT_DATABASE", accounts.legacy)
    monkeypatch.setattr(init_admin.sys, "argv", ["init_admin"])
    monkeypatch.setattr(init_admin.sys.stdin, "isatty", lambda: False)
    with pytest.raises(SystemExit):
        init_admin.main()
    monkeypatch.setattr(init_admin.sys.stdin, "isatty", lambda: True)
    answers = iter((password, new_password(), password, password))
    monkeypatch.setattr(init_admin.getpass, "getpass", lambda _: next(answers))
    with pytest.raises(SystemExit):
        init_admin.main()
    assert not accounts.path.exists()
    init_admin.main()
    assert password not in capsys.readouterr().out and accounts.path.is_file()


def test_failed_backup_cannot_publish_an_incomplete_snapshot(service, monkeypatch):
    accounts, _ = service
    with transaction(accounts.legacy) as db:
        db.execute("CREATE TABLE history (value INTEGER)")
    def interrupted(*args):
        raise OSError("simulated interrupted backup")
    monkeypatch.setattr(type(accounts.legacy), "rename", interrupted)
    with pytest.raises(OSError):
        accounts.initialize_admin(new_password())
    files = list(accounts.legacy.parent.glob("*.before-accounts-*"))
    assert len(files) == 1 and files[0].suffix == ".partial"
    with accounts.connect() as db:
        assert db.execute("SELECT count(*) FROM users").fetchone() == (0,)


def test_active_sessions_survive_one_of_two_logouts(service):
    accounts, client = service
    data = credentials()
    client.post("/api/auth/register", json=data)
    other = local_client(client.app)
    assert other.post("/api/auth/login", json=data).status_code == 200
    user = accounts.lookup(client.cookies[COOKIE])
    assert accounts.active_ids() == {user.id}
    assert other.post("/api/auth/logout").status_code == 204
    assert accounts.active_ids() == {user.id}
    assert client.post("/api/auth/logout").status_code == 204
    assert accounts.active_ids() == set()
