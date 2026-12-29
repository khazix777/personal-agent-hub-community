"""Black-box tests. All inputs and outputs are synthetic and inside .cache."""
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

CLI = Path(__file__).resolve().parents[1] / "scan.py"
CACHE = CLI.parents[2] / ".cache" / "atlas-tests"


@unittest.skipUnless(sys.platform.startswith("linux"), "Scanner targets WSL / Linux")
class Scanner(unittest.TestCase):
    def setUp(self):
        CACHE.mkdir(parents=True, exist_ok=True)
        temp = TemporaryDirectory(dir=CACHE)
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "project"
        self.root.mkdir()
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(TMPDIR=temp.name, GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
        self.number = 0
        self.git("init", "-q")

    def file(self, path, source):
        dest = self.root / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(source if isinstance(source, bytes) else source.encode())
        return dest

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, env=self.env).decode().strip()

    def commit(self):
        self.git("add", "-f", ".")
        self.git("-c", "user.name=AtlasFixture", "-c", "user.email=fixture@example.invalid",
                 "commit", "-q", "-m", "test: 合成样例，不应输出此消息")
        return self.git("rev-parse", "HEAD")

    def cli(self, *args, reject=False, output=None):
        self.number += 1
        dest = output or self.root.parent / f"report-{self.number}.json"
        result = subprocess.run([sys.executable, "-I", "-S", CLI, *args, "--out", dest], env=self.env,
                                cwd=self.root, capture_output=True, text=True, timeout=20)
        if reject:
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn("Traceback", result.stderr)
            if not output:
                self.assertFalse(dest.exists())
            return
        self.assertEqual(result.returncode, 0, result.stderr)
        raw = dest.read_text()
        self.assertEqual(stat.S_IMODE(dest.stat().st_mode), 0o600)
        self.assertNotIn(str(self.root), raw)
        self.assertNotIn("不应输出此消息", raw)
        self.assertNotIn("AtlasFixture", raw)
        return json.loads(raw)

    def test_python_ast_line_numbers_import_alias_scope_and_shadowing(self):
        self.file("src/ui/form.py", """from ..service.db import write as persist

class Editor:
    async def save(self, row):
        return persist(row)
    def retry(self, row):
        return self.save(row)
    def submit(self, persist):
        return persist()

callback = persist
""")
        self.file("src/service/db.py", "def write(row):\n    return row\n")
        self.file("src/service/other.py", "def write(row):\n    return 99\n")
        self.file("src/broken.py", "def (: pass")
        self.file("src/Legacy.java", "class Legacy {}")
        self.file("outside.py", "raise SystemExit(1)")
        self.commit()
        report = self.cli("--include", "./src/", "--task", "save")
        nodes = {n["id"]: n for n in report["nodes"]}
        lookup = {n["name"]: n for n in nodes.values()}
        self.assertNotIn("outside.py", lookup)
        self.assertEqual(lookup["save"]["parent"], lookup["Editor"]["id"])
        self.assertEqual(lookup["save"]["after"], dict(line=4, end=5, changed=[],
                         code="    async def save(self, row):\n        return persist(row)"))
        self.assertEqual(lookup["save"]["parser"], "ast")
        self.assertEqual(lookup["broken.py"]["parser"], "unparsed")
        self.assertEqual(lookup["Legacy.java"]["parser"], "unparsed")
        self.assertGreater(lookup["save"]["score"], lookup["retry"]["score"])
        links = {(nodes[e["source"]]["name"], nodes[e["target"]]["path"], nodes[e["target"]]["name"],
                  e["kind"], e["confidence"], e["line"]) for e in report["edges"] if e["kind"] != "contains"}
        self.assertEqual(links, {
            ("form.py", "src/service/db.py", "db.py", "reference", "certain", 1),
            ("form.py", "src/service/db.py", "write", "reference", "certain", 11),
            ("save", "src/service/db.py", "write", "call", "certain", 5),
            ("retry", "src/ui/form.py", "save", "call", "inferred", 7),
        })

    def test_src_layout_import_is_inferred_and_ambiguous_names_stay_unresolved(self):
        self.file("src/api.py", "from data.repo import query\nquery()\nother()")
        self.file("src/data/repo.py", "def query(): pass\ndef other(): pass")
        self.file("src/misc.py", "def other(): pass")
        self.commit()
        report = self.cli("--include", "src/api.py", "--include", "src/data", "--include", "src/misc.py")
        links = [e for e in report["edges"] if e["kind"] == "call"]
        self.assertEqual(len(links), 1)
        self.assertEqual((links[0]["line"], links[0]["confidence"]), (2, "inferred"))
        self.assertEqual(report["stats"]["unresolved"], 1)

    def test_heuristic_js_ts_do_not_promote_comments_or_literals(self):
        self.file("db.js", """// function phantom() {}
/* class Unused {} */
const lookup = (id) => id
const literal = "function pretend() {}"
""")
        self.file("api.ts", """export class Cache {
  async read(id: string) {
    return lookup(id)
  }
}
export function get() { return lookup(9) }
""")
        self.commit()
        report = self.cli("--include", ".")
        nodes = {n["name"]: n for n in report["nodes"]}
        self.assertTrue({"phantom", "pretend", "Unused"}.isdisjoint(nodes))
        self.assertEqual(nodes["lookup"]["parser"], "heuristic")
        self.assertEqual(nodes["read"]["parent"], nodes["Cache"]["id"])
        self.assertEqual(nodes["read"]["after"]["end"], 4)
        calls = [e for e in report["edges"] if e["kind"] == "call"]
        self.assertEqual([e["line"] for e in calls], [3, 6])
        self.assertTrue(all(e["confidence"] == "inferred" for e in calls))

    def test_revisions_add_remove_move_diff_and_history(self):
        deleted = self.file("old.py", "def gone(): pass\n")
        self.file("cache.py", "def fetch():\n    return None\n")
        base = self.commit()
        deleted.unlink()
        self.file("new.py", "def fresh(): pass\n")
        self.file("cache.py", "# v2\n\ndef fetch():\n    key = 2\n    return key\n")
        ref = self.commit()
        live = self.file("cache.py", "def fetch():\n    return 777\n")
        report = self.cli("--include", ".", "--base", "HEAD~1", "--ref", "HEAD")
        self.assertEqual((report["base"], report["ref"], report["history"]), (base, ref, [ref, base]))
        items = {n["name"]: n for n in report["nodes"]}
        self.assertNotIn("after", items["gone"])
        self.assertNotIn("before", items["fresh"])
        self.assertEqual(items["fetch"]["before"]["changed"], [2])
        self.assertEqual(items["fetch"]["after"]["changed"], [4, 5])
        self.assertEqual(items["fetch"]["after"]["line"], 3)
        self.assertNotIn("return 777", json.dumps(report))
        self.assertIn("777", live.read_text())
        local = self.cli("--include", "cache.py", "--base", "HEAD")
        self.assertEqual(local["ref"], "WORKTREE")
        self.assertIn("return 777", local["nodes"][-1]["after"]["code"])
        self.assertEqual(self.git("rev-parse", "HEAD"), ref)

    def test_filters_apply_to_both_git_blobs_and_tracked_worktree(self):
        self.file("safe.py", "ok = True")
        for path in ("vendor/a.py", "node_modules/lib.js", ".env.py", "credentials.ts", "secret_key.py",
                     "private_key.ts", ".config/auth.py", "nested/忽略.py", "dist/app.js", "bad.key",
                     "secrets/test.py", "main.min.js"):
            self.file(path, "# PRIVATE")
        self.file("nested/.gitignore", "忽略.py\n")
        self.file("bad.py", b"# PRIVATE\0")
        self.file("large.py", "# PRIVATE\n" * 6800)
        self.file("host.py", "value = '/opt/PRIVATE/repo'")
        self.file("windows.js", r"const x = 'D:\\Users\\PRIVATE\\local'")
        self.file("service.py", 'x = {"api_key": "PRIVATE"}')
        self.file("mapping.py", 'values["password"] = "PRIVATE"')
        self.file("raw.py", "# " + "-" * 5 + "BEGIN PRIVATE KEY-----")
        self.file("entry.py", 'password = "PRIVATE"')
        self.commit()
        self.file("entry.py", "clean = True")
        self.file("untracked.py", "PRIVATE = 1")
        for target in [[], ["--ref", "HEAD"]]:
            report = self.cli("--include", ".", "--base", "HEAD", *target)
            self.assertEqual({n["name"] for n in report["nodes"]}, {"root", "safe.py"})
            self.assertNotIn("PRIVATE", json.dumps(report))

    def test_symlinks_hardlinks_and_special_files(self):
        self.file("safe.py", "ok = True")
        outside = self.file("../elsewhere/foo.py", "unexpected = 1")
        (self.root / "link.py").symlink_to(outside)
        self.file("redirect/foo.py", "pass")
        self.file("pipe.py", "pass")
        self.file("hard.py", "pass")
        self.commit()
        (self.root / "redirect").rename(self.root / "moved")
        (self.root / "redirect").symlink_to(outside.parent)
        (self.root / "pipe.py").unlink()
        os.mkfifo(self.root / "pipe.py")
        (self.root / "hard.py").unlink()
        os.link(outside, self.root / "hard.py")
        report = self.cli("--include", ".", "--base", "HEAD")
        self.assertEqual(report["stats"]["files"], 1)
        self.assertNotIn("unexpected", json.dumps(report))

    def test_reject_unsafe_paths_refs_tasks_and_overwrite(self):
        self.file("safe.py", "ok = True")
        self.commit()
        self.cli(reject=True)
        for path in ("../", "/absolute", ":(glob)**", ".git"):
            self.cli("--include", path, reject=True)
        for ref in ("--help", "HEAD; touch unexpected", "HEAD:foo", "HEAD@{1}", "HEAD..HEAD"):
            self.cli("--include", ".", f"--base={ref}", reject=True)
        for task in ("/var/someone/work", "password=example", "x" * 501):
            self.cli("--include", ".", "--task", task, reject=True)
        existing = self.file("../existing.json", "unchanged")
        link = self.root.parent / "link.json"
        link.symlink_to(existing)
        for output in (existing, link, self.root / "inside.json", self.root.parent / "bad.txt"):
            self.cli("--include", ".", output=output, reject=True)
        self.assertEqual(existing.read_text(), "unchanged")
        self.assertFalse((self.root / "inside.json").exists())

    def test_never_runs_source_hooks_filters_or_task(self):
        self.file("safe.py", "open('unexpected', 'w').close()")
        self.file("sitecustomize.py", "open('unexpected', 'w').close()")
        self.file(".gitattributes", "*.py filter=unsafe diff=unsafe")
        self.commit()
        self.git("config", "diff.unsafe.textconv", "touch unexpected")
        self.git("config", "filter.unsafe.clean", "touch unexpected")
        self.git("config", "filter.unsafe.smudge", "touch unexpected")
        self.git("config", "core.fsmonitor", "touch unexpected")
        self.env["GIT_EXTERNAL_DIFF"] = "touch unexpected"
        self.env["PYTHONPATH"] = str(self.root)
        self.cli("--include", ".", "--task", "$(touch unexpected)", "--base", "HEAD")
        self.assertFalse((self.root / "unexpected").exists())

    def test_total_input_file_and_edge_limits(self):
        for i in range(251):
            self.file(f"jobs/{i}.py", "pass")
        self.file("calls.py", "def ping(): pass\n" + "ping()\n" * 3650)
        self.file("calls2.py", "ping()\n" * 3650)
        for i in range(70):
            self.file(f"large/{i}.py", ("#" + ("a" * 1020) + "\n") * 64)
        self.commit()
        crowded = self.cli("--include", "jobs")
        dense = self.cli("--include", "calls.py", "--include", "calls2.py")
        large = self.cli("--include", "large")
        self.assertEqual(crowded["stats"]["files"], 240)
        self.assertEqual(len(dense["edges"]), 6000)
        self.assertLessEqual(large["stats"]["files"], 65)
        self.assertTrue(all(result["stats"]["truncated"] for result in (crowded, dense, large)))

    def test_limits_and_deep_hunk(self):
        self.file("deep.py", "def work():\n" + "    pass\n" * 50 + "    return 0\n")
        self.commit()
        self.file("deep.py", "def work():\n" + "    pass\n" * 50 + "    return 1\n")
        report = self.cli("--include", "deep.py", "--base", "HEAD")
        span = report["nodes"][-1]["after"]
        self.assertEqual(span["changed"], [52])
        self.assertIn("return 1", span["code"])
        self.file("many.py", "".join(f"def f{i}(): pass\n" for i in range(2000)))
        self.commit()
        report = self.cli("--include", "many.py")
        self.assertTrue(report["stats"]["truncated"])
        self.assertEqual(len(report["nodes"]), 1800)
        self.assertTrue(all(len(n["after"]["code"]) <= 1200 for n in report["nodes"] if "after" in n))


if __name__ == "__main__":
    unittest.main()
