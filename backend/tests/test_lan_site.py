"""Policy tests only. All peer addresses are synthetic ASGI values."""
import json
from pathlib import Path
import socket
import ssl
from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest

from backend.app import lan_config as config
from backend.app.lan_api import create_api
from backend.app.lan_site import Site, assets, PAGES, ROOM_PAGES, allowed_query, boundary
from lan.verify import certificates

SITE = config.network("192.168.1.20", "192.168.1.0/24", "games.example", 8443)
TAG = {"Origin": SITE.origin, "Sec-Fetch-Site": "same-origin"}


@pytest.mark.parametrize("changes", [
    {"bind": "0.0.0.0"}, {"bind": "127.0.0.1"}, {"bind": "192.168.1.0"},
    {"bind": "192.168.1.255"}, {"bind": "::1"}, {"bind": "192.168.2.20"},
    {"bind": "192.0.2.20", "subnet": "192.0.2.0/24"}, {"subnet": "0.0.0.0/0"},
    {"subnet": "192.168.1.1/24"}, {"port": 0}, {"port": True}, {"port": 65536},
    {"name": "localhost"}, {"name": "127.0.0.1"}, {"name": "test.localhost"},
    {"name": "games.example:8443"}, {"name": "u@other.example"}, {"name": "a.example\n"},
])
def test_explicit_private_endpoint(changes):
    with pytest.raises(config.SetupError):
        config.network(**({"bind": str(SITE.bind), "subnet": str(SITE.subnet),
                           "name": SITE.name, "port": SITE.port} | changes))


def test_real_adapter_must_be_unique_up_and_contain_the_subnet(monkeypatch):
    state = SimpleNamespace(isup=True)
    item = SimpleNamespace(address=str(SITE.bind), family=socket.AF_INET, netmask="255.255.255.0")
    addresses = [item]
    monkeypatch.setattr(config.psutil, "net_if_addrs", lambda: {"test": addresses})
    monkeypatch.setattr(config.psutil, "net_if_stats", lambda: {"test": state})
    config.check_adapter(SITE)
    item.netmask = "255.255.255.128"
    with pytest.raises(config.SetupError):
        config.check_adapter(SITE)
    item.netmask = "255.255.255.0"
    state.isup = False
    with pytest.raises(config.SetupError):
        config.check_adapter(SITE)
    state.isup = True
    addresses.append(item)
    with pytest.raises(config.SetupError):
        config.check_adapter(SITE)
    addresses.clear()
    with pytest.raises(config.SetupError):
        config.check_adapter(SITE)


def test_no_override_or_repo_key(tmp_path, monkeypatch):
    repo = tmp_path / "site"
    (repo / "lan").mkdir(parents=True)
    cert, key = tmp_path / "cert", tmp_path / "key"
    cert.touch()
    key.touch()
    monkeypatch.setattr(config, "check_adapter", lambda _: None)
    data = dict(bind=str(SITE.bind), subnet=str(SITE.subnet), cert=str(cert), key=str(key))
    file = repo / "lan/local.json"
    file.write_text(json.dumps(data))
    endpoint, *paths = config.configuration(repo)
    assert paths == [cert, key]
    assert endpoint.origin == "https://192.168.1.20:8443"
    for extra in (dict(key=str(cert)), dict(key=str(file)), dict(password=""), dict(data="data"), dict(host="*"), dict(key="../key")):
        file.write_text(json.dumps(data | extra))
        with pytest.raises(config.SetupError):
            config.configuration(repo)
    file.write_text(json.dumps(data)[:-1] + ', "port": 8443, "port": 8444}')
    with pytest.raises(config.SetupError):
        config.configuration(repo)


def test_only_trusted_matching_certificate(tmp_path, monkeypatch):
    certificates(tmp_path)
    cert, key = tmp_path / "cert.pem", tmp_path / "test.key"
    def context(purpose):
        return ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    monkeypatch.setattr(config.ssl, "create_default_context", context)
    with pytest.raises(config.SetupError):
        config.tls_context(SimpleNamespace(name="127.0.0.1"), cert, key)
    trusted = context(None)
    trusted.load_verify_locations(tmp_path / "ca.pem")
    monkeypatch.setattr(config.ssl, "create_default_context", lambda _: trusted)
    with pytest.raises(config.SetupError):
        config.tls_context(SITE, cert, key)
    with pytest.raises(config.SetupError):
        config.tls_context(SITE, cert, cert)
    assert config.tls_context(SimpleNamespace(name="127.0.0.1"), cert, key).minimum_version >= ssl.TLSVersion.TLSv1_2


def test_exclusive_directory_is_not_an_alias(tmp_path):
    data = tmp_path / "data"
    data.mkdir()
    with config.storage(tmp_path) as database:
        assert database.parent.name == "data-lan"
        with pytest.raises(config.SetupError), config.storage(tmp_path):
            pass
    with config.storage(tmp_path):
        pass
    original = data / "other.sqlite3"
    original.write_bytes(b"existing")
    (database.parent / "alias").hardlink_to(original)
    with pytest.raises(config.SetupError), config.storage(tmp_path):
        pass
    assert original.read_bytes() == b"existing"


