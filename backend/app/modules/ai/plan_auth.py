"""Public client for local ChatGPT plan usage. Browser and session checks live in the caller."""
from base64 import urlsafe_b64encode
from contextlib import closing
from dataclasses import dataclass, field
from hashlib import sha256
from http.client import HTTPSConnection, HTTPException
import json
from pathlib import Path
import re
import secrets
from threading import Lock
from time import monotonic, sleep, time
from typing import Callable
from urllib.parse import urlencode
import uuid

import jwt

from .plan_vault import Vault
from .runtime import Failure, unique_fields

APP_NAME = "Personal Agent Hub Community"
ISSUER = "https://auth.openai.com"
RESOURCE = "https://api.openai.com/v1"
DYNAMIC = "dynamic_agent_client"
SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"
TOKEN = "/api/accounts/oauth/token"
JWKS = "/.well-known/jwks.json"
DISCOVERY = "/.well-known/openid-configuration"
_EXPIRED = {"invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired",
            "refresh_token_invalidated", "refresh_token_reused"}
_UNAVAILABLE = "ChatGPT 暂时无法连接，请稍后重试"
_INVALID = "ChatGPT 身份或授权校验失败，请重新连接"
_DISCONNECTED = "此 ChatGPT 连接不可用，请选择账号并重新授权"
_STALE = "登录已失效或账号已切换，请重新发起授权"


class _Temporary(Failure):
    """The issuer or its signing keys are temporarily unavailable."""


@dataclass(repr=False)
class Attempt:
    owner: str
    revision: int
    profile: str | None
    redirect_uri: str
    state: str
    nonce: str
    verifier: str
    url: str
    expires: float
    used: bool = False
    lock: Lock = field(default_factory=Lock)


def _request(path: str, form: dict | None = None) -> tuple[int, dict]:
    """Only a fixed TLS origin. No redirects, cookies, environment credentials or body logs."""
    try:
        with closing(HTTPSConnection("auth.openai.com", timeout=7)) as conn:
            if form is None:
                conn.request("GET", path)
            else:
                conn.request("POST", path, urlencode(form),
                             {"Content-Type": "application/x-www-form-urlencoded"})
            response = conn.getresponse()
            if response.status >= 500:
                return response.status, {}
            started = monotonic()
            raw = bytearray()
            while chunk := response.read1(16384):
                raw.extend(chunk)
                if len(raw) > 512 * 1024 or monotonic() - started > 10:
                    raise ValueError
            payload = json.loads(raw, object_pairs_hook=unique_fields) if raw else {}
            if not isinstance(payload, dict):
                raise ValueError
            return response.status, payload
    except (OSError, HTTPException, ValueError, RecursionError):
        raise _Temporary(_UNAVAILABLE) from None


def _identity(token: str, client: str, nonce: str, *, refresh=False):
    try:
        header = jwt.get_unverified_header(token)
        kid = header.get("kid")
        if header.get("alg") != "RS256" or not isinstance(kid, str) or not kid:
            raise ValueError
        status, jwks = _request(JWKS)
        if status != 200:
            raise _Temporary(_UNAVAILABLE)
        key, = (k for k in jwks["keys"] if k.get("kid") == kid)
        if (key["kty"] != "RSA" or key.get("use", "sig") != "sig" or "d" in key
                or key.get("alg", "RS256") != "RS256" or key.get("key_ops", ["verify"]) != ["verify"]):
            raise ValueError
        public = jwt.PyJWK.from_dict(key, algorithm="RS256").key
        if public.key_size < 2048:
            raise ValueError
        claims = jwt.decode(token, public, algorithms=["RS256"], issuer=ISSUER, audience=client,
                            options={"require": ["iss", "aud", "sub", "iat", "exp"]})
        # A refreshed ID token need not repeat the original authorization nonce.
        expected = claims.get("nonce", nonce if refresh else None)
        audience = claims["aud"]
        if (not isinstance(expected, str) or not secrets.compare_digest(expected.encode(), nonce.encode())
                or not claims["sub"].strip() or type(claims["iat"]) is not int
                or type(claims["exp"]) is not int or claims["exp"] <= claims["iat"]
                or claims.get("azp", client) != client
                or (isinstance(audience, list) and len(audience) > 1 and claims.get("azp") != client)):
            raise ValueError
        return claims
    except (jwt.PyJWTError, KeyError, ValueError, TypeError, AttributeError, OverflowError, RecursionError):
        raise Failure(_INVALID) from None


