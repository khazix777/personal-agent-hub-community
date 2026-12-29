"""Daily public RSS metadata. Reading the bulletin never starts a refresh."""
import asyncio
import codecs
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from email.utils import parsedate_to_datetime
from http.client import HTTPException as TransportError
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
from time import monotonic
import unicodedata
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request as FeedRequest, build_opener
from xml.etree.ElementTree import ParseError, XMLPullParser

from fastapi import APIRouter, HTTPException, Request

from ...auth.store import checked
from ...db import transaction


@dataclass(frozen=True)
class Feed:
    id: str
    url: str
    prefix: str


FEEDS = (
    Feed("deepmind", "https://deepmind.google/blog/rss.xml", "https://deepmind.google/blog/"),
    Feed("google", "https://blog.google/rss/", "https://blog.google/"),
    Feed("aws", "https://aws.amazon.com/blogs/machine-learning/feed/", "https://aws.amazon.com/blogs/machine-learning/"),
)
CAP = 96 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch_feed(feed: Feed, validator: str | None):
    headers = {"Accept": "application/rss+xml, application/xml, text/xml"}
    if validator:
        headers["If-None-Match"] = validator
    deadline = monotonic() + 5
    try:
        with build_opener(NoRedirect).open(FeedRequest(feed.url, headers=headers), timeout=5) as response:
            if response.status != 200 or response.headers.get_content_type() not in {
                    "application/rss+xml", "application/xml", "text/xml"}:
                raise ValueError
            body = bytearray()
            for _ in range(128):
                chunk = response.read1(CAP - len(body))
                if monotonic() > deadline:
                    raise TimeoutError
                body.extend(chunk)
                if not chunk or len(body) == CAP:
                    break
            return 200, bytes(body), response.headers.get("ETag")
    except HTTPError as exc:
        exc.close()
        return exc.code, b"", None


def stamp(now: datetime):
    return now.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def edition(now: datetime):
    # 08:00 JST on the printed date is 23:00 UTC the previous day.
    return (now.astimezone(UTC) + timedelta(hours=1)).date().isoformat()


def normalize(item, feed, now):
    title = " ".join(item.findtext("title", "").split())
    if (not title or len(title) > 240 or
            re.search(r"[<>\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]", title)):
        return
    url = re.split("[?#]", item.findtext("link", "").strip(), 1)[0]
    if (not url.startswith(feed.prefix) or len(url) > 400 or "//" in url[8:]
            or not re.fullmatch("[A-Za-z0-9_/-]+", url[len(feed.prefix):])):
        return
    date = item.findtext("pubDate", "").strip()
    if len(date) > 72 or not re.search(r"(?:GMT|UTC|Z|[+-]\d\d:?\d\d)$", date):
        return
    try:
        published = datetime.fromisoformat(date) if date[:4].isdigit() else parsedate_to_datetime(date)
        if published.tzinfo and published <= now:
            return {"source": feed.id, "title": title, "url": url, "published": stamp(published)}
    except (ValueError, TypeError, OverflowError):
        return


def matches_topic(item):
    return (item["source"] != "google" or item["url"].startswith((
        "https://blog.google/innovation-and-ai/technology/ai/",
        "https://blog.google/technology/ai/",
    )) or re.search(r"\b(?:ai|genai|artificial intelligence|machine learning|deepmind|large language models?|llms?|neural networks?)\b",
                    item["title"], re.IGNORECASE | re.ASCII))


def parse(raw, feed, now):
    # Feed UTF-8 text only, never bytes in an alternate XML-declared encoding.
    text = codecs.getincrementaldecoder("utf-8")().decode(raw[:CAP])
    if "<!DOCTYPE" in text or "<!ENTITY" in text:
        raise ValueError
    parser = XMLPullParser(["start", "end"])
    parser.feed(text)
    stack, items = [], []
    count = 0
    # Intentionally ignore a partial final item at the byte limit.
    for event, element in parser.read_events():
        if event == "start":
            stack.append(element.tag)
            if len(stack) > 24:
                raise ValueError
            continue
        if stack == ["rss", "channel", "item"]:
            if value := normalize(element, feed, now):
                items.append(value)
            count += 1
            if count == 12:
                break
        stack.pop()
    if not items:
        raise ValueError
    # A parseable general feed can have no relevant articles this edition.
    return [item for item in items if matches_topic(item)]


def merge(entries, now):
    urls, titles, items, counts = set(), set(), [], {}
    cutoff = stamp(now - timedelta(days=30))
    for item in sorted(entries, key=lambda row: row["published"], reverse=True):
        key = re.sub(r"""[\s.,:!?'"“”‘’–—-]+""", "", unicodedata.normalize("NFKC", item["title"]).lower())
        source = item["source"]
        if not key or item["published"] < cutoff or item["url"] in urls:
            continue
        urls.add(item["url"])
        if key in titles or counts.get(source, 0) >= 6:
            continue
        counts[source] = counts.get(source, 0) + 1
        titles.add(key)
        items.append(item)
    return items


