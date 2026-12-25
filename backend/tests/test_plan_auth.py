"""Offline OIDC and local vault tests. Synthetic signing keys and isolated storage only."""
from base64 import urlsafe_b64encode
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import os
from pathlib import Path
from time import time
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

from cryptography.hazmat.primitives.asymmetric import rsa
import jwt
import pytest

from backend.app.modules.ai import plan_auth as auth
from backend.app.modules.ai.runtime import Failure

CALLBACK = "http://127.0.0.1:42115/auth/callback"
CLIENT = "oaiapp_synthetic"
REVOKE = "/oauth/revoke"


def query(flow):
    url = urlsplit(flow.url)
    assert url.scheme == "https" and url.netloc == "auth.openai.com" and url.path == "/api/accounts/authorize"
    return {k: v for k, (v,) in parse_qs(url.query).items()}


@pytest.fixture(scope="module")
def key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


class Issuer:
    """Capture form data across registration, signed ID token exchange, rotation and revocation."""

    def __init__(self, key):
        self.key = key
        jwk = jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key(), as_dict=True)
        self.jwks = dict(keys=[dict(jwk, kid="synthetic", alg="RS256", use="sig")])
        self.discovery = dict(issuer=auth.ISSUER, revocation_endpoint=auth.ISSUER + REVOKE)
        self.calls, self.claims, self.exchange = [], {}, {}
        self.nonce = None
        self.error = None
        self.revoke = [(200, {})]
        self.grant = dict(token_type="Bearer", expires_in=3600, scope=auth.SCOPES,
                          access_token="mock-access", refresh_token="mock-renew")

    def __call__(self, path, form=None):
        self.calls.append((path, form))
        if path == auth.DISCOVERY:
            return 200, self.discovery
        if path == auth.JWKS:
            return 200, self.jwks
        if path == REVOKE:
            return self.revoke.pop(0)
        assert path == auth.TOKEN
        if self.error:
            return self.error
        now = int(time())
        claims = dict(iss=auth.ISSUER, sub="account-a", aud=[form["client_id"]], iat=now,
                      exp=now + 3600, email="test@example.invalid", email_verified=True)
        if form["grant_type"] == "authorization_code":
            claims["nonce"] = self.nonce
        signed = jwt.encode(claims | self.claims, self.key, algorithm="RS256", headers={"kid": "synthetic"})
        return 200, dict(self.grant, id_token=signed) | self.exchange

    def complete(self, hub, flow, check=lambda: None, **parts):
        self.nonce = flow.nonce
        values = dict(state=flow.state, code="test+code", client_id=CLIENT)
        return hub.complete(flow, values | parts, check)

    def login(self, hub, client=CLIENT):
        return self.complete(hub, hub.begin(None, CALLBACK), client_id=client)


@pytest.fixture
def site(monkeypatch, tmp_path, key):
    issuer = Issuer(key)
    monkeypatch.setattr(auth, "HTTPSConnection", lambda *_a, **_kw: pytest.fail("network not allowed"))
    monkeypatch.setattr(auth, "_request", issuer)
    monkeypatch.setattr(auth, "sleep", lambda _: None)
    return auth.Auth("owner", tmp_path), issuer