def _credentials(data, nonce, *, previous=None):
    scope, seconds = data.get("scope"), data.get("expires_in")
    if not isinstance(scope, str) or not set(SCOPES.split()).issubset(scope.split()):
        raise Failure("未获 ChatGPT 套餐使用权限，请在所选连接重新授权")
    if (type(seconds) is not int or not 0 < seconds <= 3600
            or not isinstance(data.get("token_type"), str) or data["token_type"].lower() != "bearer"
            or any(not isinstance(data.get(k), str) or not re.fullmatch(r"[!-~]+", data[k])
                   for k in ("access_token", "refresh_token"))):
        raise Failure(_INVALID)
    if previous and previous["refresh_token"] == data["refresh_token"]:
        raise Failure(_INVALID)
    return dict(access_token=data["access_token"], refresh_token=data["refresh_token"],
                id_token=data.get("id_token", (previous or {}).get("id_token")), nonce=nonce,
                expires=time() + seconds, scope=scope)


def _revoke(client, refresh):
    for attempt in range(2):
        if attempt:
            sleep(0.4)
        try:
            status, discovery = _request(DISCOVERY)
            if status >= 500:
                continue
            endpoint = discovery.get("revocation_endpoint")
            if status != 200 or discovery.get("issuer") != ISSUER or not isinstance(endpoint, str):
                return False
            match = re.fullmatch(re.escape(ISSUER) + r"(/[-_a-zA-Z0-9/]+)", endpoint)
            if not match or match[1].startswith("//"):
                return False
            status, result = _request(match[1], dict(token=refresh, token_type_hint="refresh_token",
                                                     client_id=client))
            if status < 500:
                return status == 200 and not result
        except Failure:
            continue
    return False


def _profile(record, profile):
    if not record or profile not in record["profiles"]:
        raise Failure(_DISCONNECTED)
    return record["profiles"][profile]


def _connected(info):
    tokens = info.get("tokens")
    return bool(tokens and not info.get("disabled") and info.get("issuer") == ISSUER and info.get("subject")
                and set(SCOPES.split()).issubset(tokens["scope"].split()))


