"""Build the static bulletin from two fixed public inputs. No credentials, Git or file writes."""
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import re
import sys

spec = spec_from_file_location("snapshot", Path(__file__).with_name("snapshot.py"))
snap = module_from_spec(spec)
spec.loader.exec_module(snap)
require = snap.require
NAMES = ("MIT News", "GOV.UK")


def digest(value):
    return sha256(snap.encode(value)).hexdigest()


def select(previous, readings, now):
    """A new check time alone is never a new edition. Preserve short-prefix omissions."""
    snap.validate(previous, now)
    require(type(readings) is list and len(readings) == 2)
    stamps = [snap.stamp(r["checked"], now) for r in readings]
    when = max(stamps)
    require(when - min(stamps) <= timedelta(minutes=2) and now - min(stamps) <= timedelta(hours=24))
    require(min(stamps) > snap.stamp(previous["checked"], now))
    archive = previous["sources"][0]
    sources = [dict(id="techxplore", status="archive", success=archive["success"])]
    active = [i for i in previous["items"] if snap.stamp(i["time"], now) >= when - snap.DAYS]
    keep = [i for i in active if i["source"] == "TechXplore.com"]
    additions = []
    for name, r, stamp in zip(NAMES, readings, stamps):
        require(set(r) == {"source", "checked", "sample"} and r["source"] == name)
        require(type(r["sample"]) is list and 0 < len(r["sample"]) <= 3)
        rows = [snap.checked_item(name, item, stamp) for item in r["sample"]]
        require(len(snap.dedupe(rows)) == len(rows))
        sources.append(dict(id=snap.IDS[name], status="ok", success=r["checked"]))
        old = [i for i in active if i["source"] == name]
        for row in rows:
            original = next((i for i in old if i["url"].rstrip("/") == row["url"].rstrip("/")), None)
            if original:
                require(row["time"] != original["time"] or row["title"] == original["title"])
                if row["time"] <= original["time"]:
                    continue
            elif old and (row["time"] < old[0]["time"] or len(snap.dedupe(old + [row])) == len(old)):
                continue
            additions.append(row)
        keep.extend(snap.dedupe(old + [i for i in additions if i["source"] == name])[:3])
    items = snap.dedupe(keep)
    if not any(i in items for i in additions):
        return None
    # An old prefix or a cross-publisher duplicate cannot displace a newer lead.
    for name in NAMES:
        old = [i["time"] for i in active if i["source"] == name]
        new = [i["time"] for i in items if i["source"] == name]
        require(new and (not old or max(new) >= max(old)))
    result = dict(schema="news/1", checked=snap.probe.utc(when), sources=sources, items=items)
    checked = snap.for_build(snap.encode(result), digest(result), now)
    snap.encode(snap.public_view(checked, now))
    return checked


def build(previous, readings, now):
    edition = select(previous, readings, now)
    if edition is None:
        return {"state":"unchanged", "base":digest(previous)}
    return dict(schema="review/1", base=digest(previous), readings=readings, sha256=digest(edition))


def review(raw, expected, now):
    """Offline replay against the current pinned release. Verification is not legal approval."""
    record = snap.load(raw)
    require(re.fullmatch("[a-f0-9]{64}", expected) and set(record) == {"schema","base","readings","sha256"})
    require(raw == snap.encode(record) and record["schema"] == "review/1")
    previous = snap.bundled(now)
    require(record["base"] == digest(previous))
    edition = select(previous, record["readings"], now)
    require(edition is not None and digest(edition) == expected == record["sha256"])
    return snap.encode(edition)


def check():
    previous = snap.bundled(datetime.now(UTC))
    readings = []
    for name in NAMES:
        r = snap.probe.probe(name)
        require(r["source"] == name)
        # Print only fixed labels, counters and validated timestamps, never raw XML or exception text.
        status = r["http"] if type(r["http"]) is int else 0
        print(name, r["checked"], "HTTP", status, "bytes", r["bytes"], "ms", r["elapsedMs"],
              "eligible", len(r.get("sample", [])), file=sys.stderr)
        require(status == 200 and r["status"] in ("sample","no-eligible-sample"))
        require(0 < r["bytes"] <= snap.probe.LIMIT and 0 < r["completeItems"] <= 4096)
        sample = r["sample"]
        readings.append(dict(source=name, checked=r["checked"], sample=sample))
    if not all(r["sample"] for r in readings):
        return {"state":"insufficient", "base":digest(previous)}
    return build(previous, readings, datetime.now(UTC))


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--check"]:
            record = check()
            payload = snap.encode(record)
            if "sha256" in record:
                review(payload, record["sha256"], datetime.now(UTC))
                print("Candidate for review", record["sha256"], file=sys.stderr)
            else:
                print("No release:", record["state"], file=sys.stderr)
        elif len(sys.argv) == 3 and sys.argv[1] == "--review":
            payload = review(sys.stdin.buffer.read(snap.LIMIT + 1), sys.argv[2], datetime.now(UTC))
        else:
            raise ValueError()
        sys.stdout.buffer.write(payload)
    except (KeyError, TypeError, ValueError, IndexError, RecursionError, OverflowError, OSError):
        raise SystemExit("Edition check failed. Retain the last release and inspect source access.") from None
