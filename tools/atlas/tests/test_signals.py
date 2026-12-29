"""Offline contract tests for signal projection and deliberately uncertain links."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import patch

if __package__:
    from . import test_scan
else:
    import test_scan


def api_edges(report):
    nodes = {node["id"]: node for node in report["nodes"]}
    return {(nodes[e["source"]]["name"], nodes[e["target"]]["name"], e["line"]):
            (e["kind"], e["confidence"]) for e in report["edges"] if e.get("via") == "api"}


def signals(report):
    return {node["name"]: node.get("signals", []) for node in report["nodes"]}


@unittest.skipUnless(sys.platform.startswith("linux"), "Scanner targets WSL / Linux")
class Signals(unittest.TestCase):
    def setUp(self):
        self.case = test_scan.Scanner()
        self.addCleanup(self.case.doCleanups)
        self.case.setUp()

    def test_endpoint_links_require_unique_verb_and_path_current_lines_only(self):
        self.case.file("app.py", """from fastapi import APIRouter
router = APIRouter()
@router.get('/api/books')
def show():
    return os.getenv('PAGE_LENGTH')
@router.post('/api/books')
async def create():
    return True
""")
        self.case.file("client.ts", """function view() { return fetch('/api/books') }
function publish() { return fetch('/api/books', {method: "POST"}) }
function viewOther() { return fetch('/api/other') }
""")
        self.case.file("tests/test_app.py", """def test_book(actor):
    uri = '/api/books'
    assert actor.get(uri).status_code == 200
def test_post(client):
    assert client.post('/api/books').status_code == 200
def test_shadow(client):
    url = '/api/books'
    url = choose()
    client.get(url)
""")
        self.case.commit()
        report = self.case.cli("--include", ".", "--task", "Review GET /api/books")
        key = "a" + hashlib.sha256(b"GET /api/books").hexdigest()[:24]
        self.assertEqual(report["task"], "Review GET @" + key)
        self.assertNotIn("/api/books", json.dumps(report))
        data = signals(report)
        self.assertEqual(data["show"], [
            dict(kind="route", line=3, method="GET", key=key, binding="literal"),
            dict(kind="env", line=5, name="PAGE_LENGTH")
        ])
        self.assertEqual(data["test_book"], [
            dict(kind="test", line=3, method="GET", key=key, binding="variable")
        ])
        self.assertNotEqual(data["create"][0]["key"], key)
        self.assertEqual(api_edges(report), {
            ("view", "show", 1): ("reference", "inferred"),
            ("publish", "create", 2): ("reference", "inferred"),
            ("test_book", "show", 3): ("reference", "inferred"),
            ("test_post", "create", 5): ("reference", "inferred")
        })
        for node in report["nodes"]:
            for signal in node.get("signals", []):
                self.assertTrue(any(part["line"] <= signal["line"] <= part["end"]
                                    for part in [node["after"], *node.get("afterMore", [])]))
        self.case.file("app.py", """from fastapi import APIRouter
router = APIRouter()
@router.get('/api/renamed')
def show(): return None
""")
        newer = self.case.cli("--include", ".", "--base", "HEAD")
        self.assertFalse(api_edges(newer))
        self.assertFalse(signals(newer)["create"])

    def test_duplicates_prefixes_wrappers_dynamic_expressions_and_comments_do_not_link(self):
        self.case.file("app.py", """from fastapi import FastAPI, APIRouter
server = FastAPI()
nested = APIRouter(prefix='/api/v2')
@server.get('/api/duplicates')
def one(): pass
@server.get('/api/duplicates')
def two(): pass
@server.get('/api/items')
def three(): pass
@nested.get('/api/nested')
def four(): pass
""")
        self.case.file("client.js", """// fetch('/api/items')
const notCode = "fetch('/api/items')"
function conflict() { return fetch('/api/duplicates') }
function opaque() { return fetch('/api/items', {method: pick()}) }
function out() { return fetch('/api/nested') }
function dynamic() { return fetch(path) }
function merged() { return fetch('/api/items', {method:'GET', ...opts}) }
function fake() { return fetch('/api/items' + suffix) }
""")
        self.case.file("Screen.vue", """<template><p>fetch('/api/items')</p></template>