class Auth:
    def __init__(self, owner: str, root: Path | None = None, *, installation: str = "default"):
        self.vault = Vault(owner, root, installation)

    def status(self):
        with self.vault.locked() as record:
            if not record:
                return dict(active=None, profiles=[])
            profiles = []
            for pid, info in record["profiles"].items():
                row = dict(id=pid, email=info.get("email"), connected=_connected(info),
                           client_id=info["client_id"] if "subject" in info else "")
                if not row["connected"] and info.get("tokens"):
                    row["can_revoke"] = True
                profiles.append(row)
            return dict(active=record["active"], profiles=profiles)

    def begin(self, profile: str | None, redirect_uri: str) -> Attempt:
        match = re.fullmatch(r"http://127\.0\.0\.1:([1-9][0-9]{0,4})/auth/callback", redirect_uri)
        if not match or int(match[1]) > 65535:
            raise Failure("必须先开启本机授权回调")
        with self.vault.locked(create=True) as record:
            info = _profile(record, profile) if profile is not None else None
            state, nonce, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(32), secrets.token_urlsafe(64)
            challenge = urlsafe_b64encode(sha256(verifier.encode()).digest()).rstrip(b"=").decode()
            params = dict(client_id=info["client_id"] if info else DYNAMIC, ext_agent_host_id=record["host"],
                          response_type="code", redirect_uri=redirect_uri, scope=SCOPES, resource=RESOURCE,
                          state=state, nonce=nonce, code_challenge_method="S256", code_challenge=challenge)
            if not info:
                params["agent_name_hint"] = APP_NAME
            elif info.get("needs_consent"):
                params["prompt"] = "consent"
            url = ISSUER + "/api/accounts/authorize?" + urlencode(params)
            return Attempt(self.vault.owner, record["revision"], profile, redirect_uri, state, nonce,
                           verifier, url, monotonic() + 600)

    def complete(self, attempt: Attempt, params: dict[str, str], check: Callable[[], None]) -> str:
        check()
        with attempt.lock:
            if (attempt.owner != self.vault.owner or attempt.used or monotonic() >= attempt.expires
                    or not secrets.compare_digest(params.get("state", "").encode(), attempt.state.encode())):
                raise Failure(_STALE)
            attempt.used = True
        if "error" in params:
            raise Failure("未同意 ChatGPT 授权，已停止连接")
        if not params.get("code"):
            raise Failure(_INVALID)

        # Preserve a new issued client even if exchange fails. This unverified registration
        # has no identity, credentials or privileges, and cannot replace an existing one.
        with self.vault.locked() as record:
            if not record or record["revision"] != attempt.revision:
                raise Failure(_STALE)
            if attempt.profile is None:
                client = params.get("client_id", "")
                if (client == DYNAMIC or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._~-]{0,255}", client)
                        or any(p["client_id"] == client for p in record["profiles"].values())):
                    raise Failure(_INVALID)
                pid = uuid.uuid4().hex
                record["profiles"][pid] = dict(client_id=client)
                self.vault.save(record)
            else:
                pid = attempt.profile
                client = _profile(record, pid)["client_id"]
                if params.get("client_id", client) != client:
                    raise Failure(_INVALID)

        status, data = _request(TOKEN, dict(grant_type="authorization_code", client_id=client,
                                           code=params["code"], code_verifier=attempt.verifier,
                                           redirect_uri=attempt.redirect_uri, resource=RESOURCE))
        if status != 200:
            raise Failure(_UNAVAILABLE if status >= 500 else _INVALID)
        identity = _identity(data.get("id_token"), client, attempt.nonce)
        with self.vault.locked() as record:
            check()
            info = _profile(record, pid)
            if record["revision"] != attempt.revision or monotonic() >= attempt.expires:
                raise Failure(_STALE)
            if "subject" in info and (info["issuer"], info["subject"]) != (identity["iss"], identity["sub"]):
                raise Failure("ChatGPT 账号与原注册不匹配，已保留原连接")
            email = identity.get("email")
            if (identity.get("email_verified") is not True or not isinstance(email, str)
                    or not email.isprintable() or "@" not in email or len(email) > 320):
                email = None
            details = dict(issuer=identity["iss"], subject=identity["sub"], email=email, client_id=client)
            try:
                details["tokens"] = _credentials(data, attempt.nonce)
            except Failure:
                if not info.get("tokens"):
                    record["profiles"][pid] = dict(details, needs_consent=True)
                    self.vault.save(record)
                raise
            record["profiles"][pid] = details
            record["active"] = pid
            record["revision"] += 1
            self.vault.save(record)
            return pid

    def select(self, profile: str) -> None:
        with self.vault.locked() as record:
            if not _connected(_profile(record, profile)):
                raise Failure(_DISCONNECTED)
            record["active"] = profile
            record["revision"] += 1
            self.vault.save(record)

    def _disable(self, record, profile, *, clear=False):
        info = _profile(record, profile)
        tokens = info.pop("tokens", None)
        latest = info.pop("unverified", None) or tokens
        if latest and not clear:
            # Retain only what explicit sign-out needs to revoke the session.
            info["tokens"] = dict(refresh_token=latest["refresh_token"])
        info["disabled"] = True
        if record["active"] == profile:
            record["active"] = None
        record["revision"] += 1
        self.vault.save(record)

    def invalidate(self, profile: str) -> None:
        with self.vault.locked() as record:
            self._disable(record, profile)

    def logout(self, profile: str) -> bool:
        with self.vault.locked() as record:
            info = _profile(record, profile)
            self._disable(record, profile)
            tokens = info.get("tokens")
            if not tokens:
                return True
            try:
                return _revoke(info["client_id"], tokens["refresh_token"])
            finally:
                info.pop("tokens", None)
                self.vault.save(record)

    def access(self, profile: str) -> str:
        with self.vault.locked() as record:
            info = _profile(record, profile)
            if record["active"] != profile or not _connected(info):
                raise Failure(_DISCONNECTED)
            tokens = info["tokens"]
            pending = info.get("unverified")
            if not pending and tokens["expires"] > time() + 60:
                return tokens["access_token"]
            client = info["client_id"]
            data = {}
            if not pending:
                status, data = _request(TOKEN, dict(grant_type="refresh_token", client_id=client,
                                                   refresh_token=tokens["refresh_token"], resource=RESOURCE))
                if status != 200:
                    error = data.get("error")
                    code = error.get("code") if isinstance(error, dict) else error
                    if status < 500 and isinstance(code, str) and code in _EXPIRED | {"invalid_client"}:
                        self._disable(record, profile, clear=code in _EXPIRED)
                        raise Failure(_DISCONNECTED)
                    raise Failure(_UNAVAILABLE)
            try:
                replacement = pending or _credentials(data, tokens["nonce"], previous=tokens)
                if pending or "id_token" in data:
                    claims = _identity(replacement["id_token"], client, tokens["nonce"], refresh=True)
                    if (claims["iss"], claims["sub"]) != (info["issuer"], info["subject"]):
                        raise Failure(_INVALID)
                if replacement["expires"] <= time():
                    raise Failure(_DISCONNECTED)
            except _Temporary:
                # Rotation already succeeded. Re-check the new ID token on the next explicit
                # request, never reuse an old refresh token or expose the new access token.
                info["unverified"] = replacement
                self.vault.save(record)
                raise
            except Failure:
                self._disable(record, profile, clear=True)
                raise
            info.pop("unverified", None)
            info["tokens"] = replacement
            self.vault.save(record)
            return replacement["access_token"]