REVIEWED = Path(__file__).resolve().parents[4] / ".cache" / "reviewed.json"


class Bulletin:
    def __init__(self, database: Path):
        self.path = database.with_name(database.name + ".news.sqlite3")
        digest = os.getenv("HUB_NEWS_SNAPSHOT_SHA256")
        self.enabled = digest is None and os.getenv("HUB_NEWS") == "1"
        self.snapshot = None
        if digest is None and os.getenv("HUB_NEWS") is None:
            try:
                from tools.news_research.snapshot import bundled
                self.snapshot = bundled(datetime.now(UTC))
            except (OSError, ImportError, ValueError, KeyError, TypeError, OverflowError, RecursionError):
                logging.getLogger(__name__).warning("发行版新闻未通过校验，已关闭")
        elif digest is not None:
            try:
                from tools.news_research.snapshot import LIMIT, for_build
                with checked(REVIEWED).open("rb") as stream:
                    self.snapshot = for_build(stream.read(LIMIT + 1), digest, datetime.now(UTC))
            except (OSError, ImportError, ValueError, KeyError, TypeError, OverflowError, RecursionError):
                logging.getLogger(__name__).warning("静态新闻未通过校验，新闻功能已关闭")
        self.router = APIRouter()
        self.router.add_api_route("/api/news", self.read, methods=["GET"])

    def read(self, request: Request):
        if not getattr(request.state, "user", None) or request.headers.getlist("x-hub-session") != [request.state.tag]:
            raise HTTPException(403, "请重新登录")
        if request.query_params:
            raise HTTPException(422, "不接受额外参数")
        if self.snapshot:
            from tools.news_research.snapshot import public_view
            return public_view(self.snapshot, datetime.now(UTC))
        if self.enabled and checked(self.path).exists():
            with transaction(checked(self.path)) as db:
                row = db.execute("SELECT snapshot FROM news_cache WHERE id=1").fetchone()
                if row and row[0]:
                    return {**json.loads(row[0]), "enabled": self.enabled}
        return {"enabled": self.enabled, "day": None, "checked": None, "sources": [], "items": []}

    def collect(self, now, fetcher=fetch_feed):
        day = edition(now)
        with transaction(checked(self.path)) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS news_cache (
                id INTEGER PRIMARY KEY CHECK(id=1), day TEXT NOT NULL, snapshot TEXT, validators TEXT, audit TEXT)""")
            row = db.execute("""INSERT INTO news_cache(id,day) VALUES(1,?)
                ON CONFLICT(id) DO UPDATE SET day=excluded.day WHERE excluded.day>news_cache.day
                RETURNING snapshot,validators,audit""", (day,)).fetchone()
        if not row:
            return
        old = json.loads(row[0] or "{}")
        validators = json.loads(row[1] or "{}")
        audit = json.loads(row[2] or "[]")[-13:]
        last = {s["id"]: s["success"] for s in old.get("sources", [])}
        sources, entries = [], []
        for feed in FEEDS:
            tag = validators.get(feed.id)
            success = last.get(feed.id)
            try:
                code, body, new_tag = fetcher(feed, tag)
                if code == 304 and tag and success:
                    status = "unchanged"
                elif code == 200:
                    entries.extend(parse(body, feed, now))
                    status = "ok"
                    validators[feed.id] = new_tag if re.fullmatch('(?:W/)?"[!-~]{1,128}"', new_tag or "") else None
                else:
                    raise ValueError
                success = stamp(now)
            except (OSError, TransportError, ValueError, ParseError):
                status = "failed"
            sources.append({"id": feed.id, "status": status, "success": success})
        items = merge(entries + old.get("items", []), now)
        snapshot = {"day": day, "checked": stamp(now), "sources": sources, "items": items}
        audit.append({"day": day, "sources": sources, "count": len(items)})
        with transaction(checked(self.path)) as db:
            db.execute("UPDATE news_cache SET snapshot=?,validators=?,audit=? WHERE id=1 AND day=?",
                       (json.dumps(snapshot, ensure_ascii=False), json.dumps(validators), json.dumps(audit), day))

    async def run(self, stop: asyncio.Event):
        if not self.enabled:
            return
        attempted = None
        while not stop.is_set():
            now = datetime.now(UTC)
            if attempted != edition(now):
                try:
                    await asyncio.to_thread(self.collect, now)
                    attempted = edition(now)
                except Exception:
                    # Keep the scheduler isolated from login, games and shutdown.
                    logging.getLogger(__name__).warning("新闻缓存暂不可用")
            try:
                await asyncio.wait_for(stop.wait(), timeout=60)
            except asyncio.TimeoutError:
                pass