<script setup lang="ts">
const response = await api('/api/items', {signal: x})
</script>
""")
        self.case.commit()
        report = self.case.cli("--include", ".")
        self.assertFalse(api_edges(report))
        self.assertNotIn("/api/", json.dumps(report))
        data = signals(report)
        self.assertEqual(data["client.js"], [])
        self.assertEqual(data["dynamic"], [dict(kind="unknown", line=6)])
        self.assertEqual(data["opaque"][0]["method"], "UNKNOWN")
        self.assertEqual(data["Screen.vue"][0]["method"], "UNKNOWN")
        self.assertEqual(data["Screen.vue"][0]["line"], 3)
        self.assertEqual(len(data["Screen.vue"]), 1)
        self.assertEqual(next(n for n in report["nodes"] if n["name"] == "Screen.vue")["parser"], "unparsed")
        self.assertGreater(report["stats"]["unresolved"], 0)

    def test_env_names_no_host_values_defaults_credentials_or_assignments(self):
        self.case.env["OUTPUT_MODE"] = "DO_NOT_SHOW"
        self.case.file(".env", "OUTPUT_MODE=DO_NOT_SHOW")
        self.case.file("service.py", """import os
def mode():
    return os.getenv("OUTPUT_MODE", "DO_NOT_SHOW")
def read_cache():
    return os.environ.get("CACHE_MODE")
def flag():
    return os.environ["VERBOSE"]
def filtered():
    return os.getenv("AUTH_TOKEN")
""")
        self.case.file("options.ts", """// process.env.PHANTOM