def test_static_snapshot_independent_of_disk(tmp_path):
    (tmp_path / "assets").mkdir()
    script = tmp_path / "assets/App-12345678.js"
    script.write_bytes(b"safe")
    (tmp_path / "index.html").write_bytes(b"approved")
    files = assets(tmp_path)
    script.write_bytes(b"changed")
    assert files["/assets/App-12345678.js"][0] == b"safe"
    for p in (tmp_path / "assets/app.js.map", tmp_path / ".env"):
        p.touch()
        with pytest.raises(ValueError):
            assets(tmp_path)
        p.unlink()


def test_wind_images_have_exact_names_sizes_and_digests(tmp_path):
    folder = tmp_path / "assets"
    folder.mkdir()
    (tmp_path / "index.html").write_bytes(b"ok")
    (folder / "App-12345678.js").write_bytes(b"ok")
    src = Path(__file__).resolve().parents[2] / "frontend"
    data = (src / "src/modules/prism/wind/f0.webp").read_bytes()
    sha = json.loads((src / "windImages.json").read_text())["f0.webp"]["sha256"]
    name = f"f0-{sha[:8]}.webp"
    original = folder / name
    original.write_bytes(data)
    assert assets(tmp_path)["/assets/" + name] == (data, "image/webp")
    original.unlink()
    for filename, body in [
        ("figure0-12345678.webp", data), ("f6-12345678.webp", data), ("f0-deadbeef.webp", data),
        (name, data[:-1]), (name, data[:-1] + bytes([data[-1] ^ 1])),
    ]:
        (folder / filename).write_bytes(body)
        with pytest.raises(ValueError):
            assets(tmp_path)
        (folder / filename).unlink()


def test_direct_https_only(tmp_path):
    site = Site(SITE, {"/index.html": (b"ok", "text/html")}, create_api(tmp_path / "hub.sqlite3"))
    for addr in ("192.168.2.10", "127.0.0.1", "192.168.1.255", "192.168.1.0", "::1"):
        with TestClient(site, base_url=SITE.origin, client=(addr, 1234)) as client:
            assert client.get("/").status_code == 403
    with TestClient(site, base_url=SITE.origin, client=("192.168.1.22", 1234)) as client:
        for path in PAGES | ROOM_PAGES:
            reply = client.get(path)
            assert reply.content == b"ok"
            assert "frame-ancestors 'none'" in reply.headers["content-security-policy"]
            assert reply.headers["cache-control"] == "no-store"
            assert "access-control-allow-origin" not in reply.headers
        assert client.get("http://" + SITE.authority + "/").status_code == 403
        for path in ("/api/ai/state", "/api/updates/session", "/api/admin", "/openapi.json",
                     "/api/arcade/other", "/login", "/@vite/client", "/settings/ai", "/.git/config",
                     "/assets/%2e%2e/lan/local.json", "/data/hub.sqlite3", "/lan/local.json"):
            assert client.get(path, headers=TAG).status_code == 404
        assert client.get("/api/apps", headers=TAG).status_code == 401
        assert client.get("/api/apps").status_code == 403
        assert client.options("/api/apps", headers=TAG).status_code == 404
        for headers in ({}, {"Sec-Fetch-Site": "same-origin"}, {"Origin": "null"},
                        {"Origin": "https://other.example"}, TAG | {"Sec-Fetch-Site": "cross-site"}):
            assert client.post("/api/auth/register", headers=headers, json={}).status_code == 403
        assert client.post("/api/auth/register", headers=TAG, content=b"{}").status_code == 415
        assert client.post("/api/auth/register", headers=TAG, json={"value": "a" * 4096}).status_code == 413
        assert client.get("/api/arcade/dew?other=1", headers=TAG).status_code == 404


def test_strict_request_metadata():
    path = "/api/auth/login"
    headers = [(b"host", SITE.authority.encode()), (b"origin", SITE.origin.encode()),
               (b"content-type", b"application/json"), (b"content-length", b"2")]
    scope = dict(scheme="https", client=("192.168.1.21", 1111), method="POST",
                 path=path, raw_path=path.encode(), query_string=b"", headers=headers)
    assert boundary(scope, SITE) == 0
    for key in ("host", "origin", "content-type", "content-length", "forwarded", "x-real-ip",
                "x-forwarded-host", "x-forwarded-for", "x-original-url", "x-http-method-override",
                "transfer-encoding", "content-encoding", "upgrade"):
        assert boundary(scope | dict(headers=headers + [(key.encode(), b"ignored")]), SITE) >= 400
    assert boundary(scope | dict(raw_path=b"/api/%61uth/login"), SITE) == 404
    assert allowed_query("/api/poker/rooms/lake", b"watch=true")
    assert allowed_query("/api/poker/review", b"version=13")
    assert not allowed_query("/api/poker/review", b"version=13&version=14")
    assert allowed_query("/apps/poker/rooms/hill", b"watch=1")


def test_windows_key_is_on_local_fixed_drive_before_file_access():
    def unexpected(_):
        pytest.fail("unexpected drive lookup")
    for path in ("//share.example/vol/file", r"\/share.example/vol/file", r"/\share.example/vol/file",
                 "//?/C:/key", "C:relative.pem", "C:/key:stream", "C:/a/../b", "C:/aux"):
        assert not config.fixed_drive(path, unexpected)
    assert not config.fixed_drive("Z:/folder/cert.pem", lambda _: 4)
    assert config.fixed_drive("C:/folder/key.pem", lambda _: 3)
