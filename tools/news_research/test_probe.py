"""Run with python3 -I -B -S tools/news_research/test_probe.py. No external I/O."""
from datetime import UTC, datetime
from email.message import Message
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import unittest
from unittest.mock import patch

spec = spec_from_file_location("probe", Path(__file__).with_name("probe.py"))
probe = module_from_spec(spec)
spec.loader.exec_module(probe)
NOW = datetime(2026, 3, 30, 9, tzinfo=UTC)
STAMP = "Mon, 30 Mar 2026 02:15:00 -0400"
START = '<rss version="2.0"><channel>'
END = '</channel></rss>'
LINK = 'https://www.nist.gov/news-events/news/2026/03/sample'


def item(title="AI &amp; data", url=LINK, date=STAMP):
    return (f'<item><title>{title}</title><link>{url}</link><pubDate>{date}</pubDate>'
            '<description><![CDATA[Do not include this private body]]></description></item>')


def parse(items, name="NIST"):
    return probe.parse(name, (START + items + END).encode(), NOW)


class ProbeTests(unittest.TestCase):
    def test_valid(self):
        parsed = parse(item("Unrelated") + item() + item("Research on AI"))
        self.assertEqual(parsed["validRecent"], 3)
        self.assertEqual(parsed["sample"], [dict(source="NIST", title="AI & data",
                                              url=LINK, kind="agency-news", time="2026-03-30T06:15:00Z")])
        self.assertEqual(parse(item("Other news"))["sample"], [])

    def test_item_type_and_time(self):
        paper = item("Synthetic paper", "https://arxiv.org/abs/2603.12345v2")
        self.assertEqual(parse(paper, "arXiv cs.AI")["sample"][0]["kind"], "preprint-announcement")
        self.assertEqual(parse(paper)["sample"], [])
        record = item("Machine learning", "https://www.nsf.gov/news/example", "2026-03-30T00:00:00Z")
        self.assertEqual(parse(record, "NSF")["sample"][0]["source"], "NSF")

    def test_bad_fields(self):
        for value in ["AI ::error::", "AI ##[warning]", "AI &lt;script&gt;", "X" * 230, "AI\u202estatus"]:
            self.assertEqual(parse(item(value))["sample"], [])
        for url in [LINK + '?q=1', LINK + '/../other', LINK.replace(".gov/", ".gov.example/")]:
            self.assertEqual(parse(item(url=url))["sample"], [])
        for date in ["", "tomorrow", STAMP[:-6], STAMP.replace("2026", "2027"), STAMP.replace("2026", "2023")]:
            self.assertEqual(parse(item(date=date))["sample"], [])
        self.assertEqual(parse(item().replace("<item>", "<item><title>another</title>"))["sample"], [])

    def test_unsafe_xml(self):
        for data in ['<!DOCTYPE rss>' + START + END, "<rss/>", START + '<a>'*30,
                     START + '<meta/>'*5000 + END, '<?xml version="1.0" encoding="UTF-16"?>' + START + END]:
            with self.assertRaises(ValueError):
                probe.parse("NIST", data.encode(), NOW)
        with self.assertRaises(ValueError):
            probe.parse("NIST", b"x" * (probe.LIMIT + 1), NOW)

    def test_incomplete_item(self):
        data = (START + item() + item()[:-9]).encode()
        parsed = probe.parse("NIST", data, NOW, prefix=True)
        self.assertEqual(parsed["completeItems"], 1)
        with self.assertRaises(probe.expat.ExpatError):
            probe.parse("NIST", data, NOW)

    def test_specialist(self):
        url = "https://news.mit.edu/2026/example"
        self.assertEqual(parse(item("Synthetic study", url), "MIT News")["sample"], [])
        rows = parse(item("Synthetic study on AI", url) * 5 + item(url=url + "-2"), "MIT News")["sample"]
        self.assertEqual([r["url"] for r in rows], [url, url + "-2"])
        self.assertEqual(rows[0]["kind"], "research-news")
        self.assertEqual(parse(item(url=url.replace("https:", "http:")), "MIT News")["sample"], [])

    def test_news_index(self):
        url = "https://techxplore.com/news/2026-03-example-ai.html"
        title = "AI in new devices — a demo"
        date = "Mon, 30 Mar 2026 02:15:00 EDT"
        rows = parse(item(title, url, date), "TechXplore.com")["sample"]
        self.assertEqual(rows, [dict(source="TechXplore.com", title=title, url=url,
                                     time="2026-03-30T06:15:00Z", kind="technology-news")])
        for link in [url.upper(), url + "?abc", url.replace("news", "partners")]:
            self.assertFalse(parse(item(title, link), "TechXplore.com")["sample"])

    def test_atom(self):
        data = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry>
        <title>AI project</title><link href="/government/news/sample" rel="alternate"/>
        <link href="https://www.gov.uk/other" rel="self"/>
        <updated>2026-03-30T07:15:00.000+01:00</updated><published>2025-09-10T00:00:00Z</published>
        <content>unrelated</content></entry></feed>"""
        def read(xml):
            return probe.parse("GOV.UK", xml, NOW)["sample"]
        self.assertEqual(read(data), [dict(source="GOV.UK", title="AI project", kind="policy-update",
                                           url="https://www.gov.uk/government/news/sample", time="2026-03-30T06:15:00Z")])
        for old, new in [(b"AI project", b"Other"), (b"/government/", b"//government/"),
                         (b"/government/", b"https://invalid.example/government/"),
                         (b"updated", b"ignored"), (b"self", b"alternate")]:
            self.assertEqual(read(data.replace(old, new)), [])
        with self.assertRaises(ValueError):
            read(data.replace(b"2005/Atom", b"2005/other"))

    def test_single_request(self):
        with patch.object(probe, "build_opener") as opener:
            response = opener.return_value.open.return_value.__enter__.return_value
            response.status = 200
            response.headers = Message()
            response.headers["Content-Type"] = "application/rss+xml"
            response.read.return_value = (START + END).encode()
            self.assertEqual(probe.probe("NIST")["status"], "no-eligible-sample")
            opener.return_value.open.assert_called_once()
            req = opener.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url, probe.SOURCES["NIST"][0])
            self.assertEqual(set(map(str.lower, req.headers)), {"user-agent","accept","accept-encoding"})
            response.read.assert_called_once_with(probe.LIMIT)
            self.assertIsNone(probe.NoRedirect().redirect_request())


if __name__ == "__main__":
    unittest.main()
