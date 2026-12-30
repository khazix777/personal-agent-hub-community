"""The LAN listener serves an in-memory production build and an explicit API."""
from dataclasses import dataclass
import hashlib
import json
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path
import re

from starlette.datastructures import Headers
from starlette.responses import JSONResponse, Response

from .modules.poker.rooms import ROOMS

ASSET = re.compile(r"/assets/[a-zA-Z0-9_-]+-[a-zA-Z0-9_-]{8}\.(?:js|css)")
IMAGE = re.compile(r"/assets/(?:figure[0-4]|portraits|faces|outfits)-[a-zA-Z0-9_-]{8}\.webp")
# Only the thirteen pinned Wind images have dedicated byte limits.
_WIND = {
    f"/assets/{name[:-5]}-{item['sha256'][:8]}.webp": (item["bytes"], item["sha256"])
    for name, item in json.loads((Path(__file__).resolve().parents[2] / "frontend/windImages.json").read_text()).items()
}
PAGES = {"/", "/apps", "/apps/poker", "/apps/poker/rooms", "/apps/bridge",
         "/apps/japanese", "/apps/spark", "/apps/aero", "/apps/dew", "/apps/frostline", "/apps/ebbwatch", "/apps/prism", "/apps/tidebound"}
ROOM_PAGES = {"/apps/poker/rooms/" + key for key in ROOMS}
ROOM_API = {"/api/poker/rooms/" + key for key in ROOMS}
REVIEWS = {"/api/poker/review"} | {p + "/review" for p in ROOM_API}
POLICY = (
    "default-src 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; "
    "form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; connect-src 'self'; font-src 'self'"
)
SECURE = {
    "Content-Security-Policy": POLICY, "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
}


@dataclass(frozen=True)
class Endpoint:
    bind: IPv4Address
    subnet: IPv4Network
    name: str
    port: int

    @property
    def authority(self):
        return f"{self.name}:{self.port}"

    @property
    def origin(self):
        return "https://" + self.authority

    def permits(self, client):
        try:
            ip = IPv4Address(client[0])
        except (ValueError, TypeError, IndexError):
            return False
        return self.subnet.network_address < ip < self.subnet.broadcast_address


def assets(dist: Path):
    # A map of exact URLs, never an open() of anything supplied in HTTP.
    if dist.resolve(strict=True) != dist or {p.name for p in dist.iterdir()} != {"index.html", "assets"}:
        raise ValueError
    folder = dist / "assets"
    if folder.resolve(strict=True) != folder:
        raise ValueError
    files = {}
    for p in [dist / "index.html", *folder.iterdir()]:
        url = "/" + p.relative_to(dist).as_posix()
        if (p.resolve(strict=True) != p or not p.is_file() or p.stat().st_nlink != 1
                or url != "/index.html" and not ASSET.fullmatch(url) and not IMAGE.fullmatch(url) and url not in _WIND):
            raise ValueError
        if url in _WIND or IMAGE.fullmatch(url):
            size = p.stat().st_size
            pinned = _WIND.get(url)
            if (pinned and size != pinned[0]) or (not pinned and size > 1_500_000):
                raise ValueError
            data = p.read_bytes()
            if pinned and hashlib.sha256(data).hexdigest() != pinned[1]:
                raise ValueError
            if data[:4] != b"RIFF" or data[8:12] != b"WEBP" or len(data) != int.from_bytes(data[4:8], "little") + 8:
                raise ValueError
            files[url] = (data, "image/webp")
            continue
        mime = {".html": "text/html", ".css": "text/css", ".js": "text/javascript"}[p.suffix]
        files[url] = (p.read_bytes(), mime)
    if not any(k.endswith(".js") for k in files):
        raise ValueError
    return files


def allowed_query(path, raw):
    if path in REVIEWS:
        return re.fullmatch(rb"version=[0-9]{1,16}", raw)
    if not raw:
        return True
    return (path in ROOM_PAGES and raw == b"watch=1") or (path in ROOM_API and raw == b"watch=true")


def boundary(scope, site):
    method, path = scope["method"], scope["path"]
    if scope["scheme"] != "https" or not site.permits(scope.get("client")):
        return 403
    h = Headers(scope=scope)
    if (h.getlist("host") != [site.authority] or any(
        name.startswith(("x-forwarded", "x-original-", "x-rewrite-", "cf-"))
        or name in {"forwarded", "x-real-ip", "true-client-ip", "x-http-method-override",
                    "x-method-override", "upgrade", "transfer-encoding", "content-encoding"}
        for name in h
    )):
        return 403
    if any(len(h.getlist(k)) > 1 for k in ("cookie", "x-hub-session", "content-length", "content-type")):
        return 400
    if len(re.findall(r"(?:^|;)\s*__Host-lan_session\s*=", h.get("cookie", ""))) > 1:
        return 400
    if scope.get("raw_path") != path.encode("utf-8") or not allowed_query(path, scope["query_string"]):
        return 404

    origins, sites = h.getlist("origin"), h.getlist("sec-fetch-site")
    if origins and origins != [site.origin]:
        return 403
    if path.startswith("/api/"):
        if (sites and sites != ["same-origin"]) or (not origins and (method != "GET" or not sites)):
            return 403
    elif sites not in ([], ["none"], ["same-origin"]):
        return 403

    length = h.get("content-length", "0")
    if not re.fullmatch("[0-9]{1,5}", length) or int(length) > 4096:
        return 413
    if method in ("POST", "PUT"):
        if "content-length" not in h or (not int(length) and path != "/api/auth/logout"):
            return 411
        if h.get("content-type", "").lower().split(";")[0].strip() != "application/json":
            return 415
    elif int(length):
        return 400
    return 0


class Site:
    def __init__(self, endpoint, files, api):
        self.endpoint = endpoint
        self.files = files
        self.api = api

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            return await self.api(scope, receive, send)
        if scope["type"] != "http":
            return await send({"type": "websocket.close", "code": 1008})

        async def guarded(message):
            if message["type"] == "http.response.start":
                h = Headers(raw=message["headers"]).mutablecopy()
                h.update(SECURE)
                message["headers"] = h.raw
            await send(message)

        denied = boundary(scope, self.endpoint)
        path = scope["path"]
        if not denied and path.startswith("/api/"):
            return await self.api(scope, receive, guarded)
        if not denied and scope["method"] == "GET":
            key = "/index.html" if path in PAGES or path in ROOM_PAGES else path
            if key in self.files and path != "/index.html":
                data, mime = self.files[key]
                return await Response(data, media_type=mime)(scope, receive, guarded)
        response = JSONResponse({"detail": "未开放此请求"}, status_code=denied or 404)
        await response(scope, receive, guarded)
