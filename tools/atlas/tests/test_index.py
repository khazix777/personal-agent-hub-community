"""Opt-in index CLI, isolated synthetic Git project and no external processes except Git."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import stat
import subprocess
import sys
from unittest.mock import patch
import unittest

if __package__:
    from . import test_scan
else:
    import test_scan

CLI = test_scan.CLI.with_name("index.py")


@unittest.skipUnless(sys.platform.startswith("linux"), "Scanner targets WSL / Linux")
class IndexTests(unittest.TestCase):
    def setUp(self):
        self.case = test_scan.Scanner()
        self.addCleanup(self.case.doCleanups)
        self.case.setUp()
        self.root = self.case.root
        self.tmp = self.root.parent
        self.cache = self.tmp / "atlas-private"
        self.number = 0

    def run_index(self, task="send_row", scope=".", *, ref="HEAD", base=None,
                  cache=None, output=None, reject=False, limit=32):
        self.number += 1
        dest = output or self.tmp / f"local-{self.number}.json"
        args = [sys.executable, "-I", "-S", CLI, "--include", scope, "--ref", ref, "--task", task,
                "--cache", cache or self.cache, "--out", dest, "--limit", str(limit)]
        if base is not None:
            args += ["--base", base]
        result = subprocess.run(args, cwd=self.root, env=self.case.env, capture_output=True,
                                text=True, timeout=20)
        self.assertNotIn(str(self.root), result.stdout + result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        if reject:
            self.assertNotEqual(result.returncode, 0)
            if not output:
                self.assertFalse(dest.exists())
            return
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(stat.S_IMODE(dest.stat().st_mode), 0o600)
        graph = dest.read_text()
        self.assertNotIn(str(self.root), graph)
        return json.loads(graph)

    def test_cold_hot_requery_modify_rename_delete_stable_id_and_no_source_cache(self):
        row = self.case.file("z/report.py", "def send_row():\n    return 'row text'\n")
        other = self.case.file("cards.py", "def display_cards(): pass\n")
        self.case.commit()
        original = self.run_index()
        self.assertEqual(original["index"], dict(version="atlas-index/1", tracked=2,
                          indexed=2, matched=1, reused=0, read=2, limited=False))
        self.assertEqual(self.run_index("display_cards")["index"]["reused"], 2)
        for path in self.cache.iterdir():
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            raw = path.read_bytes()
            for text in (b"send_row", b"row text", b"cards.py", b"display_cards"):
                self.assertNotIn(text, raw)
        # Only commits are indexed. A worktree edit must not change a hit.
        row.write_text("def send_row():\n    return 2\n")
        hot = self.run_index()
        self.assertEqual(hot["nodes"], original["nodes"])
        self.case.commit()
        edited = self.run_index()
        self.assertEqual(edited["index"]["read"], 1)
        self.assertEqual(edited["index"]["reused"], 1)
        self.assertEqual(edited["nodes"][-1]["stable"], original["nodes"][-1]["stable"])
        self.assertNotEqual(edited["nodes"][-1]["after"], original["nodes"][-1]["after"])
        # Change ordering so n* IDs shift while the surviving symbol remains stable.
        other.rename(self.root / "aaa.py")
        self.case.commit()
        renamed = self.run_index("display_cards send_row")
        self.assertEqual(renamed["index"]["reused"], 1)
        self.assertEqual(renamed["nodes"][-1]["stable"], original["nodes"][-1]["stable"])
        self.assertNotEqual(renamed["nodes"][-1]["id"], original["nodes"][-1]["id"])
        self.assertNotIn("cards.py", json.dumps(renamed))
        row.unlink()
        self.case.commit()
        self.run_index(reject=True)
        gone = self.run_index("display_cards")
        self.assertEqual(gone["index"]["tracked"], 1)
        self.assertEqual(gone["index"]["reused"], 1)
        self.assertNotIn("send_row", json.dumps(gone))

    def test_scope_filters_adjacent_imports_and_diff(self):
        self.case.file("extra.py", "def send_row(): pass")
        self.case.file("src/.env", "PRIVATE_DATA")
        self.case.file("src/.hidden/snoop.py", "print('PRIVATE_DATA')")
        self.case.file("src/.gitignore", "ignored.py")
        self.case.file("src/ignored.py", "def send_row(): return 'PRIVATE_DATA'")
        self.case.file("src/binary.py", b"\x00PRIVATE_DATA")
        self.case.file("src/huge.py", b"a" * 65537)
        self.case.file("src/bad.py", "password='PRIVATE'")
        self.case.file("src/vendor/send_row.py", "print('PRIVATE_DATA')")
        self.case.file("src/store.py", "def persist(): return 1")
        primary = self.case.file("src/mail.py",
            "from src.store import persist\ndef send_row(): return persist()\n")
        (self.root / "src/link.py").symlink_to(self.tmp / "outside")
        (self.tmp / "outside").write_text("print('PRIVATE_DATA')")
        base = self.case.commit()
        primary.write_text("from src.store import persist\ndef send_row(): return persist()+1\n")
        self.case.commit()
        report = self.run_index(scope="src", base=base)
        self.assertEqual({n["path"] for n in report["nodes"] if n["kind"] == "file"},
                         {"src/store.py", "src/mail.py"})
        self.assertEqual(report["index"]["indexed"], 2)
        self.assertEqual(report["index"]["matched"], 1)
        self.assertNotIn("PRIVATE_DATA", json.dumps(report))
        self.assertTrue(any(e["kind"] == "call" and e["line"] == 2 for e in report["edges"]))
        target = next(n for n in report["nodes"] if n["name"] == "send_row")
        self.assertEqual(target["before"]["changed"], [2])
        self.assertEqual(target["after"]["changed"], [2])
        self.assertFalse(self.case.git("status", "--porcelain"))

    def test_corruption_interrupted_replace_and_rejected_untrusted_records(self):
        self.case.file("account.py", "def send_row(): pass")
        self.case.commit()
        original = self.run_index()
        slot = next(self.cache.glob("*.idx"))
        valid = slot.read_bytes()
        slot.write_bytes(valid[:100])
        self.assertEqual(self.run_index()["index"]["read"], 1)
        self.assertEqual(slot.read_bytes(), valid)
        # The cache is a hint, even a recomputed checksum cannot inject paths.
        body = json.dumps(["x"*64, [1, True, False, "../not_allowed", "", ""]]).encode()
        slot.write_bytes(valid[:65] + hashlib.sha256(body).hexdigest().encode() + b"\n" + body)
        self.assertEqual(self.run_index()["nodes"], original["nodes"])
        self.assertEqual(slot.read_bytes(), valid)
        store = runpy.run_path(str(CLI))["store_cache"]
        fd = os.open(self.cache, os.O_DIRECTORY)
        try:
            with patch.object(os, "replace", side_effect=InterruptedError):
                with self.assertRaises(InterruptedError):
                    store(fd, slot.name, "a"*64, {})
        finally:
            os.close(fd)
        self.assertEqual(slot.read_bytes(), valid)
        self.assertEqual(self.run_index()["index"]["reused"], 1)
        self.assertEqual(list(self.cache.iterdir()), [slot])

    def test_untrusted_paths_links_output_and_inputs(self):
        self.case.file("entry.py", "import sys\ndef send_row(): pass\nraise Exception('never run')")
        self.case.file("scan.py", "open('ran', 'w')")
        self.case.commit()
        for options in (dict(scope=".."), dict(scope=str(self.root)), dict(ref="--help"),
                        dict(task=""), dict(task="password='no'"), dict(limit=33), dict(limit=0),
                        dict(cache=self.root / "atlas-local"), dict(cache=self.tmp / "wrong"),
                        dict(output=self.root / "bad.json")):
            self.run_index(reject=True, **options)
        self.assertFalse((self.root / "bad.json").exists())
        symlink = self.tmp / "atlas-linked"
        symlink.symlink_to(self.root, target_is_directory=True)
        self.run_index(cache=symlink, reject=True)
        self.run_index()
        slot = next(self.cache.glob("*.idx"))
        backup = self.tmp / "outside"
        os.link(slot, backup)
        safe = backup.read_bytes()
        self.run_index(reject=True)
        slot.unlink()
        slot.symlink_to(backup)
        self.run_index(reject=True)
        self.assertEqual(backup.read_bytes(), safe)
        self.assertFalse((self.root / "ran").exists())
        self.assertFalse(self.case.git("status", "--porcelain"))

    def test_large_directory_finds_late_definition_and_reports_bounded_slice(self):
        for i in range(251):
            self.case.file(f"noise/{i}.py", "def shared(): pass")
        self.case.file("z/tail.py", "def send_row(): pass")
        self.case.commit()
        graph = self.run_index()
        self.assertEqual(graph["index"]["tracked"], 252)
        self.assertEqual(graph["index"]["indexed"], 252)
        self.assertEqual(graph["stats"]["files"], 1)
        self.assertEqual(graph["nodes"][-1]["name"], "send_row")
        narrowed = self.run_index("shared", limit=4)
        self.assertEqual(narrowed["index"]["matched"], 251)
        self.assertTrue(narrowed["index"]["limited"])
        self.assertEqual(narrowed["stats"]["files"], 4)
        self.assertEqual(narrowed["index"]["reused"], 252)

    def test_opaque_api_lookup_and_empty_match(self):
        self.case.file("service.py", "router = APIRouter()\n@router.get('/api/balance')\ndef latest(): return 0")
        self.case.file("page.ts", "export function view() { return fetch('/api/balance') }")
        self.case.file("test_service.py",
                       "def test_latest(client):\n    assert client.get('/api/balance').status_code == 200")
        self.case.commit()
        graph = self.run_index("GET /api/balance")
        self.assertEqual(graph["index"]["matched"], 3)
        self.assertNotIn("/api/balance", json.dumps(graph))
        self.assertNotIn(b"balance", next(self.cache.glob("*.idx")).read_bytes())
        self.run_index("GET /api/balance?token=PRIVATE_DATA", reject=True)
        self.run_index("GET /api/missing", reject=True)
        self.run_index("totally_missing_symbol", reject=True)

    def test_file_becoming_directory_cannot_expand_a_single_file_request(self):
        old = self.case.file("store.py", "def send_row(): pass")
        self.case.file("main.py", "def send_row(): pass")
        base = self.case.commit()
        old.unlink()
        self.case.file("store.py/new.py", "def nested(): pass")
        self.case.commit()
        selection = self.run_index(base=base)
        self.assertEqual(selection["stats"]["files"], 1)
        self.assertNotIn("nested", json.dumps(selection))

    def test_plain_chinese_and_compact_node_migration_queries(self):
        self.case.file("handlers.py", "def payment_timeout(): pass\n")
        self.case.file("node.log.py", "def node(value): return value")
        self.case.file(".nvmrc", "20\n")
        self.case.file("package.json", '{"scripts":{"build":"vite build"}}')
        self.case.file("package-lock.json", '{"packages":{"":{"dependencies":{"lib":"4.2.0"}}}}')
        self.case.file("Dockerfile", "FROM node:20-bookworm")
        self.case.file(".github/workflows/ci.yml",
                       "jobs:\n  job:\n    steps:\n      - uses: actions/setup-node@v4\n"
                       "        with:\n          node-version: 20\n")
        self.case.file("check.js", "const current = process.versions.node")
        self.case.commit()
        pure = self.run_index("支付超时，帮忙排查")
        self.assertEqual(pure["nodes"][-1]["name"], "payment_timeout")
        for query in ("Node22→26", "将Node.js 22 迁移到 26"):
            graph = self.run_index(query, limit=6)
            self.assertEqual({n["path"] for n in graph["nodes"] if n["kind"] == "file"},
                             {".nvmrc", "package.json", "package-lock.json", "Dockerfile",
                              ".github/workflows/ci.yml", "check.js"})
            self.assertEqual(graph["index"]["reused"], 8)

    def test_moved_route_refresh_matches_cold_and_restores_unchanged_callers(self):
        # Synthetic Git project. Only the endpoint moves, keeping the caller
        # and the POST control unmodified throughout.
        files = {
            "service/http.py": [
                "from fastapi import FastAPI", "app = FastAPI()", "",
                "@app.get('/api/notes')", "def read_notes():", "    return []", "", "",
                "@app.post('/api/notes')", "def create_note(): return True",
            ],
            "ui/notes.js": [
                "export function listNotes() {", "  return fetch('/api/notes')", "}", "",
                "export function createNote() {", "  return fetch('/api/notes', {method:'POST'})", "}",
            ],
            "tests/test_http.py": [
                "def test_page(client):", "    # Only static syntax is inspected.",
                "    uri = '/api/notes'", "", "    assert client.get(uri).status_code == 200",
                "def test_create(client):", "    assert client.post('/api/notes').status_code == 201",
            ],
        }
        for path, lines in files.items():
            self.case.file(path, "\n".join(lines) + "\n")
        original = self.case.commit()
        task = "GET /api/notes POST /api/notes GET /api/pages"

        def semantic(graph):
            nodes = {n["id"]: (n["path"], n["kind"], n["name"]) for n in graph["nodes"]}
            self.assertEqual(len(set(nodes.values())), len(nodes))
            # Compare all source spans, classifications and unresolved lines,
            # without relying on cache counters or the ordering of local IDs.
            detail = {nodes[n["id"]]: (n["parser"], n.get("after"), n.get("afterMore"), n.get("signals"))
                      for n in graph["nodes"]}
            relations = sorted((nodes[e["source"]], nodes[e["target"]], e["kind"], e.get("line"),
                                e["confidence"], e.get("via")) for e in graph["edges"])
            return detail, relations, graph["stats"]

        def check(ref, label, changed):
            hot = self.run_index(task, ref=ref)
            cold = self.run_index(task, ref=ref, cache=self.tmp / ("atlas-cold-" + label))
            self.assertEqual(semantic(hot), semantic(cold))
            self.assertEqual(hot["index"]["read"], changed)
            self.assertEqual(cold["index"]["reused"], 0)
            self.assertEqual(hot["index"]["reused"], len(files) - 1)
            self.assertEqual(self.case.git("rev-parse", ref + ":ui/notes.js"),
                             self.case.git("rev-parse", original + ":ui/notes.js"))
            return hot

        def bindings(graph):
            names = {n["id"]: n["name"] for n in graph["nodes"]}
            return {(names[e["source"]], names[e["target"]], e["line"])
                    for e in graph["edges"] if e.get("via") == "api"}

        def unresolved(graph):
            return {(n["path"], n["name"], s["method"], s["line"]) for n in graph["nodes"]
                    for s in n.get("signals", []) if s.get("unresolved")}

        first = self.run_index(task)
        get = {("listNotes", "read_notes", 2), ("test_page", "read_notes", 5)}
        post = {("createNote", "create_note", 6), ("test_create", "create_note", 7)}
        self.assertEqual(bindings(first), get | post)
        self.assertFalse(unresolved(first))
        source = files["service/http.py"]
        self.case.file("service/http.py", "\n".join(source[:3] + source[8:]) + "\n")
        moved = self.case.file("service/listing.py", "\n".join(
            source[:3] + [""] + source[3:8]).replace("/api/notes", "/api/pages") + "\n")
        revision = self.case.commit()
        fresh = check(revision, "move", 2)
        self.assertEqual(bindings(fresh), post)
        self.assertEqual(unresolved(fresh), {
            ("ui/notes.js", "listNotes", "GET", 2), ("tests/test_http.py", "test_page", "GET", 5)})
        route = self.run_index("GET /api/pages", ref=revision)
        self.assertEqual(route["index"]["read"], 0)
        self.assertEqual([(n["path"], n["name"], s["line"])
                          for n in route["nodes"] for s in n.get("signals", []) if s["kind"] == "route"],
                         [("service/listing.py", "read_notes", 5)])
        self.assertFalse(bindings(self.run_index("GET /api/notes", ref=revision)) & get)
        moved.unlink()
        self.case.file("service/http.py", "\n".join(source) + "\n")
        restored = check(self.case.commit(), "restore", 1)
        self.assertEqual(semantic(first), semantic(restored))
        self.assertEqual(bindings(restored), get | post)
        self.assertFalse(unresolved(restored))
        self.run_index("GET /api/pages", reject=True)
