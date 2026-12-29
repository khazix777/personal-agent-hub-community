"""One-shot, read-only compatibility check for a future news metadata adapter."""
from datetime import UTC, datetime, timedelta
from email.utils import parsedate_to_datetime
from http.client import HTTPException
import json
import re
import signal
import sys
from time import monotonic
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.parsers import expat

LIMIT = 96 * 1024
SOURCES = {
    "NIST": ("https://www.nist.gov/news-events/news/rss.xml",
             r"https://www\.nist\.gov/news-events/news/[0-9]{4}/[0-9]{2}/[A-Za-z0-9_-]+/?"),
    "NSF": ("https://www.nsf.gov/rss/rss_www_news.xml",
            r"https://www\.nsf\.gov/news/[A-Za-z0-9_-]+/?"),
    "arXiv cs.AI": ("https://rss.arxiv.org/rss/cs.AI",
                    r"https://arxiv\.org/abs/[0-9]{4}\.[0-9]{4,5}(?:v[1-9][0-9]*)?"),
}
AI = re.compile(r"\b(?:ai|genai|artificial intelligence|machine learning|neural networks?|"
                r"large language models?|llms?|deep learning)\b", re.I | re.ASCII)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def reject(*_):
    raise ValueError("invalid feed")


def utc(value):
    return value.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def metadata(source, item, now):
    """No guessed dates, redirects, markup, descriptions or links to third parties."""
    title = " ".join(item["title"].split())
    url = item["link"].strip()
    date = item["pubDate"].strip()
    if (not 1 <= len(title) <= 220 or len(url) > 370 or len(date) > 60
            or any(unicodedata.category(c).startswith("C") for c in title)
            or re.search(r"[<>]|::|©|\$\{\{|&(?:#\w+|[a-z]+);", title, re.I)
            or not re.fullmatch(SOURCES[source][1], url)):
        reject()
    if re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)", date):
        when = datetime.fromisoformat(date)
    else:
        if not re.fullmatch(r"(?:[A-Za-z]{3}, )?\d{1,2} [A-Za-z]{3} \d{4} \d\d:\d\d:\d\d (?:[+-]\d{4}|UTC|GMT)", date):
            reject()
        when = parsedate_to_datetime(date)
    if when.tzinfo is None or when > now or when < now - timedelta(days=30):
        reject()
    research = source == "arXiv cs.AI"
    return {"source": source, "title": title, "url": url, "time": utc(when),
            "kind": "preprint-announcement" if research else "agency-news"}


def parse(source, data, now, prefix=False):
    """Retain fields from complete items only. Limit work even with adversarial XML."""
    if len(data) > LIMIT:
        reject()
    parser = expat.ParserCreate("UTF-8")
    def encoding(_version, codec, _standalone):
        if codec and codec.lower() != "utf-8":
            reject()

    parser.XmlDeclHandler = encoding
    parser.StartDoctypeDeclHandler = parser.EntityDeclHandler = reject
    parser.ExternalEntityRefHandler = parser.SkippedEntityHandler = reject
    stack, fields, rows = [], {}, []
    key = None
    tags = total = valid = 0
    duplicate = False
    channel = False

    def start(name, attrs):
        nonlocal tags, key, duplicate, channel
        tags += 1
        if tags > 4096 or len(stack) >= 20 or key or (not stack and name != "rss"):
            reject()
        stack.append(name)
        if stack == ["rss"] and attrs.get("version") != "2.0":
            reject()
        if stack == ["rss", "channel"]:
            if channel:
                reject()
            channel = True
        if stack == ["rss", "channel", "item"]:
            fields.clear()
            duplicate = False
        if len(stack) == 4 and stack[:3] == ["rss", "channel", "item"]:
            if name in ("title", "link", "pubDate", "dc:date"):
                key = "pubDate" if name == "dc:date" else name
                duplicate |= key in fields
                fields[key] = ""

    def text(value):
        if key:
            if len(fields[key]) + len(value) > 1024:
                reject()
            fields[key] += value

    def end(_name):
        nonlocal key, total, valid
        if stack == ["rss", "channel", "item"]:
            total += 1
            if not duplicate:
                try:
                    row = metadata(source, fields, now)
                except (KeyError, ValueError, OverflowError, TypeError):
                    pass
                else:
                    valid += 1
                    if (source == "arXiv cs.AI" or AI.search(row["title"])) and not rows:
                        rows.append(row)
        key = None
        stack.pop()

    parser.StartElementHandler, parser.EndElementHandler, parser.CharacterDataHandler = start, end, text
    parser.Parse(data, not prefix)
    if not channel:
        reject()
    return {"completeItems": total, "validRecent": valid, "sample": rows}


def probe(source):
    now, started = datetime.now(UTC), monotonic()
    out = {"source": source, "checked": utc(now), "http": None, "bytes": 0, "status": "unavailable"}

    def timeout(*_):
        raise TimeoutError

    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(12)
    try:
        req = Request(SOURCES[source][0], headers={
            "User-Agent": "CommunityNewsFeedCheck/1.0 (one-time RSS compatibility test)",
            "Accept": "application/rss+xml, application/xml, text/xml",
            "Accept-Encoding": "identity",
        })
        with build_opener(NoRedirect).open(req, timeout=6) as response:
            out["http"] = response.status
            if (response.status != 200 or response.headers.get_content_type() not in
                    ("application/rss+xml", "application/xml", "text/xml")
                    or response.headers.get("Content-Encoding", "identity").lower() != "identity"
                    or response.headers.get_content_charset("utf-8") != "utf-8"):
                out["status"] = "unsupported-response"
                return out
            data = response.read(LIMIT)
            out["bytes"] = len(data)
            out["prefix"] = len(data) == LIMIT
            out.update(parse(source, data, now, out["prefix"]))
            out["status"] = "sample" if out["sample"] else "no-eligible-sample"
    except HTTPError as exc:
        out.update(http=exc.code, status="http-error")
        exc.close()
    except URLError as exc:
        out["status"] = "proxy-connect-403" if "Tunnel connection failed: 403" in str(exc.reason) else "connection-error"
    except (ValueError, expat.ExpatError, UnicodeError):
        out["status"] = "rejected-xml"
    except (OSError, EOFError, HTTPException):
        out["status"] = "transport-error"
    finally:
        signal.alarm(0)
        out["elapsedMs"] = round((monotonic() - started) * 1000)
    return out


if __name__ == "__main__":
    if sys.argv[1:] != ["--check-public-feeds"]:
        raise SystemExit("Use --check-public-feeds for one request per approved source")
    results = [probe(name) for name in SOURCES]
    for result in results:
        print(json.dumps(result, ensure_ascii=True, separators=(",", ":")), flush=True)
    if not any(r["status"] == "sample" for r in results):
        raise SystemExit("No eligible recent metadata. Do not publish a snapshot.")