const mode = process.env.npm_execpath
const label = import.meta.env.VITE_LABEL ?? "DO_NOT_SHOW"
const fmt = process.env['FMT']
const hidden = process.env.DATABASE_URL
""")
        self.case.file("bad.js", "process.env.MODE = 'DO_NOT_SHOW'")
        self.case.file("write.py", "os.environ['MODE'] = 'DO_NOT_SHOW'")
        self.case.file("secret.py", "os.putenv('MODE', 'DO_NOT_SHOW')")
        self.case.file("complex.py", "x = os.getenv('MODE', choose('DO_NOT_SHOW'))")
        self.case.commit()
        report = self.case.cli("--include", ".")
        names = {s["name"] for group in signals(report).values() for s in group if s["kind"] == "env"}
        self.assertEqual(names, {"OUTPUT_MODE", "CACHE_MODE", "VERBOSE", "npm_execpath", "VITE_LABEL", "FMT"})
        for private in ("DO_NOT_SHOW", "AUTH_TOKEN", "DATABASE_URL"):
            self.assertNotIn(private, json.dumps(report))
        self.assertEqual(report["stats"]["files"], 2)

    def test_task_cannot_pass_queries_secrets_or_unrelated_absolute_paths(self):
        self.case.file("safe.py", "x = 1")
        self.case.commit()
        for task in ("POST /api/orders?mode=x", "GET /mnt/user/file", "GET /api/tokens",
                     "process.env.COLOR = 'FORBIDDEN'", "os.getenv('MODE', 'FORBIDDEN')",
                     "GET /api/orders token=FORBIDDEN", "GET /api/orders/../etc"):
            self.case.cli("--include", ".", "--task", task, reject=True)

    def test_han_task_boundaries_match_the_browser_without_accepting_longer_verbs(self):
        self.case.file("ui.js", "function lookup() { return fetch('/api/foo') }")
        self.case.commit()
        report = self.case.cli("--include", ".", "--task", "查GET /api/foo？")
        key = signals(report)["lookup"][0]["key"]
        self.assertEqual(report["task"], "查GET @" + key + "？")
        for task in ("FORGET /api/foo？", "x.GET /api/foo", "查GET /api/foo?query=FORBIDDEN"):
            self.case.cli("--include", ".", "--task", task, reject=True)

    def test_wrapped_defaults_and_computed_container_access_cannot_expose_literals(self):
        self.case.file("read.py", "def opt(): return ((os.getenv('MODE'))) or 'FORBIDDEN'")
        self.case.file("read.js", "function mode() { return (process.env.MODE) || 'FORBIDDEN' }")
        self.case.file("cast.js", "function cast() { return String(process.env.MODE) ?? 'FORBIDDEN' }")
        self.case.file("dynamic.py", "x = (os.environ[dynamic]) or 'FORBIDDEN'")
        for i, text in enumerate([
                "const a = process['env'].MODE || 'FORBIDDEN'",
                "process [ \"env\" ][key] = 'FORBIDDEN'",
                "const name = process?.['env'].NAME ?? 'FORBIDDEN'",
                "import.meta['env'].MODE = 'FORBIDDEN'",
                "(process.env.MODE) ??= 'FORBIDDEN'",
                "const x = (process.env.MODE) ?? choose('FORBIDDEN')"]):
            self.case.file(f"complex{i}.ts", text)
        self.case.commit()
        report = self.case.cli("--include", ".")
        self.assertNotIn("FORBIDDEN", json.dumps(report))
        self.assertEqual(report["stats"]["files"], 3)
        for name in ("opt", "mode", "cast"):
            self.assertEqual(signals(report)[name], [dict(kind="env", name="MODE", line=1)])
            node = next(n for n in report["nodes"] if n["name"] == name)
            self.assertIn("[default]", node["after"]["code"])

    def test_output_uses_pinned_folder_even_if_renamed_during_create(self):
        write = runpy.run_path(str(test_scan.CLI))["write"]
        parent = self.case.root.parent
        folder = parent / "reports"
        original = parent / "original"
        folder.mkdir()
        real_open = os.open

        def swap_directory(path, flags, *args, **kwargs):
            if flags & os.O_CREAT:
                folder.rename(original)
                folder.symlink_to(self.case.root, target_is_directory=True)
            return real_open(path, flags, *args, **kwargs)

        with (patch.dict(os.environ, TMPDIR=str(folder)),
              patch.object(Path, "cwd", return_value=self.case.root),
              patch.object(os, "open", side_effect=swap_directory)):
            write({"safe": True}, folder / "scan.json")
        self.assertFalse((self.case.root / "scan.json").exists())
        self.assertEqual(json.loads((original / "scan.json").read_text()), {"safe": True})
        self.case.file("sample.py", "def ready(): pass")
        self.case.commit()
        self.case.env["TMPDIR"] = str(folder)
        self.case.cli("--include", ".", output=folder / "second.json", reject=True)
        self.assertFalse((self.case.root / "second.json").exists())

    def test_opaque_reads_are_unknown_and_unsafe_fallbacks_cannot_cross_a_diff(self):
        self.case.file("dynamic.py", "def get_flag(key): return os.getenv(key)")
        self.case.file("flags.ts", "function getMode(key) { return process.env[key] }")
        former = self.case.file("former.py", "old = os.getenv('MODE', select('FORBIDDEN'))")
        for i, code in enumerate([
            "os.environ[key] = 'FORBIDDEN'", "os.getenv(key, 'FORBIDDEN')",
            "x = os.getenv('A') or 'safe' + 'FORBIDDEN'",
            "os.environ.setdefault('MODE', 'FORBIDDEN')", "os.putenv('MODE', 'FORBIDDEN')"
        ]):
            self.case.file(f"unsafe{i}.py", code)
        for i, code in enumerate([
            "process.env.STAGE ||= 'FORBIDDEN'", "process.env.SAMPLE ?? load('FORBIDDEN')",
            "process.env[mode] = 'FORBIDDEN'", "process.env.MODE ? 1 : 'FORBIDDEN'",
            "const {MODE = 'FORBIDDEN'} = process.env", "process?.env.MODE || 'FORBIDDEN'",
            "Object.assign(process.env, { STAGE: 'FORBIDDEN' })",
            "process.env.STAGE || 'safe' + 'FORBIDDEN'"
        ]):
            self.case.file(f"unsafe{i}.js", code)
        base = self.case.commit()
        former.write_text("new = os.getenv('MODE')")
        self.case.commit()
        report = self.case.cli("--include", ".", "--base", base, "--ref", "HEAD")
        data = signals(report)
        self.assertEqual(report["stats"]["files"], 2)
        self.assertEqual(data["get_flag"], [dict(kind="unknown", line=1)])
        self.assertEqual(data["getMode"], [dict(kind="unknown", line=1)])
        self.assertNotIn("FORBIDDEN", json.dumps(report))

    def test_limited_evidence_cannot_leave_dangling_links(self):
        self.case.file("app.py", "from fastapi import FastAPI\napp = FastAPI()\n"
                       "@app.get('/api/page')\ndef show(): return None")
        self.case.file("ui.js", "export function many() {\n" + "  fetch('/api/page')\n"*50 + "}\n")
        self.case.commit()
        report = self.case.cli("--include", ".")
        self.assertTrue(report["stats"]["truncated"])
        self.assertEqual(len(signals(report)["many"]), 32)
        self.assertEqual(len(api_edges(report)), 32)
