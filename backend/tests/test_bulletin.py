import asyncio
from datetime import UTC, datetime, timedelta
import json
from urllib.error import HTTPError

import pytest

from backend.app.db import transaction
from backend.app.main import create_app
from backend.app.modules import bulletin
from backend.app.modules.bulletin import Bulletin, CAP, FEEDS, NoRedirect, edition, fetch_feed
from backend.tests.clients import local_client, register


NOW = datetime(2026, 2, 7, 23, tzinfo=UTC)
DAY = timedelta(days=1)


def item(title, url, published=NOW):
    return f"<item><title>{title}</title><link>{url}</link><pubDate>{published.isoformat()}</pubDate></item>"


def rss(body):
    return f'<?xml version="1.0"?><rss version="2.0"><channel>{body}</channel></rss>'.encode()


def cache(service):
    with transaction(service.path) as db:
        data, log = db.execute("SELECT snapshot,audit FROM news_cache WHERE id=1").fetchone()
    return json.loads(data), json.loads(log)


def test_read_requires_session_never_starts_fetch(tmp_path, monkeypatch):
    monkeypatch.setenv("HUB_NEWS", "0")
    database = tmp_path / "game.sqlite3"
    service = Bulletin(database)
    app = create_app(database)
    asyncio.run(service.run(asyncio.Event()))
    assert local_client(app).get("/api/news").status_code == 401
    a, b = register(app, "one"), register(app, "two")
    assert a.get("/api/news").json() == {
        "enabled": False, "checked": None, "day": None, "items": [], "sources": []}
    assert not service.path.exists()
    assert a.get("/api/news?refresh=1").status_code >= 400
    assert a.post("/api/news", json={}).status_code >= 400
    assert a.get("/api/news", headers={"x-hub-session": b.headers["x-hub-session"]}).status_code == 401
    assert a.get("/api/news", headers={"sec-fetch-site": "cross-site"}).status_code == 403
    service.collect(NOW, lambda f, _: (200, rss(item("AI " + f.id, f.prefix + "abc/")), '"v1"'))
    result = a.get("/api/news")
    assert result.status_code == 200 and result.headers["cache-control"] == "no-store"
    assert result.json() == b.get("/api/news").json()
    assert result.json() == {"enabled": False, "checked": None, "day": None, "items": [], "sources": []}
    monkeypatch.setenv("HUB_NEWS", "1")
    enabled = create_app(database)
    reader = register(enabled, "three")
    result = reader.get("/api/news")
    assert result.json()["enabled"] is True and len(result.json()["items"]) == 3
    assert "v1" not in result.text and "audit" not in result.text
    assert not database.exists()


def test_daily_refresh_fallback_etag_and_coverage(tmp_path):
    service = Bulletin(tmp_path / "game.sqlite3")
    assert edition(NOW - timedelta(seconds=1)) == "2026-02-07"
    assert edition(NOW) == "2026-02-08"
    calls = []

    def fetch(feed, tag):
        assert not tag
        calls.append(feed)
        url = feed.prefix + ("technology/ai/" if feed.id == "google" else "")
        return 200, rss(
            item("Model &amp; tools", url + "title/?tracking=123") +
            item("Model &amp; tools!", url + "other/") +
            item("Repeated URL", url + "title/") +
            item("<![CDATA[New " + feed.id + "]]>", url + "new/") +
            item("Future", url + "too-new/", NOW + DAY) +
            item("Too old", url + "old/", NOW - 31 * DAY) +
            item("Wrong host", "https://example.org/test") +
            item("Unsafe", url + "../other") +
            item("&lt;img&gt;", url + "bad/") +
            "x" * CAP + item("Beyond", url + "overflow/")), '"v1"'

    service.collect(NOW, fetch)
    service.collect(NOW, fetch)
    service.collect(NOW - DAY, fetch)
    assert calls == list(FEEDS)
    before, log = cache(service)
    assert len(log) == 1
    assert len(before["items"]) == 4
    assert before["items"][0]["title"] == "Model & tools"
    assert "tracking" not in str(before)

    def changed(feed, tag):
        assert tag == '"v1"'
        if feed == FEEDS[0]:
            return 304, b"", None
        if feed == FEEDS[1]:
            return 200, b"<!DOCTYPE rss>" + rss(item("Unexpected", feed.prefix + "new/")), None
        raise TimeoutError

    service.collect(NOW + DAY, changed)
    after, log = cache(service)
    assert [s["status"] for s in after["sources"]] == ["unchanged", "failed", "failed"]
    assert after["items"] == before["items"]
    assert after["sources"][1]["success"] == before["checked"]
    for n in range(2, 32):
        service.collect(NOW + n * DAY, lambda *_: (503, b"", None))
    final, log = cache(service)
    assert len(log) == 14 and not final["items"]


def test_limit_schedule_and_stop(tmp_path, monkeypatch):
    monkeypatch.setenv("HUB_NEWS", "1")
    service = Bulletin(tmp_path / "game.sqlite3")
    collect = service.collect
    requested = []

    def fetch(feed, tag):
        requested.append(feed)
        return 200, rss("".join(item(f"AI {feed.id} {i}", feed.prefix + str(i)) for i in range(20))), None

    async def run():
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()

        def once(now):
            collect(NOW, fetch)
            loop.call_soon_threadsafe(stop.set)

        monkeypatch.setattr(service, "collect", once)
        await asyncio.wait_for(service.run(stop), 3)

    asyncio.run(run())
    assert requested == list(FEEDS)
    assert len(cache(service)[0]["items"]) == 18


