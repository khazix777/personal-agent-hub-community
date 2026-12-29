"""Synthetic metadata, isolated verification, no real requests."""
from contextlib import redirect_stderr
from io import StringIO
from datetime import UTC, datetime, timedelta
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import unittest
from unittest.mock import patch

spec = spec_from_file_location("edition_build", Path(__file__).with_name("edition_build.py"))
build = module_from_spec(spec)
spec.loader.exec_module(build)
snap = build.snap
stamp = snap.probe.utc
now = datetime(2026, 12, 29, 1, tzinfo=UTC)
day = timedelta(days=1)
mit, gov = build.NAMES
urls = {mit:"https://news.mit.edu/2026/ai-", gov:"https://www.gov.uk/government/news/ai-"}
old = now - day


def row(name, key, age):
    return snap.probe.metadata(name, dict(title="AI test " + name + " " + key, link=urls[name] + key,
                                          pubDate=stamp(now - age*day)), now)


def initial():
    sources = [dict(id=i,status="ok",success=stamp(old)) for i in snap.IDS.values()]
    rows = [row(n, str(k), k) for k in (2,3,4) for n in build.NAMES]
    return dict(schema="news/1",checked=stamp(old),sources=sources,items=rows)


def batch():
    return [dict(source=n,checked=stamp(now),sample=[row(n,"2",2),row(n,"3",3)]) for n in build.NAMES]


class EditionBuild(unittest.TestCase):
    def test_noop_on_short_reordered_older_or_equal(self):
        data = batch()
        data[1]["sample"].reverse()
        for items in [[row(mit,"2",2)], [row(mit,"older",6)], [row(mit,"2",4)]]:
            data[0]["sample"] = items
            self.assertEqual(build.build(initial(),data,now),dict(state="unchanged",base=build.digest(initial())))

    def test_change_preserves_unseen_items_and_approved_archive(self):
        data, start = batch(), initial()
        archived = snap.probe.metadata("TechXplore.com",dict(title="AI history",
            link="https://techxplore.com/news/2026-12-history.html",pubDate=stamp(now-2*day)),old)
        start["items"] = snap.dedupe(start["items"]+[archived])
        data[1]["sample"] = [row(gov,"2",0)]
        edition = build.select(start,data,now)
        self.assertIn(archived,edition["items"])
        self.assertEqual(edition["sources"][0],dict(id="techxplore",status="archive",success=stamp(old)))
        self.assertEqual(edition["items"][0],row(gov,"2",0))
        self.assertIn(row(mit,"4",4),edition["items"])
        self.assertNotIn(row(gov,"2",2),edition["items"])
        self.assertEqual(len(edition["items"]),7)

    def test_no_forged_title_url_source_or_field(self):
        for patch_fields in [dict(source=gov),dict(title="AI <script>"),dict(title="AI ::error::"),
                             dict(title="AI \u202e x"),dict(title="AI javascript:x"),
                             dict(title="AI \n test"),dict(url=urls[mit]+"foo?x"),
                             dict(url="https://news.mit.edu.other/2026/a"),dict(body="html"),
                             dict(time=stamp(now+day)),dict(time=stamp(now-day*31))]:
            data = batch()
            data[0]["sample"] = [{**row(mit,"new",0),**patch_fields}]
            with self.assertRaises(ValueError):
                build.build(initial(),data,now)
        mixed = batch()
        mixed[0]["sample"][0]["title"] = "AI conflict"
        with self.assertRaises(ValueError):
            build.build(initial(),mixed,now)

    def test_review_binding_age_and_normal_rebuild(self):
        data = batch()
        data[1]["sample"] = [row(gov,"new",0)]
        record = build.build(initial(),data,now)
        sha = record["sha256"]
        with patch.object(snap,"bundled",return_value=initial()):
            canonical = snap.encode(record)
            raw = build.review(canonical,sha,now)
            for payload, key in [(canonical,"0"*64),(canonical+b" ",sha),
                (snap.encode({**record,"base":"a"*64}),sha),(b'{"a":1,"a":1}',sha)]:
                with self.assertRaises(ValueError):
                    build.review(payload,key,now)
            with self.assertRaises(ValueError):
                build.review(canonical,sha,now+day+timedelta(seconds=1))
        approved = snap.approved(raw,sha,now)
        with patch.object(snap,"bundled",return_value=approved):
            with self.assertRaises(ValueError):
                build.review(canonical,sha,now)
        projection = snap.public_view(snap.approved(raw,sha,now+2*day),now+2*day)
        self.assertEqual(projection["items"][0]["title"],row(gov,"new",0)["title"])
        self.assertEqual(projection["checked"],stamp(now))
        self.assertFalse(snap.public_view(approved,now+31*day)["items"])

    def test_fixed_probes_only_and_failure_is_closed(self):
        for code in (200,302,400,403,429,500):
            def result(name):
                return dict(source=name,http=code,bytes=300,elapsedMs=5,completeItems=1,
                            status="sample",checked=stamp(now),sample=[row(name,"2",2)])
            with redirect_stderr(StringIO()),patch.object(snap,"bundled",return_value=initial()),patch.object(
                    snap.probe,"probe",side_effect=result) as f,patch.object(build,"datetime") as clock:
                clock.now.return_value = now
                if code == 200:
                    self.assertEqual(build.check()["state"],"unchanged")
                    self.assertEqual([c.args[0] for c in f.call_args_list], [mit,gov])
                else:
                    with self.assertRaises(ValueError):
                        build.check()
                    self.assertEqual([c.args[0] for c in f.call_args_list], [mit])

    def test_time_order_and_bounds(self):
        for d in ["Tue, 30 Mar 2026 02:15:00 -0400", "2026-12-27T10:10:10+00:60",
                  "Sun, 27 Dec 2026 01:00:00 +1260"]:
            when = datetime(2026,3,31,tzinfo=UTC) if "Mar" in d else now
            with self.assertRaises(ValueError):
                snap.probe.metadata(mit,dict(title="AI test",link=urls[mit]+"x",pubDate=d),when)
        for d in (stamp(old),stamp(now+day),stamp(now-timedelta(minutes=3))):
            data = batch()
            data[0]["checked"] = d
            with self.assertRaises(ValueError):
                build.build(initial(),data,now)


if __name__ == "__main__":
    unittest.main()
