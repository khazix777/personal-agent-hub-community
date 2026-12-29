"""Validate small public metadata samples into a reviewable, static edition. Offline only."""
import argparse
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import re
import sys
import stat
import unicodedata

spec = spec_from_file_location("probe", Path(__file__).with_name("probe.py"))
probe = module_from_spec(spec)
spec.loader.exec_module(probe)
LIMIT = 24 * 1024
DAYS = timedelta(days=30)
IDS = {"TechXplore.com": "techxplore", "MIT News": "mit", "GOV.UK": "govuk"}


def require(ok):
    if not ok:
        raise ValueError("invalid metadata")


def unique(pairs):
    require(len(set(k for k, _ in pairs)) == len(pairs))
    return dict(pairs)


def load(data):
    require(0 < len(data) <= LIMIT)
    return json.loads(data.decode("utf-8"), object_pairs_hook=unique, parse_constant=probe.reject)


def encode(value):
    result = json.dumps(value, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode() + b"\n"
    require(len(result) <= LIMIT)
    return result


def stamp(value, now):
    require(isinstance(value, str) and len(value) == 20)
    when = datetime.fromisoformat(value)
    require(probe.utc(when) == value and when <= now)
    return when


def checked_item(name, row, checked):
    require(isinstance(row, dict) and all(isinstance(v, str) for v in row.values()))
    fields = dict(title=row["title"], link=row["url"], pubDate=row["time"])
    require(row == probe.metadata(name, fields, checked) and probe.AI.search(row["title"]))
    return row


def dedupe(items):
    urls, titles, result = set(), set(), []
    for item in sorted(items, key=lambda x: x["time"], reverse=True):
        title = "".join(c for c in unicodedata.normalize("NFKC", item["title"]).casefold() if c.isalnum())
        url = item["url"].removesuffix("/")
        if title in titles or url in urls:
            continue
        urls.add(url)
        titles.add(title)
        result.append(item)
    return result


def validate(edition, now):
    require(set(edition) == {"schema", "checked", "sources", "items"} and edition["schema"] == "news/1")
    checked = stamp(edition["checked"], now)
    sources = edition["sources"]
    require(type(sources) is list and len(sources) == len(IDS))
    available = {}
    for name, source in zip(IDS, sources):
        require(set(source) == {"id", "success", "status"} and source["id"] == IDS[name])
        require(source["status"] in ("ok", "failed", "empty") or
                (source["status"] == "archive" and name == "TechXplore.com"))
        if source["success"] is not None:
            available[name] = stamp(source["success"], checked)
        if source["status"] == "ok":
            require(name in available and checked - available[name] <= timedelta(minutes=2))
        elif source["status"] == "empty":
            require(source["success"] is None)
    items = edition["items"]
    require(type(items) is list and 0 < len(items) <= 3 * len(IDS))
    for row in items:
        checked_item(row["source"], row, available[row["source"]])
        require(stamp(row["time"], checked) >= checked - DAYS)
    require(dedupe(items) == items)
    require(any(s["status"] == "ok" and any(IDS[i["source"]] == s["id"] for i in items) for s in sources))
    for name in IDS:
        require(sum(i["source"] == name for i in items) <= 3)
    return edition


def refresh(results, now, previous=None):
    """Never relabel an old item as newly fetched. No new sample means no new edition."""
    if previous is not None:
        validate(previous, now)
    require(len(results) == len(IDS) and {r["source"] for r in results} == set(IDS))
    checked = max(stamp(r["checked"], now) for r in results)
    require(now - checked <= timedelta(hours=24))
    if previous:
        require(min(r["checked"] for r in results) > previous["checked"])
    sources, items = [], []
    for index, (name, ident) in enumerate(IDS.items()):
        r = next(r for r in results if r["source"] == name)
        reading = stamp(r["checked"], checked)
        require(checked - reading <= timedelta(minutes=2))
        state, success = "failed", None
        base = {"source", "checked", "http", "status", "bytes", "elapsedMs"}
        require(base <= r.keys() and type(r["bytes"]) is int and 0 <= r["bytes"] <= probe.LIMIT)
        require(type(r["elapsedMs"]) is int and 0 <= r["elapsedMs"] <= 30000)
        if r["status"] in ("sample", "no-eligible-sample"):
            require(set(r) == base | {"prefix", "validRecent", "completeItems", "sample"})
            require(r["http"] == 200 and r["bytes"] and r["prefix"] is (r["bytes"] == probe.LIMIT))
            require(type(r["sample"]) is list and len(r["sample"]) <= 3)
            require(type(r["completeItems"]) is int and type(r["validRecent"]) is int)
            require(len(r["sample"]) <= r["validRecent"] <= r["completeItems"] <= 4096)
            require(bool(r["sample"]) == (r["status"] == "sample"))
            if r["sample"]:
                state, success = "ok", r["checked"]
                items.extend(checked_item(name, row, reading) for row in r["sample"])
            elif r["validRecent"]:
                state = "empty"
        else:
            require(r["status"] in ("http-error", "rejected-xml", "transport-error", "unsupported-response",
                                    "proxy-connect-403", "connection-error"))
            require(set(r) in (base, base | {"prefix"}))
        if state == "failed" and previous:
            success = previous["sources"][index]["success"]
            items.extend(i for i in previous["items"] if i["source"] == name)
        sources.append(dict(id=ident, status=state, success=success))
    current = dedupe(i for i in items if stamp(i["time"], checked) >= checked - DAYS)
    return validate(dict(schema="news/1", checked=probe.utc(checked), sources=sources, items=current), now)


def approved(raw, digest, now):
    require(re.fullmatch("[a-f0-9]{64}", digest) and sha256(raw).hexdigest() == digest)
    edition = validate(load(raw), now)
    require(raw == encode(edition))
    return edition


def for_build(raw, digest, now):
    edition = approved(raw, digest, now)
    require(now - stamp(edition["checked"], now) <= timedelta(hours=24))
    ok = {s["id"] for s in edition["sources"] if s["status"] == "ok"}
    visible = [i for i in edition["items"] if IDS[i["source"]] in ok and stamp(i["time"], now) >= now - DAYS]
    require(any(stamp(i["time"], now) >= now - timedelta(days=7) for i in visible))
    require(len(set(i["source"] for i in visible)) >= 2)
    return edition


def public_view(edition, now):
    checked = edition["checked"]
    items = [dict(source=IDS[i["source"]], title=i["title"], url=i["url"], time=i["time"])
             for i in edition["items"] if stamp(i["time"], now) >= now - DAYS]
    day = (stamp(checked, now) + timedelta(hours=9)).date().isoformat()
    return dict(enabled=True, mode="snapshot", day=day, checked=checked, sources=edition["sources"], items=items)


def read_previous(path):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= LIMIT)
    require(path.resolve(strict=True) == path.absolute())
    with path.open("rb") as stream:
        return stream.read(LIMIT + 1)