def test_first_registration_pkce_persistence_reconnect_and_no_secrets(site, tmp_path, caplog):
    hub, issuer = site
    assert hub.status() == {"active": None, "profiles": []}
    assert not list(tmp_path.iterdir()) and not issuer.calls
    first = hub.begin(None, CALLBACK)
    params = query(first)
    host = params["ext_agent_host_id"]
    assert UUID(host).version == 4 and host == UUID(host).urn
    assert params["agent_name_hint"] == auth.APP_NAME and params["client_id"] == "dynamic_agent_client"
    assert params["resource"] == "https://api.openai.com/v1"
    assert params["scope"] == "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"
    assert params["redirect_uri"] == CALLBACK and params["response_type"] == "code"
    assert params["state"] == first.state and params["nonce"] == first.nonce
    assert params["code_challenge_method"] == "S256"
    assert params["code_challenge"] == urlsafe_b64encode(sha256(first.verifier.encode()).digest()).rstrip(b"=").decode()
    assert first.verifier not in first.url
    pid = issuer.complete(hub, first)
    assert issuer.calls == [(auth.TOKEN, dict(grant_type="authorization_code", code="test+code", client_id=CLIENT,
                                              code_verifier=first.verifier, redirect_uri=CALLBACK,
                                              resource=auth.RESOURCE)), (auth.JWKS, None)]
    reopened = auth.Auth("owner", tmp_path)
    assert reopened.access(pid) == issuer.grant["access_token"]
    assert reopened.status() == dict(active=pid, profiles=[dict(id=pid, client_id=CLIENT,
                                                               email="test@example.invalid", connected=True)])
    login = reopened.begin(pid, CALLBACK.replace("42115", "33224"))
    actual = query(login)
    assert actual["client_id"] == CLIENT and actual["ext_agent_host_id"] == host
    assert not {"agent_name_hint", "id_token_hint", "login_hint", "prompt"}.intersection(actual)
    assert first.state != login.state and first.nonce != login.nonce and first.verifier != login.verifier
    issuer.nonce = login.nonce
    assert reopened.complete(login, dict(state=login.state, code="second"), lambda: None) == pid
    assert issuer.calls[-2][1]["client_id"] == CLIENT
    public = str(hub.status()) + first.url + login.url + repr(first) + caplog.text
    assert all(s not in public for s in ("test+code", "mock-access", "mock-renew",
                                         first.verifier, "eyJ", "account-a"))
    other = auth.Auth("other", tmp_path)
    assert not other.status()["profiles"]
    with pytest.raises(Failure):
        other.access(pid)
    assert query(other.begin(None, CALLBACK))["ext_agent_host_id"] == host
    separate = auth.Auth("owner", tmp_path, installation="another")
    assert not separate.status()["profiles"]
    assert query(separate.begin(None, CALLBACK))["ext_agent_host_id"] != host


@pytest.mark.parametrize("uri", [
    "http://localhost:8765/auth/callback", "https://127.0.0.1:1234/auth/callback",
    "http://127.0.0.1:65536/auth/callback", CALLBACK + "?redirect=foo", CALLBACK + "/other",
])
def test_strict_callback_uri(site, uri):
    hub, issuer = site
    with pytest.raises(Failure):
        hub.begin(None, uri)
    assert not issuer.calls


@pytest.mark.parametrize("parts", [
    dict(error="access_denied"), dict(error=""), dict(state="bad"), dict(code=""),
    dict(client_id=""), dict(client_id="dynamic_agent_client"), dict(client_id="invalid/id"),
])
def test_bad_callback_never_exchanges(site, parts):
    hub, issuer = site
    with pytest.raises(Failure):
        issuer.complete(hub, hub.begin(None, CALLBACK), **parts)
    assert not issuer.calls and not hub.status()["profiles"]


def test_one_shot_expiry_and_local_session_revocation(site, tmp_path):
    hub, issuer = site
    flow = hub.begin(None, CALLBACK)
    with pytest.raises(Failure):
        issuer.complete(auth.Auth("other", tmp_path), flow)
    flow.expires = 0
    with pytest.raises(Failure):
        issuer.complete(hub, flow)
    with pytest.raises(Failure):
        hub.complete(hub.begin(None, CALLBACK), {"state": "bad"}, lambda: None)
    assert not issuer.calls
    flow = hub.begin(None, CALLBACK)

    def guard():
        if issuer.calls:
            raise Failure("local session expired")

    with pytest.raises(Failure, match="local session expired"):
        issuer.complete(hub, flow, check=guard)
    assert not hub.status()["active"]
    with pytest.raises(Failure):
        issuer.complete(hub, flow)
    assert len(issuer.calls) == 2


