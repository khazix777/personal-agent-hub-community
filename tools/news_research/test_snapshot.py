"""Synthetic metadata only. No I/O outside the test directory or network."""
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import unittest

spec = spec_from_file_location("snapshot", Path(__file__).with_name("snapshot.py"))
snapshot = module_from_spec(spec)
spec.loader.exec_module(snapshot)
NOW = datetime(2026, 3, 30, 9, tzinfo=UTC)
URLS = ("https://techxplore.com/news/2026-03-example-ai.html", "https://news.mit.edu/2026/example",
        "https://www.gov.uk/government/news/sample")
utc = snapshot.probe.utc


def examples(now=NOW, failed=(), age=1):
    result = []
    for i, name in enumerate(snapshot.IDS):
        r = dict(source=name, checked=utc(now), http=503, status="http-error", bytes=0, elapsedMs=2)
        if i not in failed:
            row = snapshot.probe.metadata(name, dict(title=f"AI demo {i}", link=URLS[i],
                                          pubDate=utc(now - timedelta(days=age))), now)
            r.update(http=200, bytes=400, prefix=False, completeItems=1, validRecent=1, status="sample", sample=[row])
        result.append(r)
    return result


class Checks(unittest.TestCase):
    def test_provenance(self):
        edition = snapshot.refresh(examples(), NOW)
        raw = snapshot.encode(edition)
        digest = sha256(raw).hexdigest()
        self.assertEqual(snapshot.approved(raw, digest, NOW), edition)
        for data, sha in [(raw, "0"*64), (raw + b"\n", sha256(raw + b"\n").hexdigest())]:
            with self.assertRaises(ValueError):
                snapshot.approved(data, sha, NOW)
        for bad in (b'{"a":1,"a":1}', b'{"a":NaN}', b"x" * (snapshot.LIMIT+1)):
            with self.assertRaises(ValueError):
                snapshot.load(bad)

    def test_substitution(self):
        for field, value in [("source", "MIT News"), ("url", URLS[2]), ("title", "AI <alert>"),
                             ("title", "Off topic"), ("kind", "policy-update"), ("time", utc(NOW + timedelta(days=1))),
                             ("summary", "invented"), ("url", URLS[0] + "?x=y")]:
            records = examples()
            records[0]["sample"][0][field] = value
            with self.assertRaises(ValueError):
                snapshot.refresh(records, NOW)

    def test_failures(self):
        previous = snapshot.refresh(examples(), NOW)
        tomorrow = NOW + timedelta(days=1)
        fresh = snapshot.refresh(examples(tomorrow, [1]), tomorrow, previous)
        self.assertEqual(fresh["sources"][1], dict(id="mit", status="failed", success=utc(NOW)))
        self.assertEqual(fresh["items"][-1], previous["items"][1])
        later = NOW + timedelta(days=31)
        self.assertEqual(len(snapshot.refresh(examples(later, [1]), later, previous)["items"]), 2)
        for batch in [examples(), examples(tomorrow, range(3)), examples(tomorrow)[:2]]:
            with self.assertRaises(ValueError):
                snapshot.refresh(batch, tomorrow, previous)
        self.assertEqual(previous["checked"], utc(NOW))

    def test_empty_and_dedupe(self):
        results = examples()
        results[1]["sample"][0]["title"] = "Ai Demo 0!"
        results[2].update(status="no-eligible-sample", sample=[])
        edition = snapshot.refresh(results, NOW)
        self.assertEqual(len(edition["items"]), 1)
        self.assertEqual(edition["sources"][2]["status"], "empty")

    def test_intervals(self):
        for days in [-1, 2]:
            with self.assertRaises(ValueError):
                snapshot.refresh(examples(), NOW + timedelta(days=days))
        batch = examples()
        batch[1]["checked"] = utc(NOW - timedelta(minutes=3))
        with self.assertRaises(ValueError):
            snapshot.refresh(batch, NOW)


if __name__ == "__main__":
    unittest.main()