def test_publisher_redirects_do_not_follow_or_forward_credentials(monkeypatch):
    class Redirect:
        def open(self, request, timeout):
            assert request.full_url == FEEDS[0].url
            assert set(k.lower() for k in request.headers) == {"accept", "if-none-match"}
            assert timeout == 5
            raise HTTPError(request.full_url, 302, "", {"location": "https://example.org"}, None)

    monkeypatch.setattr(bulletin, "build_opener", lambda handler: Redirect())
    assert fetch_feed(FEEDS[0], '"v1"') == (302, b"", None)
    assert NoRedirect().redirect_request(None, None, None, None, None, "https://example.org") is None


def test_cache_refuses_symlink(tmp_path):
    service = Bulletin(tmp_path / "game.sqlite3")
    data = tmp_path / "protected"
    data.write_text("unchanged")
    service.path.symlink_to(data)
    with pytest.raises(OSError):
        service.collect(NOW, lambda *_: pytest.fail("unexpected fetch"))
    assert data.read_text() == "unchanged"


def test_general_google_feed_filters_unrelated_titles(tmp_path):
    service = Bulletin(tmp_path / "game.sqlite3")
    unrelated = (item("Rail and air travel in Maps", "https://blog.google/products/maps/?topic=AI") +
                 item("New mobile accessories", "https://blog.google/innovation-and-ai/technology/airport/"))
    current = (item("Field research", "https://blog.google/innovation-and-ai/technology/ai/research/") +
               item("AI-powered tools", "https://blog.google/products/tools/") +
               item("Machine learning for maps", "https://blog.google/products/maps/ml/"))

    for offset in (0, 1):
        def fetch(feed, tag):
            if feed.url == "https://blog.google/rss/":
                return 200, rss(unrelated + (current if offset else "")), None
            return 503, b"", None

        service.collect(NOW + DAY * offset, fetch)
        snapshot, _ = cache(service)
        assert next(row for row in snapshot["sources"] if row["id"] == "google")["status"] == "ok"
        assert [row["title"] for row in snapshot["items"]] == (
            ["Field research", "AI-powered tools", "Machine learning for maps"] if offset else [])


def test_reviewed_snapshot_session_and_failure(tmp_path, monkeypatch):
    from hashlib import sha256
    from tools.news_research.test_snapshot import examples, snapshot
    now = datetime.now(UTC)
    raw = snapshot.encode(snapshot.refresh(examples(now), now))
    reviewed = tmp_path / "reviewed.json"
    reviewed.write_bytes(raw)
    monkeypatch.setattr(bulletin, "REVIEWED", reviewed)
    monkeypatch.setenv("HUB_NEWS", "1")  # Even a stale scheduler setting cannot start external reads.
    monkeypatch.setenv("HUB_NEWS_SNAPSHOT_SHA256", sha256(raw).hexdigest())
    database = tmp_path / "news.sqlite3"
    service = Bulletin(database)
    assert not service.enabled
    asyncio.run(service.run(asyncio.Event()))
    app = create_app(database)
    assert local_client(app).get("/api/news").status_code == 401
    a, b = register(app, "aaa"), register(app, "bbb")
    edition = a.get("/api/news")
    assert edition.headers["cache-control"] == "no-store"
    assert edition.json() == b.get("/api/news").json()
    assert edition.json()["mode"] == "snapshot" and len(edition.json()["items"]) == 3
    assert a.get("/api/news", headers={"x-hub-session": b.headers["x-hub-session"]}).status_code == 401
    assert a.get("/api/news?refresh=true").status_code >= 400
    assert a.get("/api/news", headers={"sec-fetch-site": "cross-site"}).status_code == 403
    assert not service.path.exists()
    reviewed.write_bytes(raw + b" ")
    rejected = Bulletin(database)
    assert not rejected.enabled and rejected.snapshot is None
    assert a.get("/api/news").json() == edition.json()  # no hot file reads
    reviewed.unlink()
    reviewed.symlink_to(tmp_path / "other")
    assert Bulletin(database).snapshot is None


def test_bundled_public_edition(tmp_path, monkeypatch):
    from tools.news_research import snapshot
    monkeypatch.delenv("HUB_NEWS", raising=False)
    monkeypatch.delenv("HUB_NEWS_SNAPSHOT_SHA256", raising=False)
    db = tmp_path / "edition.sqlite3"
    app = create_app(db)
    assert local_client(app).get("/api/news").status_code == 401
    response = register(app, "reader").get("/api/news")
    view = response.json()
    assert view["mode"] == "snapshot" and response.headers["cache-control"] == "no-store"
    now = datetime.now(UTC)
    data = snapshot.bundled(now)
    assert view == snapshot.public_view(data, now)
    checked = datetime.fromisoformat(data["checked"])
    assert 1 <= len(snapshot.public_view(data, checked)["items"]) == len(data["items"]) <= 9
    assert not snapshot.public_view(data, checked + timedelta(days=31))["items"]
    assert not Bulletin(db).enabled
    monkeypatch.setattr(snapshot,"RELEASE_SHA256","0"*64)
    assert Bulletin(db).snapshot is None
