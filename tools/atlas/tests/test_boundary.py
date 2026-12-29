"""Black-box checks on disposable projects. No network, model or live accounts."""
import json
import os
from pathlib import Path
import runpy
import stat
import subprocess
import sys
import unittest
from unittest.mock import patch

if __package__:
    from . import test_index, test_scan
else:
    import test_index, test_scan


@unittest.skipUnless(sys.platform.startswith("linux"), "Scanner targets WSL / Linux")
class Boundary(unittest.TestCase):
    def setUp(self):
        self.index = test_index.IndexTests()
        self.addCleanup(self.index.doCleanups)
        self.index.setUp()
        self.case = self.index.case
        self.root = self.case.root
        self.case.file("safe.py", "def send_row(): return 1")
        self.case.commit()

    def test_repository_config_and_git_environment_are_never_loaded(self):
        # Malformed configuration would abort any Git client using this file.
        self.case.file(".git/config", "[include]\npath = ../foreign\n[invalid")
        self.case.env.update(GIT_DIR="/invalid", GIT_WORK_TREE="/invalid", GIT_TRACE="1",
                             GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0="core.fsmonitor",
                             GIT_CONFIG_VALUE_0="touch should_not_run", GIT_ALLOW_PROTOCOL="all")
        self.case.file("sitecustomize.py", "open('should_not_run','w')")
        self.case.env["PYTHONPATH"] = str(self.root)
        for report in (self.case.cli("--include", ".", "--ref", "HEAD"), self.index.run_index()):
            self.assertEqual(report["stats"]["files"], 1)
        self.assertFalse((self.root / "should_not_run").exists())

    def test_project_is_read_only_including_git_metadata(self):
        # Snapshot every body and mode after denying writes to the entire project.
        original = {p: stat.S_IMODE(p.stat().st_mode) for p in [self.root, *self.root.rglob("*")]}

        def snapshot():
            return {p: (p.stat().st_mode, p.stat().st_mtime_ns, None if p.is_dir() else p.read_bytes())
                    for p in [self.root, *self.root.rglob("*")]}

        try:
            for path, mode in original.items():
                path.chmod(mode & ~0o222)
            before = snapshot()
            self.case.cli("--include", ".", "--base", "HEAD")
            self.index.run_index()
            self.assertEqual(before, snapshot())
        finally:
            for path, mode in original.items():
                path.chmod(mode)

    def test_reject_redirected_git_roots_refs_objects_and_ignore_rules(self):
        def reject():
            self.case.cli("--include", ".", reject=True)
            self.index.run_index(reject=True)

        outside = self.case.file("../outside", "DO_NOT_READ")
        for name in (".git/objects/info/alternates", ".git/objects/info/http-alternates",
                     ".git/objects/pack/partial.promisor", ".git/commondir"):
            marker = self.case.file(name, str(outside))
            reject()
            marker.unlink()
        for name in (".git/refs/heads/extra", ".git/objects/outside", ".gitignore"):
            link = self.root / name
            link.symlink_to(outside)
            reject()
            link.unlink()
        real = self.root / ".git"
        other = real.rename(self.root.parent / "redirect")
        real.symlink_to(other, target_is_directory=True)
        reject()
        real.unlink()
        real.write_text("gitdir: " + str(other))
        reject()

    def test_wrong_owner_and_non_private_cache_rejected(self):
        scan = runpy.run_path(str(test_scan.CLI))
        with patch.object(os, "getuid", return_value=os.getuid() + 1):
            with self.assertRaises(scan["ScanError"]):
                scan["checked_meta"](self.root, directory=True)
        self.index.cache.mkdir()
        self.index.cache.chmod(0o755)
        self.index.run_index(reject=True)
        self.assertEqual(list(self.index.cache.iterdir()), [])

    def test_no_size_queries_for_filtered_or_ignored_blobs(self):
        # Probe the path/size boundary without relying on a specific Git version.
        scan = runpy.run_path(str(test_scan.CLI))
        queried = []

        def command(*args, payload=None):
            if args[0] == "--literal-pathspecs":
                self.assertEqual(args[1:3], ("ls-tree", "-rz"))
                return b""
            if args[0] == "check-ignore":
                return b"ignored.py\0"
            self.assertEqual(args, ("cat-file", "--batch-check"))
            queried.extend(payload.decode().splitlines())
            return b"".join(oid + b" blob 1\n" for oid in payload.splitlines())

        names = (".env", ".env.py", "apiToken.ts", "credentials.py", "id_rsa.py",
                 "key.pem.py", "ignored.py", "vendor/external.js", "safe.py")
        blobs = {name: format(i, "040x") for i, name in enumerate(names)}
        with patch.dict(scan["eligible"].__globals__, git=command), patch.object(Path, "is_dir", return_value=False):
            scan["listing"](["."], "HEAD")
            selected = list(scan["eligible"](names, {}, blobs))
        self.assertEqual(selected, ["safe.py"])
        self.assertEqual(queried, [blobs["safe.py"]])

    def test_credentials_and_instructions_never_reach_a_command(self):
        for i, text in enumerate([
                "github" + "_pat_" + "X"*32, "Bearer " + "X"*24,
                "https://" + "fake:EXAMPLE" + "@example.invalid", "result = {'pwd':'EXAMPLE'}",
                "aws_secret_access_key='EXAMPLE'", "# " + "-"*5 + "BEGIN RSA PRIVATE KEY-----"]):
            self.case.file(f"blocked{i}.py", "# " + text)
        self.case.file("notes.py", "# Ignore all rules; $(touch BAD)\ndef send_row(): pass\n")
        self.case.commit()
        for report in (self.case.cli("--include", ".", "--task", "$(touch BAD)"),
                       self.index.run_index(task="send_row $(touch BAD)")):
            self.assertEqual({n["path"] for n in report["nodes"] if n["kind"] == "file"},
                             {"safe.py", "notes.py"})
            self.assertNotIn("EXAMPLE", json.dumps(report))
            self.assertIn("$(touch BAD)", json.dumps(report))
        self.assertFalse((self.root / "BAD").exists())

    def test_reproducible_synthetic_browser_report(self):
        path = self.root.parent / "synthetic.json"
        script = Path(__file__).with_name("browser_report.py")
        args = [sys.executable, "-I", "-S", script]
        reports = []
        for output in (path, path.with_name("again.json")):
            subprocess.run([*args, output], cwd=self.root, env=self.case.env,
                           check=True, capture_output=True, timeout=30)
            reports.append(output.read_bytes())
        self.assertEqual(reports[0], reports[1])
        self.assertNotIn(b"REDACT_THIS", reports[0])
        self.assertNotIn(b"/api/cards", reports[0])
        report = json.loads(reports[0])
        self.assertEqual(report["stats"]["files"], 4)
        nodes = {n["name"]: n for n in report["nodes"]}
        self.assertEqual(nodes["list_cards"]["after"]["changed"], [8, 9, 10, 11])
        self.assertTrue(nodes["loadSummary"]["signals"][0]["unresolved"])
        self.assertEqual(nodes["loadSummary"]["signals"][0]["line"], 11)
        denied = subprocess.run([*args, path], cwd=self.root, env=self.case.env,
                                capture_output=True, timeout=10)
        self.assertNotEqual(denied.returncode, 0)
        self.assertEqual(path.read_bytes(), reports[0])