@pytest.mark.parametrize("wrong", [
    {"iss": auth.ISSUER + ".bad.invalid"}, {"aud": "other"}, {"sub": ""},
    {"nonce": "wrong"}, {"exp": 1}, {"exp": None}, {"iat": 2**40}, {"azp": "other"},
    {"aud": [CLIENT, "other"]},
])
def test_invalid_identity_never_connected(site, wrong):
    hub, issuer = site
    issuer.claims = wrong
    with pytest.raises(Failure):
        issuer.login(hub)
    record, = hub.status()["profiles"]
    assert record["email"] is None and not record["connected"] and not record["client_id"]
    with pytest.raises(Failure):
        hub.select(record["id"])


def test_invalid_signature_and_jwks_confusion_rejected(site):
    hub, issuer = site
    issuer.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with pytest.raises(Failure):
        issuer.login(hub)
    pid = hub.status()["profiles"][0]["id"]
    issuer.jwks["keys"] *= 2
    with pytest.raises(Failure):
        issuer.complete(hub, hub.begin(pid, CALLBACK))
    issuer.exchange["id_token"] = jwt.encode({"iss": auth.ISSUER}, key=None, algorithm="none")
    with pytest.raises(Failure):
        issuer.complete(hub, hub.begin(pid, CALLBACK))
    assert hub.status()["active"] is None


def test_reuse_issued_id_after_failed_registration_and_missing_scope(site):
    hub, issuer = site
    issuer.error = (400, {"error": "invalid_grant"})
    with pytest.raises(Failure):
        issuer.login(hub)
    pid = hub.status()["profiles"][0]["id"]
    reconnect = hub.begin(pid, CALLBACK)
    assert query(reconnect)["client_id"] == CLIENT
    issuer.error = None
    issuer.exchange["scope"] = "openid email profile"
    with pytest.raises(Failure, match="权限"):
        issuer.complete(hub, reconnect)
    assert not hub.status()["active"] and hub.status()["profiles"][0]["client_id"] == CLIENT
    with pytest.raises(Failure):
        hub.access(pid)
    reconnect = hub.begin(pid, CALLBACK)
    assert query(reconnect)["prompt"] == "consent"
    issuer.exchange.clear()
    assert issuer.complete(hub, reconnect) == pid


def test_multiple_registrations_and_mismatch_cannot_replace_authorization(site):
    hub, issuer = site
    a = issuer.login(hub)
    issuer.grant.update(access_token="workspace-b")
    b = issuer.login(hub, "oaiapp_other")
    assert a != b and hub.status()["active"] == b and len(hub.status()["profiles"]) == 2
    with pytest.raises(Failure):
        hub.access(a)
    assert hub.access(b) == "workspace-b"
    hub.select(a)
    before = len(issuer.calls)
    for flow, parts in ((hub.begin(None, CALLBACK), {}), (hub.begin(a, CALLBACK), {"client_id": "oaiapp_other"}),
                        (hub.begin(a, CALLBACK), {"error": "access_denied"})):
        with pytest.raises(Failure):
            issuer.complete(hub, flow, **parts)
    assert len(issuer.calls) == before
    issuer.claims = {"sub": "swapped"}
    with pytest.raises(Failure, match="不匹配"):
        issuer.complete(hub, hub.begin(a, CALLBACK))
    issuer.claims = {}
    issuer.exchange = dict(scope="")
    with pytest.raises(Failure):
        issuer.complete(hub, hub.begin(a, CALLBACK))
    assert hub.status()["active"] == a and hub.access(a) == "mock-access"
    hub.select(b)
    assert hub.access(b) == "workspace-b"


def test_unverified_email_is_not_a_registration_identifier(site):
    hub, issuer = site
    issuer.claims["email_verified"] = "true"
    pid = issuer.login(hub)
    assert hub.status()["profiles"][0]["email"] is None
    issuer.claims.update(email_verified=True, email="new@example.invalid")
    assert issuer.complete(hub, hub.begin(pid, CALLBACK)) == pid
    assert hub.status()["profiles"][0]["email"] == "new@example.invalid"