# Reviewed release input only. Preserve its check time even on an unrelated rebuild.
RELEASE_SHA256 = read_previous(Path(__file__).resolve().with_name("edition.sha256")).decode("ascii").strip()


def bundled(now):
    raw = read_previous(Path(__file__).resolve().with_name("edition.json"))
    return approved(raw.replace(b"\r\n", b"\n"), RELEASE_SHA256, now)


def main():
    parser = argparse.ArgumentParser()
    actions = parser.add_mutually_exclusive_group(required=True)
    actions.add_argument("--prepare", action="store_true")
    actions.add_argument("--release-view", action="store_true")
    actions.add_argument("--verify", metavar="SHA256")
    actions.add_argument("--public-view", metavar="SHA256")
    parser.add_argument("--previous", nargs=2, metavar=("FILE", "SHA256"))
    args = parser.parse_args()
    now = datetime.now(UTC)
    if args.release_view:
        require(not args.previous)
        sys.stdout.buffer.write(encode(public_view(bundled(now), now)))
        return
    data = sys.stdin.buffer.read(LIMIT + 1)
    require(0 < len(data) <= LIMIT)
    if args.prepare:
        old = None
        if args.previous:
            old = approved(read_previous(Path(args.previous[0])), args.previous[1], now)
        edition = refresh([load(line) for line in data.splitlines()], now, old)
    else:
        require(not args.previous)
        edition = for_build(data, args.verify or args.public_view, now)
        if args.public_view:
            edition = public_view(edition, now)
    result = encode(edition)
    print("SHA256", sha256(result).hexdigest(), file=sys.stderr)
    sys.stdout.buffer.write(result)


if __name__ == "__main__":
    try:
        main()
    except (KeyError, TypeError, ValueError, RecursionError, OverflowError, OSError):
        raise SystemExit("No reviewed, valid edition. Preserve the last good snapshot.") from None
