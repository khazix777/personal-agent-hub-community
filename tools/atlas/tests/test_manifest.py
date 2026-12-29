"""Only synthetic Git inputs in .cache. Invoke the isolated, single-file CLI."""
import json
import sys
import unittest

if __package__:
    from . import test_scan
else:
    import test_scan


def files(report):
    return {node["path"]: node for node in report["nodes"] if node["kind"] == "file"}


def lines(node, side="after"):
    result = {}
    for span in [node[side], *node.get(side + "More", [])]:
        for i, value in enumerate(span["code"].split("\n"), span["line"]):
            if value:
                result[i] = value
    return result


@unittest.skipUnless(sys.platform.startswith("linux"), "Scanner targets WSL / Linux")
class ManifestScanner(unittest.TestCase):
    def setUp(self):
        self.case = test_scan.Scanner()
        self.addCleanup(self.case.doCleanups)
        self.case.setUp()

    def test_manifest_structural_lines_and_git_diff_exclude_untrusted_values(self):
        raw = r'''{
  "description": "\"node\": \"18\"",
  "engines": {"node":
    ">=22.12.0 <27"},
  "scripts": {
    "install": "node scripts/start.cjs",
    "test": "node tests/test.js && touch unexpected",
    "dev": "vite --token DO_NOT_COPY",
    "build": "vite build",
    "start": ".\\scripts\\start.cmd"
  },
  "dependencies": {"three": "^0.18.1", "@types/node": "22.x", "pkg": "https://example.invalid/internal/DO_NOT_COPY"},
  "devDependencies": {"bad": "file:/opt/DO_NOT_COPY", "auth-token": "7"},
  "packageManager": "npm@10.9.2",
  "token": "DO_NOT_COPY"
}'''
        source = self.case.file("app/package.json", raw)
        self.case.file("app/scripts/start.cjs", "throw Error('not executed')")
        self.case.commit()
        source.write_text(raw.replace("22.12.0", "26.1.0").replace("DO_NOT_COPY", "NEVER_PRINT"))
        report = self.case.cli("--include", "app", "--base", "HEAD")
        node = files(report)["app/package.json"]
        self.assertEqual(node["parser"], "manifest")
        self.assertEqual(lines(node, "before")[4], "engines.node = >=22.12.0 <27")
        self.assertEqual(lines(node), {
            4: "engines.node = >=26.1.0 <27",
            6: "scripts.install = node scripts/start.cjs",
            9: "scripts.build = vite build",
            10: "scripts.start = scripts/start.cmd",
            12: "dependencies.three = ^0.18.1 ; dependencies.@types/node = 22.x",
            14: "packageManager = npm@10.9.2",
        })
        for side in ("before", "after"):
            self.assertEqual(node[side]["changed"], [4])
        target = files(report)["app/scripts/start.cjs"]["id"]
        self.assertIn(dict(source=node["id"], target=target, line=6, kind="reference", confidence="inferred"),
                      report["edges"])
        self.assertNotRegex(json.dumps(report), "DO_NOT_COPY|NEVER_PRINT|auth-token|unexpected|internal")
        self.assertFalse((self.case.root / "unexpected").exists())

    def test_lock_projects_direct_versions_never_registry_integrity_or_transitive_data(self):
        self.case.file("package-lock.json", '''{
  "lockfileVersion": 3,
  "packages": {
    "node_modules/vite": {
      "version": "7.0.0",
      "resolved": "https://example.invalid/registry/DO_NOT_COPY.tgz",
      "integrity": "sha512-DO_NOT_COPY",
      "engines": {"node": "^20.19.0 || >=22.12.0"}
    },
    "node_modules/transitive": {"engines": {"node": "99"}, "version": "999"},
    "": {"devDependencies": {"vite": "^7.0.0", "unsafe": "file:/tmp/DO_NOT_COPY"}}
  }
}''')
        self.case.commit()
        report = self.case.cli("--include", "package-lock.json", "--ref", "HEAD")
        self.assertEqual(lines(files(report)["package-lock.json"]), {
            5: "lock.vite.version = 7.0.0",
            8: "lock.vite.engines.node = ^20.19.0 || >=22.12.0",
            11: "devDependencies.vite = ^7.0.0",
        })
        self.assertNotRegex(json.dumps(report), "DO_NOT_COPY|transitive|registry|integrity|unsafe")

    def test_sparse_lock_line_numbers_survive_long_opaque_sections(self):
        padding = '    "node_modules/%s": {"version": "3", "resolved": "DO_NOT_COPY"},\n'
        raw = ('{"packages": {\n    "": {"dependencies": {"tool": "~1.2.3"}},\n'
               + "".join(padding % i for i in range(120))
               + '    "node_modules/tool": {"engines": {"node": ">=22.0.0"}}\n}}')
        source = self.case.file("package-lock.json", raw)
        self.case.commit()
        source.write_text(raw.replace("22.0.0", "26.0.0"))
        report = self.case.cli("--include", "package-lock.json", "--base", "HEAD")
        node = files(report)["package-lock.json"]
        for side, version in (("before", "22.0.0"), ("after", "26.0.0")):
            self.assertEqual(lines(node, side), {2: "dependencies.tool = ~1.2.3",
                                                 123: "lock.tool.engines.node = >=" + version})
            self.assertEqual(node[side]["changed"], [123])
        self.assertNotIn("DO_NOT_COPY", json.dumps(report))

    def test_only_selected_workflow_steps_and_known_node_image(self):
        workflow = ".github/workflows/test-ci.yml"
        self.case.file(workflow, """jobs:
  ci:
    env:
      node-version: 44
      token: DO_NOT_COPY
    strategy:
      matrix:
        node: [22, '26.x']
    steps:
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ matrix.node }}
      - run: npm ci
      - run: npm run build
      - run: npm ci --registry=https://DO_NOT_COPY
      - uses: someone/untrusted@v1
        with:
          node-version: 55
      - run: |
          echo ${{ secrets.DO_NOT_COPY }}
          node-version: 66
      - uses: actions/setup-node@v5
        with:
          node-version: '26.0.1'
""")
        self.case.file("Dockerfile", """FROM example.invalid/registry/DO_NOT_COPY/node:22
FROM node:26-alpine AS build
ENV TOKEN=DO_NOT_COPY
RUN npm ci --ignore-scripts
RUN npm run build && touch unexpected
RUN cat <<EOF
RUN npm test
EOF""")
        self.case.commit()
        report = self.case.cli("--include", ".github/workflows", "--include", "Dockerfile")
        self.assertEqual(lines(files(report)[workflow]), {
            8: "matrix.node = 22, 26.x", 10: "uses = actions/setup-node@v4",
            12: "node-version = matrix.node", 13: "run = npm ci", 14: "run = npm run build",
            22: "uses = actions/setup-node@v5", 24: "node-version = 26.0.1",
        })
        self.assertEqual(lines(files(report)["Dockerfile"]), {
            2: "FROM = node:26-alpine", 4: "RUN = npm ci --ignore-scripts",
        })
        self.assertNotRegex(json.dumps(report), "DO_NOT_COPY|unexpected|registry|untrusted")
        self.assertFalse((self.case.root / "unexpected").exists())

    def test_explicit_scope_hidden_exceptions_ignore_symlinks_and_limits(self):
        self.case.file("web/.nvmrc", "v22.13.0\n")
        self.case.file("web/.node-version", "26")
        self.case.file("web/.gitignore", "ignored/\n")
        self.case.file(".github/workflows/test.yaml", "DO_NOT_COPY")
        for name in ("ignored/.node-version", ".config/.node-version", ".github/workflows/ci.yml",
                     ".env", ".node-version.bak", ".npmrc", "vendor/package.json", "credentials/Dockerfile",
                     "other.json", "PACKAGE.JSON", ".hidden/package.json", "node_modules/demo/package.json"):
            self.case.file("web/" + name, "DO_NOT_COPY")
        outside = self.case.file("../outside", "20\n")
        (self.case.root / "web/package.json").symlink_to(outside)
        self.case.file("web/package-lock.json", "X\n" * 33000)
        self.case.file("web/Dockerfile", b"FROM node:22\0")
        self.case.commit()
        for mode in ([], ["--ref", "HEAD"]):
            report = self.case.cli("--include", "web", *mode)
            self.assertEqual(set(files(report)), {"web/.nvmrc", "web/.node-version"})
            self.assertEqual(lines(files(report)["web/.nvmrc"]), {1: "node = v22.13.0"})
            self.assertEqual(lines(files(report)["web/.node-version"]), {1: "node = 26"})

    def test_unsupported_data_never_becomes_raw_source_or_a_false_fact(self):
        for name, source in {
            ".nvmrc": "v22\nDO_NOT_COPY",
            ".node-version": "$(touch unexpected)",
            ".github/workflows/build.yml": "env:\n  node-version: 24",
            "Dockerfile": "FROM ${DO_NOT_COPY}/node:22",
            "package.json": '{"engines":{"node":"22","node":"26"},"secret":"DO_NOT_COPY"}',
            "package-lock.json": '{"packages": { "": DO_NOT_COPY }',
            "app/package.json": '{"scripts":{"test":"node scripts/../bad.js"},"engines":{"node":"22; DO_NOT_COPY"}}',
        }.items():
            self.case.file(name, source)
        self.case.commit()
        report = self.case.cli("--include", ".")
        self.assertEqual(len(files(report)), 7)
        for item in files(report).values():
            self.assertEqual(item["parser"], "unparsed")
            self.assertFalse(lines(item))
        self.assertGreaterEqual(report["stats"]["unresolved"], 7)
        self.assertNotRegex(json.dumps(report), "DO_NOT_COPY|unexpected|bad.js")
        self.assertFalse((self.case.root / "unexpected").exists())