def test_concurrent_refresh_rotates_once_and_revokes_latest(site, tmp_path):
    hub, issuer = site
    issuer.grant.update(expires_in=20)
    pid = issuer.login(hub)
    issuer.grant.update(expires_in=3600, access_token="next-access", refresh_token="next-renew")
    with ThreadPoolExecutor(max_workers=8) as pool:
        outputs = list(pool.map(lambda _: auth.Auth("owner", tmp_path).access(pid), range(16)))
    assert outputs == ["next-access"] * 16
    assert issuer.calls[2:] == [(auth.TOKEN, dict(grant_type="refresh_token", client_id=CLIENT,
                                                  refresh_token="mock-renew", resource=auth.RESOURCE)),
                                (auth.JWKS, None)]
    issuer.revoke = [(503, {}), (200, {})]
    assert hub.logout(pid)
    assert issuer.calls[-1] == (REVOKE, dict(client_id=CLIENT, token="next-renew",
                                            token_type_hint="refresh_token"))
    assert issuer.calls[-4:-2] == issuer.calls[-2:]
    assert "next-renew" not in str(hub.status())
    with hub.vault.locked() as state:
        assert "tokens" not in state["profiles"][pid]
    assert query(hub.begin(pid, CALLBACK))["client_id"] == CLIENT


@pytest.mark.parametrize("failure", ["invalid_grant", "invalid_refresh_token", "refresh_token_reused",
                                     "mismatch", "missing_scope", "same_refresh", "invalid_client"])
def test_refresh_failure_disables_profile(site, failure):
    hub, issuer = site
    issuer.grant["expires_in"] = 30
    pid = issuer.login(hub)
    if failure == "missing_scope":
        issuer.exchange["scope"] = None
    elif failure == "mismatch":
        issuer.claims["sub"] = "different-account"
    elif failure != "same_refresh":
        issuer.error = (400, {"error": {"code": failure}})
    with pytest.raises(Failure):
        hub.access(pid)
    with pytest.raises(Failure):
        hub.access(pid)
    assert not hub.status()["active"] and not hub.status()["profiles"][0]["connected"]
    assert query(hub.begin(pid, CALLBACK))["client_id"] == CLIENT


def test_transient_failure_keeps_registration_and_401_stops_requests(site, caplog):
    hub, issuer = site
    issuer.grant.update(expires_in=20)
    pid = issuer.login(hub)
    issuer.error = (503, {"error": "mock-renew"})
    with pytest.raises(Failure) as exc:
        hub.access(pid)
    assert "mock-renew" not in caplog.text + str(exc.value)
    assert hub.status()["active"] == pid
    issuer.error = None
    issuer.grant.update(expires_in=3600, access_token="next-access", refresh_token="next-renew")
    assert hub.access(pid) == "next-access"
    hub.invalidate(pid)
    assert hub.status()["profiles"][0]["can_revoke"]
    with pytest.raises(Failure):
        hub.access(pid)
    assert hub.logout(pid)
    assert issuer.calls[-1][1]["token"] == "next-renew"


@pytest.mark.parametrize("destination", [auth.ISSUER.replace("https", "http") + REVOKE,
                                         auth.ISSUER + ".bad.invalid" + REVOKE,
                                         auth.ISSUER + "@bad.invalid" + REVOKE, None])
def test_logout_clears_local_tokens_even_if_unconfirmed(site, destination):
    hub, issuer = site
    pid = issuer.login(hub)
    pending = hub.begin(pid, CALLBACK)
    if destination:
        issuer.discovery["revocation_endpoint"] = destination
    else:
        issuer.revoke = [(503, {}), (503, {})]
    assert not hub.logout(pid)
    if destination:
        assert issuer.calls[-1] == (auth.DISCOVERY, None)
    before = len(issuer.calls)
    with pytest.raises(Failure):
        hub.access(pid)
    with pytest.raises(Failure):
        issuer.complete(hub, pending)
    assert len(issuer.calls) == before
    with hub.vault.locked() as record:
        assert "tokens" not in record["profiles"][pid]


@pytest.mark.skipif(os.name != "posix", reason="POSIX permissions and link handling")
def test_private_storage_is_atomic_owner_only_and_rejects_unsafe_paths(site, tmp_path, monkeypatch):
    hub, issuer = site
    pid = issuer.login(hub)
    file = hub.vault.path
    assert file.stat().st_mode & 0o777 == 0o600 and file.parent.stat().st_mode & 0o777 == 0o700
    with monkeypatch.context() as local:
        def fail_replace(*args):
            raise OSError

        local.setattr(os, "replace", fail_replace)
        with pytest.raises(Failure):
            hub.invalidate(pid)
    assert {p.name for p in file.parent.iterdir()} == {"lock", "host", file.name}
    assert hub.access(pid) == "mock-access"
    file.chmod(0o644)
    with pytest.raises(Failure):
        hub.status()
    file.chmod(0o600)
    unsafe = tmp_path / "other"
    file.rename(unsafe)
    file.symlink_to(unsafe)
    with pytest.raises(Failure):
        hub.status()
    monkeypatch.setattr(Path, "home", lambda: Path(__file__).resolve().parents[2] / "data")
    with pytest.raises(Failure):
        auth.Auth("owner").begin(None, CALLBACK)


def _worker(case):
    """A second local process must use the first process's rotated token."""
    from time import sleep

    root, profile = case

    def rotate(path, form):
        assert path == auth.TOKEN and form["refresh_token"] == "mock-renew"
        (root / "rotated").touch(exist_ok=False)
        sleep(0.2)
        return 200, dict(access_token="proc-access", refresh_token="proc-renew",
                         scope=auth.SCOPES, token_type="Bearer", expires_in=3600)

    auth._request = rotate
    return auth.Auth("owner", root).access(profile) == "proc-access"


def test_refresh_serialized_across_independent_processes(site, tmp_path):
    from concurrent.futures import ProcessPoolExecutor
    from multiprocessing import get_context

    hub, issuer = site
    issuer.grant.update(expires_in=20)
    pid = issuer.login(hub)
    with ProcessPoolExecutor(max_workers=2, mp_context=get_context("spawn")) as pool:
        assert list(pool.map(_worker, [(tmp_path, pid)] * 2)) == [True, True]
    assert hub.access(pid) == "proc-access"


def test_transport_fixed_origin_form_encoding_and_no_redirects(monkeypatch, caplog):
    calls = []

    class Connection:
        def __init__(self, host, timeout):
            assert host == "auth.openai.com" and timeout <= 10

        def request(self, *args):
            calls.append(args)

        def getresponse(self):
            return self

        def read1(self, size):
            return self.parts.pop(0)

        def close(self):
            pass

    monkeypatch.setattr(auth, "HTTPSConnection", Connection)
    Connection.status, Connection.parts = 302, [b""]
    assert auth._request(auth.TOKEN, {"code": "mock+code"}) == (302, {})
    assert calls == [("POST", "/api/accounts/oauth/token", "code=mock%2Bcode",
                      {"Content-Type": "application/x-www-form-urlencoded"})]
    Connection.status, Connection.parts = 200, [b'{"token":"mock-hush","token":1}', b""]
    with pytest.raises(Failure) as exc:
        auth._request(auth.JWKS)
    assert "mock-hush" not in str(exc.value) + caplog.text
    assert calls[1:] == [("GET", "/.well-known/jwks.json")]


def test_temporary_signing_key_outage_after_rotation_never_reuses_old_token(site, monkeypatch, tmp_path):
    hub, issuer = site
    issuer.grant.update(expires_in=20)
    pid = issuer.login(hub)
    issuer.grant.update(expires_in=3600, access_token="next-access", refresh_token="next-renew")

    def offline_jwks(path, form=None):
        return (503, {}) if path == auth.JWKS else issuer(path, form)

    monkeypatch.setattr(auth, "_request", offline_jwks)
    with pytest.raises(Failure):
        hub.access(pid)
    monkeypatch.setattr(auth, "_request", issuer)
    assert auth.Auth("owner", tmp_path).access(pid) == "next-access"
    assert [path for path, _ in issuer.calls] == [auth.TOKEN, auth.JWKS, auth.TOKEN, auth.JWKS]
