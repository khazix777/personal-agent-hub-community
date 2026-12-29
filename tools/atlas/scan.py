"""Code Atlas • offline, read-only Git source index. Run with python3 -I -S."""
import sys

if __name__ == "__main__" and not sys.flags.isolated:
    sys.exit("请用可信的 Python 解释器加 -I -S 运行。")

import argparse
import ast
from collections import Counter, defaultdict
from dataclasses import dataclass
import difflib
import hashlib
import json
import os
from pathlib import Path
import posixpath
import re
import stat
import subprocess
from contextlib import contextmanager
from tempfile import TemporaryDirectory
from threading import Timer
import unicodedata
import warnings

MAX_FILES, MAX_NODES, MAX_EDGES = 240, 1800, 6000
MAX_FILE, MAX_INPUT, MAX_OUTPUT = 64 * 1024, 4 * 1024**2, 8 * 1024**2
MAX_LIST = 8 * 1024**2
FILE_ONLY = {".java", ".kt", ".cs", ".go", ".rs", ".rb", ".php", ".c", ".h", ".cpp",
             ".hpp", ".swift", ".vue"}
SKIP = {
    "node_modules", "vendor", "vendors", "bower_components", "third_party", "third-party",
    "venv", "env", "dist", "build", "target", "__pycache__", "coverage", "generated",
}
PRIVATE_NAME = re.compile(
    r"secrets?|credentials?|passwd|password|private[_-]?key|api[_-]?key|"
    r"(?:auth|api|access|bearer|session|refresh)[_-]?tokens?|access[_-]?key|"
    r"(?:^|[_.-])(?:tokens?|keys?|certs?|certificates?|id_rsa|id_ed25519|pem|p12|pfx|env|netrc)(?:[_.-]|$)", re.I)
# Reject both snapshots together. A diff must never reconstruct a removed credential.
PRIVATE_VALUE = re.compile(
    r"-{5}BEGIN [^\n]{0,80}PRIVATE KEY|(?:github[_]pat_|gh[pousr]_|sk-|AKIA|AIza)[\w-]{12,}|"
    r"\beyJ[\w-]{8,}\.[\w-]{8,}\.|\bBearer[ \t]+[\w.=-]{6,}|"
    r"(?:secret|passw(?:or)?d|pwd|api[_-]?key|private[_-]?key|access[_-]?key|token|"
    r"credential|authorization|cookie|session[_-]?id|client[_-]?key|database[_-]?url)"
    r"[\w-]{0,100}[\"']?\]?\s*[:=]\s*['\"`]?[^\s,)}\]]|"
    r"(?:^|[\s=(\"'`])/(?:home|tmp|etc|opt|mnt|root|users|var|srv|usr|workspace)\b|"
    r"\b\w{1,24}://[^\s/]+@|(?:^|[\s=(\"'`])(?:[a-z]:[\\/]|\\\\)", re.I | re.M)
PRIVATE_TEXT = re.compile(PRIVATE_VALUE.pattern + r"|(?:^|[\s=(\"'`])/(?![/*])[^\s'\"/]+/", re.I | re.M)
UNSAFE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]")


class ScanError(Exception):
    """Report only fixed error messages. No source, Git stderr or host paths."""


def private(text):
    return UNSAFE.search(text) or PRIVATE_TEXT.search(unicodedata.normalize("NFKC", text))


def allowed(path):
    if not path or len(path) > 240 or re.search(r"[:\\\t\r\n]", path) or private(path):
        return False
    if manifest_path(path):
        return True
    parts = path.lower().split("/")
    if any(not part or part.startswith(".") or part in SKIP or PRIVATE_NAME.search(part)
           for part in parts):
        return False
    extension = Path(path).suffix.lower()
    return (extension in PARSERS or extension in FILE_ONLY) and not path.lower().endswith((".min.js", ".min.ts"))


# Use an empty Git directory in an owner-only scratch folder. Never accept
# repository configuration (including includes, external filters, fsmonitor,
# helpers and protocol overrides) or any caller-provided GIT_* variable.
_GIT_DIR = None
BAD_GIT = "仅支持本人所有、可信的独立普通 Git 克隆，不能有重定向或外部对象库。"


def checked_meta(path, directory=False, optional=False):
    try:
        info = path.lstat()
    except FileNotFoundError:
        if optional:
            return False
        raise ScanError(BAD_GIT) from None
    kind = stat.S_ISDIR if directory else stat.S_ISREG
    if info.st_uid != os.getuid() or not kind(info.st_mode) or (not directory and info.st_nlink != 1):
        raise ScanError(BAD_GIT)
    return True


def no_redirects(folder):
    # These directories are exposed to Git. Do not traverse links, alternates,
    # partial clones or special files. Only inspect metadata, never blob bodies.
    pending = [(folder, 0)]
    remaining = 500_000
    while pending:
        path, depth = pending.pop()
        if depth > 64:
            raise ScanError(BAD_GIT)
        with os.scandir(path) as entries:
            for item in entries:
                remaining -= 1
                if (remaining < 0 or item.is_symlink() or item.name.endswith(".promisor")
                        or item.name in {"alternates", "http-alternates"}):
                    raise ScanError(BAD_GIT)
                meta = item.stat(follow_symlinks=False)
                if meta.st_uid != os.getuid():
                    raise ScanError(BAD_GIT)
                if stat.S_ISDIR(meta.st_mode):
                    pending.append((item.path, depth + 1))
                elif not stat.S_ISREG(meta.st_mode) or meta.st_nlink != 1:
                    raise ScanError(BAD_GIT)


@contextmanager
def isolated_git():
    global _GIT_DIR
    if not sys.platform.startswith("linux") or sys.version_info < (3, 10):
        raise ScanError("请使用 WSL / Linux 和 Python 3.10 或更高版本。")
    project = Path.cwd()
    original = project / ".git"
    checked_meta(project, directory=True)
    checked_meta(original, directory=True)
    checked_meta(original / "HEAD")
    for name in ("refs", "objects"):
        checked_meta(original / name, directory=True)
        no_redirects(original / name)
    if os.path.lexists(original / "commondir"):
        raise ScanError(BAD_GIT)
    temp = Path(os.environ.get("TMPDIR") or "/tmp")
    if (not temp.is_absolute() or temp == Path("/") or temp.resolve() != temp
            or temp.is_relative_to(project) or not temp.is_dir()
            or (temp.stat().st_mode & 0o022 and not temp.stat().st_mode & stat.S_ISVTX)):
        raise ScanError("请使用项目外、可信且不含链接的本机临时目录。")
    with TemporaryDirectory(prefix="atlas-git-", dir=temp) as scratch:
        root = Path(scratch)
        # HEAD must be a real file. A symlink is itself a Git reference.
        with (original / "HEAD").open("rb") as head:
            value = head.read(1025)
        if len(value) > 1024:
            raise ScanError(BAD_GIT)
        (root / "HEAD").write_bytes(value)
        for name in ("objects", "refs"):
            (root / name).symlink_to(original / name, target_is_directory=True)
        for name in ("packed-refs", "index", "shallow"):
            if checked_meta(original / name, optional=True):
                (root / name).symlink_to(original / name)
        if checked_meta(original / "info", directory=True, optional=True):
            if checked_meta(original / "info/exclude", optional=True):
                (root / "info").mkdir()
                (root / "info/exclude").symlink_to(original / "info/exclude")
        _GIT_DIR = scratch
        try:
            yield
        finally:
            _GIT_DIR = None


def git_command(*args):
    # Fixed executable & environment, no shell, smudge, pager, hooks, fsmonitor,
    # lazy fetching or optional index writes. Never call Git diff on worktree files.
    if _GIT_DIR is None:
        raise ScanError(BAD_GIT)
    env = dict(GIT_DIR=_GIT_DIR, GIT_WORK_TREE=str(Path.cwd()), GIT_ALLOW_PROTOCOL="",
               GIT_ATTR_NOSYSTEM="1", PATH="/usr/bin:/bin", LC_ALL="C", GIT_CONFIG_NOSYSTEM="1",
               GIT_CONFIG_GLOBAL=os.devnull, GIT_OPTIONAL_LOCKS="0", GIT_NO_LAZY_FETCH="1",
               GIT_NO_REPLACE_OBJECTS="1", GIT_TERMINAL_PROMPT="0")
    cmd = ["git", "-c", "core.hooksPath=" + os.devnull, "-c", "core.fsmonitor=false",
           "-c", "protocol.allow=never", "-c", "core.untrackedCache=false", *args]
    return cmd, env


def git(*args, payload=None):
    cmd, env = git_command(*args)
    if payload is not None:
        # A bounded batch of either paths (check-ignore) or hashes (cat-file).
        result = subprocess.run(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                input=payload, timeout=15)
        if result.returncode == 0 or (args[0] == "check-ignore" and result.returncode == 1):
            return result.stdout
    else:
        # Stop reading even if a very large monorepo exceeds the listing budget.
        with subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                              stdin=subprocess.DEVNULL) as process:
            timer = Timer(15, process.kill)
            timer.start()
            try:
                data = process.stdout.read(MAX_LIST + 1)
                if len(data) > MAX_LIST:
                    process.kill()
                    raise ScanError("文件清单过大，请缩小 --include 范围。")
                if process.wait() == 0:
                    return data
            finally:
                timer.cancel()
    raise ScanError("Git 读取失败。请核对项目根目录、版本与本地对象。")


def commit(ref):
    if ref is None:
        return None
    if not re.fullmatch(r"[A-Za-z0-9][\w./-]{0,100}(?:[~^]\d{0,4}){0,4}", ref, re.ASCII) or ".." in ref:
        raise ScanError("仅支持本地分支、标签、提交编号及简单祖先引用。")
    sha = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").strip()
    if not re.fullmatch(rb"[0-9a-f]{40}(?:[0-9a-f]{24})?", sha):
        raise ScanError("无法确定提交编号。")
    return sha.decode("ascii")


def listing(scopes, sha=None):
    # Do not use ls-tree -l. Asking for sizes here would open even the Git
    # blobs of credentials, ignored files and unsupported paths.
    command = ["ls-tree", "-rz", sha] if sha else ["ls-files", "--stage", "-z"]
    records = git("--literal-pathspecs", *command, "--", *scopes)
    entries = {}
    for record in records.split(b"\0"):
        if not record:
            continue
        info, raw = record.split(b"\t", 1)
        path = os.fsdecode(raw)
        if not any(s == "." or path == s or path.startswith(s + "/") for s in scopes):
            continue
        mode, *values = info.split()
        safe = mode in (b"100644", b"100755")
        if sha:
            kind, oid = values
            safe = safe and kind == b"blob" and re.fullmatch(rb"[a-f0-9]{40}(?:[a-f0-9]{24})?", oid)
            entries[path] = oid.decode("ascii") if safe else False
        else:
            entries[path] = True if safe and values[-1] == b"0" else False
    return entries


def bounded_blobs(paths, old, new):
    # Only request sizes after checking both snapshots and ignore rules.
    oids = list(dict.fromkeys(oid for name in paths for oid in (old.get(name), new.get(name))
                              if isinstance(oid, str)))
    valid = set()
    if oids:
        data = git("cat-file", "--batch-check", payload=("\n".join(oids) + "\n").encode())
        for oid, line in zip(oids, data.splitlines(), strict=True):
            actual, kind, size = line.split()
            if actual != oid.encode() or kind != b"blob":
                raise ScanError(BAD_GIT)
            if 0 <= int(size) <= MAX_FILE:
                valid.add(oid)
    for path in paths:
        if all(not isinstance(value, str) or value in valid for value in (old.get(path), new.get(path))):
            yield path


def eligible(paths, old, new):
    names = []
    checked = set()
    for path in paths:
        if old.get(path) is False or new.get(path) is False or not allowed(path):
            continue
        # Git check-ignore rejects paths beyond a symlink. Skip even historical
        # entries under those paths, including links pointing inside the repo.
        parents = (*reversed(Path(path).parents),)
        if any(p.is_symlink() for p in (*parents, Path(path))):
            continue
        for parent in parents:
            if parent not in checked and parent.is_dir():
                checked_meta(parent / ".gitignore", optional=True)
                checked.add(parent)
        try:
            path.encode("utf8")
        except UnicodeError:
            continue
        names.append(path)
    for i in range(0, len(names), 64):
        chunk = names[i:i + 64]
        data = b"".join(os.fsencode(path) + b"\0" for path in chunk)
        matches = git("check-ignore", "--no-index", "-z", "--stdin", payload=data)
        ignored = set(matches.split(b"\0"))
        filtered = [path for path in chunk if os.fsencode(path) not in ignored]
        yield from bounded_blobs(filtered, old, new)


def worktree(path):
    # Recheck each component at open time. Do not follow links or block on FIFOs.
    directory = os.open(".", os.O_DIRECTORY)
    try:
        *parents, name = path.split("/")
        for part in parents:
            child = os.open(part, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
            os.close(directory)
            directory = child
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        with os.fdopen(fd, "rb", buffering=0) as handle:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_size > MAX_FILE or info.st_nlink > 1
                    or info.st_uid != os.getuid()):
                raise ValueError
            return handle.read(MAX_FILE + 1)
    except FileNotFoundError:
        return None
    finally:
        os.close(directory)


class Source(list):
    """Keep the raw budget even when displaying a smaller safe projection."""
    def __init__(self, lines, size):
        super().__init__(lines)
        self.size = size


# Configuration never falls back to raw text. Keep the original line indices,
# but synthesize each visible field from a small, typed vocabulary.
MANIFEST_NAMES = {"package.json", "package-lock.json", ".node-version", ".nvmrc", "Dockerfile"}
WORKFLOW_PATH = re.compile(r"\.github/workflows/[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.ya?ml")
PACKAGE_GROUPS = {"dependencies", "devDependencies", "optionalDependencies", "peerDependencies"}


def manifest_path(path):
    if WORKFLOW_PATH.fullmatch(path):
        return not PRIVATE_NAME.search(Path(path).name)
    *parents, name = path.split("/")
    return name in MANIFEST_NAMES and all(part and not part.startswith(".") and
        part.lower() not in SKIP and not PRIVATE_NAME.search(part) for part in parents)


def manifest_version(value):
    # Bounded numeric ranges only. Tags, URLs, aliases, hashes and arbitrary
    # prerelease suffixes are not dependency evidence for this projection.
    if not 0 < len(value) <= 96 or len(value.split()) > 17:
        return False
    number = r"v?[0-9]{1,4}(?:\.(?:[0-9]{1,4}|[xX*])){0,2}"
    for group in value.split("||"):
        tokens = group.split()
        if "-" in tokens:
            if (len(tokens) != 3 or tokens[1] != "-" or not re.fullmatch(number, tokens[0])
                    or not re.fullmatch(number, tokens[2])):
                return False
        elif not tokens or not all(re.fullmatch(r"(?:[~^]|[<>]=?|=)?" + number, t) for t in tokens):
            return False
    return True


def manifest_identifier(name):
    return (re.fullmatch(r"(?:@[a-z0-9][a-z0-9._-]{0,31}/)?[a-z0-9][a-z0-9._-]{0,47}", name)
            and ".." not in name and not PRIVATE_NAME.search(name) and not private(name)
            and not re.search(r"auth|registry|token|npm_|[a-z0-9]{25}", name))


SCRIPT_NAME = r"(?:pre|post)?(?:install|build|test|dev|start|lint|typecheck|prepare|ci)(?::(?:e2e|unit|ci|dev|prod|offline))?"


def manifest_command(value):
    # A whole command must match. Never forward argument tails, variables,
    # redirects, registry settings, chains, shell substitutions or env values.
    if re.fullmatch(rf"(?:(?:npm|pnpm|yarn) (?:ci|install|test|run {SCRIPT_NAME})"
                    r"|npm ci --ignore-scripts|pnpm install --frozen-lockfile|yarn install --immutable"
                    r"|vite(?: build)?|(?:vue-)?tsc --noEmit|playwright test|vitest run|node --version)", value):
        return value
    cmd = value.replace("\\", "/")
    entry = re.fullmatch(r"(node )?(?:\./)?((?:[\w.-]+/){0,5}[\w.-]+\.(?:[cm]?[jt]s|cmd))", cmd, re.ASCII)
    if not entry or bool(entry[1]) == entry[2].endswith(".cmd"):
        return None
    if all(manifest_identifier(part.lower()) and part.lower() not in SKIP for part in entry[2].split("/")):
        return (entry[1] or "") + entry[2]
    return None


def manifest_json(text):
    """Validate JSON first, then locate values structurally, not by string search."""
    from bisect import bisect_right

    def unique(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError
        return result

    def invalid(_):
        raise ValueError

    decoder = json.JSONDecoder(object_pairs_hook=unique, parse_constant=invalid)
    if not isinstance(decoder.decode(text), dict):
        raise ValueError
    starts = [0] + [m.end() for m in re.finditer("\n", text)]
    skip = re.compile(r"[\s,:]*").match

    def fields(start, prefix):
        pos = skip(text, start + 1).end()
        while text[pos] != "}":
            name, end = decoder.raw_decode(text, pos)
            key = prefix + (name,)
            offset = skip(text, end).end()
            value, end = decoder.raw_decode(text, offset)
            pos = skip(text, end).end()
            if prefix == ("packages",) and name.startswith("node_modules/") and isinstance(value, dict):
                # A link or another package cannot establish the requested
                # package's version. Never follow a link into its target.
                package = name.removeprefix("node_modules/")
                if value.get("link", False) is not False or value.get("name", package) != package:
                    continue
            if isinstance(value, dict) and len(key) < 4:
                yield from fields(offset, key)
            elif isinstance(value, str) and value.isascii() and value.isprintable():
                yield key, value, bisect_right(starts, offset)

    return list(fields(skip(text).end(), ()))


def package_fields(text, lock):
    fields = manifest_json(text)
    prefix = ("packages", "") if lock else ()
    direct = set()
    for key, value, line in fields:
        if key[:len(prefix)] != prefix:
            continue
        path = key[len(prefix):]
        if path in (("engines", "node"), ("engines", "npm"), ("volta", "node")) and manifest_version(value):
            yield line, ".".join(path), value
        elif path == ("packageManager",) and re.fullmatch(r"(?:npm|pnpm|yarn)@[0-9]{1,4}(?:\.[0-9]{1,4}){1,2}", value):
            yield line, "packageManager", value
        elif len(path) == 2 and path[0] in PACKAGE_GROUPS and manifest_identifier(path[1]):
            if manifest_version(value):
                direct.add(path[1])
                yield line, ".".join(path), value
        elif not lock and len(path) == 2 and path[0] == "scripts" and re.fullmatch(SCRIPT_NAME, path[1]):
            command = manifest_command(value)
            if command:
                yield line, ".".join(path), command
    if lock:
        for key, value, line in fields:
            if (len(key) >= 3 and key[0] == "packages" and key[1].startswith("node_modules/")
                    and key[2:] in (("version",), ("engines", "node")) and manifest_version(value)):
                name = key[1].removeprefix("node_modules/")
                if name in direct:
                    yield line, "lock." + name + "." + ".".join(key[2:]), value


def workflow_fields(lines):
    # Strict indentation subset of GitHub Actions. No YAML loader, dynamic
    # expression evaluation, aliases, multiline scripts or environment values.
    stack = []
    setup = False
    for line, raw in enumerate(lines, 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" "))
        while stack and stack[-1][0] >= indent:
            stack.pop()
        path = [item[1] for item in stack]
        entry = re.fullmatch(r"(- +)?([A-Za-z0-9_-]+):(?: +(.*))?", raw[indent:])
        if not entry:
            stack.append((indent, "?"))
            continue
        bullet, key, value = entry.groups()
        if bullet:
            if len(path) != 3 or path[0] != "jobs" or path[2] != "steps":
                stack.append((indent, "?"))
                continue
            setup = False
            stack.append((indent, "-"))
            path.append("-")
            indent += len(bullet)
        stack.append((indent, key if not value else "?"))
        if not value or path[:1] != ["jobs"] or len(path) < 2 or "?" in path:
            continue
        value = value.strip()
        if path[2:] == ["strategy", "matrix"] and key in ("node-version", "node"):
            if value.startswith("[") and value.endswith("]"):
                versions = [v.strip() for v in value[1:-1].split(",")]
                versions = [v[1:-1] if len(v) >= 2 and v[0] in "'\"" and v[-1] == v[0] else v
                            for v in versions]
                if 1 <= len(versions) <= 12 and all(manifest_version(v) for v in versions):
                    yield line, "matrix." + key, ", ".join(versions)
            continue
        if len(value) >= 2 and value[0] in "'\"" and value[-1] == value[0]:
            value = value[1:-1]
        if path[2:] == ["steps", "-"]:
            if key == "uses":
                setup = bool(re.fullmatch(r"actions/setup-node@v[0-9]{1,2}(?:\.[0-9]{1,3}){0,2}", value))
                if setup:
                    yield line, "uses", value
            elif key == "run":
                command = manifest_command(value)
                if command:
                    yield line, "run", command
        elif setup and path[2:] == ["steps", "-", "with"]:
            if key == "node-version" and manifest_version(value):
                yield line, key, value
            elif key == "node-version" and (ref := re.fullmatch(r"\$\{\{ *(matrix\.node(?:-version)?) *\}\}", value)):
                yield line, key, ref[1]
            elif key == "node-version-file" and value in (".nvmrc", ".node-version", "package.json"):
                yield line, key, value


def docker_fields(lines):
    for line, raw in enumerate(lines, 1):
        if "<<" in raw or raw.rstrip().endswith(("\\", "`")):
            return  # Unknown continuation or heredoc. Do not inspect its body.
        source = raw.strip()
        image = re.fullmatch(r"FROM +(node:[0-9]{1,4}(?:\.[0-9]{1,4}){0,2}"
                             r"(?:-(?:slim|alpine|bookworm|bullseye|trixie)(?:-slim)?)?)(?: +AS +[\w.-]+)?", source)
        if image:
            yield line, "FROM", image[1]
        elif source.startswith("RUN "):
            command = manifest_command(source[4:].strip())
            if command:
                yield line, "RUN", command


def manifest_lines(path, lines):
    empty = [""] * max(1, len(lines))
    if not manifest_path(path):
        raise ValueError
    name = Path(path).name
    if name in (".node-version", ".nvmrc"):
        if len(lines) == 1 and re.fullmatch(r"v?[0-9]{1,4}(?:\.(?:[0-9]{1,4}|x)){0,2}", lines[0].strip()):
            return ["node = " + lines[0].strip()]
        return empty
    try:
        if name in ("package.json", "package-lock.json"):
            fields = package_fields("\n".join(lines), name == "package-lock.json")
        elif name == "Dockerfile":
            fields = docker_fields(lines)
        else:
            fields = workflow_fields(lines)
        result = empty.copy()
        for line, key, value in fields:
            projected = key + " = " + value
            if private(projected) or len(result[line - 1]) + len(projected) > 1197:
                return empty
            result[line - 1] += (" ; " if result[line - 1] else "") + projected
        return result
    except (ValueError, RecursionError, OverflowError):
        return empty


def mask_forwarding(text):
    # Only a plain keyword forwarding an identically named attribute is safe
    # to replace. Parse offsets are UTF-8 bytes. Strings, calls and assignments
    # must still pass the original credential filter, as must the other side.
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            tree = ast.parse(text)
        except (SyntaxError, RecursionError, ValueError, OverflowError):
            return text
    lines = text.encode().split(b"\n")
    for kw in ast.walk(tree):
        if not isinstance(kw, ast.keyword) or kw.arg not in ("cookies", "cookie", "token", "password"):
            continue
        value = kw.value
        if (not isinstance(value, ast.Attribute) or value.attr != kw.arg or
                not isinstance(value.value, ast.Name) or kw.lineno != kw.end_lineno):
            continue
        line = lines[kw.lineno - 1]
        start, end = kw.col_offset, kw.end_col_offset
        if re.fullmatch(rb"\w+\s*=\s*\w+\.\w+", line[start:end]):
            lines[kw.lineno - 1] = line[:start] + b"**REDACTED".ljust(end - start) + line[end:]
    return b"\n".join(lines).decode()


HTTP = ("GET", "POST", "PATCH", "PUT", "DELETE")
ROUTE_PATH = r"/(?:api|v[0-9]{1,3})/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+/?"
# Match the browser's ASCII word boundaries. Han text may abut the verb.
ROUTE_TASK = re.compile(r"(?<!(?a:[\w.]))(" + "|".join(HTTP) + r")\s+(" + ROUTE_PATH + r")(?=$|[\s,，。；？])", re.I)
ENV_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
PRIVATE_ENV = re.compile(r"passw|pwd|token|key|secret|credential|cookie|auth|session|database_url|private|cert|"
                         r"(?:github[_]pat_|gh[pousr]_|AKIA|AIza)[\w-]{12,}|[A-Za-z0-9]{32}", re.I)


def route_key(method, path):
    # Local lookup key only. A digest of a common route is guessable.
    return "a" + hashlib.sha256(f"{method} {path}".encode()).hexdigest()[:24]


def normalize_task(task):
    """Explicit method + bounded path is accepted only in its projected form."""
    def project(match):
        method, path = match[1].upper(), match[2]
        if len(path) > 240 or any(PRIVATE_NAME.search(part) for part in path.split("/")):
            raise ScanError("请删除敏感路径。")
        return method + " @" + route_key(method, path)

    if len(task) > 500 or UNSAFE.search(task) or PRIVATE_VALUE.search(unicodedata.normalize("NFKC", task)):
        raise ScanError("任务描述过长或可能含有凭据、绝对路径。")
    try:
        if project_env(task) != task:
            raise ValueError
    except ValueError:
        raise ScanError("任务仅可引用环境变量名称，不可包含默认值或赋值。") from None
    task = ROUTE_TASK.sub(project, task)
    if len(task) > 500 or private(task) or re.search(r"/(?:api|v[0-9]+)/", task, re.I):
        raise ScanError("任务描述过长或可能含有凭据、绝对路径。")
    return task


def environment_name(name):
    return isinstance(name, str) and ENV_NAME.fullmatch(name) and not PRIVATE_ENV.search(name) and not private(name)


ENV_REFERENCE = re.compile(
    r"""(?P<get>\bos\s*\.\s*(?:getenv|environ\s*\.\s*get)\s*\(\s*)(['"])(?P<arg>[\w]+)\2"""
    r"""|(?P<sub>(?:\bos\s*\.\s*environ|\b(?:process|import\.meta)\s*\.\s*env)\s*\[\s*)(['"])(?P<key>\w+)\5\s*\]"""
    r"""|(?P<prop>\b(?:process|import\.meta)\s*\.\s*env\s*\.\s*)(?P<attr>\w+)""")
ENV_DEFAULT = re.compile(r"""(?:'[^'\\\n]*'|"[^"\\\n]*"|[0-9]+|None|true|false|null)(?![\w.])""")
ENV_ACCESS = re.compile(r"\bos\s*\.\s*(?:getenv(?=\s*\()|environ\s*\.\s*get(?=\s*\()|environ(?=\s*\[))"
                        r"|\b(?:process|import\.meta)\s*\.\s*env(?=\s*(?:\.|\[|\?\.))")
ENV_DYNAMIC = re.compile(r"(?:(?:os\s*\.\s*(?:getenv|environ\s*\.\s*get))\s*\(\s*[A-Za-z_]\w*\s*\)"
                         r"|(?:os\s*\.\s*environ|(?:process|import\.meta)\s*\.\s*env)\s*\[\s*[A-Za-z_]\w*\s*\])")
ENV_WRITE = re.compile(r"\s*(?:=(?!=)|[-+|?:&*/%^]+?=)")
ENV_FALLBACK = re.compile(r"\s*(?:\|\||\?\?|\bor\b)\s*")
ENV_TAIL = re.compile(r"[ \t]*(?:$|[\n\r,;)\]}#]|//)")
ENV_PARENS = re.compile(r"(?:\s*\))*")


def project_env(text):
    """Never consult the host environment. Omit sensitive identifiers and
    source defaults. Refuse writes or complex fallbacks rather than exposing
    the right hand side in a second excerpt (including in the old version)."""
    # Computed access to the environment container is not part of the
    # supported grammar. Do not leave its defaults or writes in the source.
    if re.search(r"\b(?:process|import\s*\.\s*meta)\s*(?:\?\.\s*)?\[", text):
        raise ValueError
    if not re.search(r"\b(?:process|import\.meta|os)\s*\??\.\s*(?:getenv|putenv|env(?:iron)?)\b", text):
        return text
    if re.search(r"\bos\s*\.\s*(?:putenv|environ\s*\.\s*(?:update|setdefault))\s*\("
                 r"|\b(?:process|import\.meta)\s*\?\.\s*env\b"
                 r"|\bObject\.(?:assign|defineProperty)\s*\(\s*process\s*\.\s*env\b"
                 r"|\{[^{}\n]*=[^{}\n]*\}\s*=\s*process\s*\.\s*env\b"
                 r"|(?:\bos\s*\.\s*environ|\bprocess\s*\.\s*env)\s*=(?!=)", text):
        raise ValueError
    edits = {}
    for access in ENV_ACCESS.finditer(text):
        match = ENV_REFERENCE.match(text, access.start())
        if not match:
            dynamic = ENV_DYNAMIC.match(text, access.start())
            if not dynamic:
                raise ValueError
            pos = ENV_PARENS.match(text, dynamic.end()).end()
            if ENV_WRITE.match(text, pos) or ENV_FALLBACK.match(text, pos):
                raise ValueError
            continue  # Simple dynamic reads remain unresolved, never guess a name.
        name = "arg" if match["get"] else "key" if match["sub"] else "attr"
        if not environment_name(match[name]):
            edits[match.start(name)] = (match.end(name), "REDACTED_SECRET")
        pos = match.end()
        if match["get"]:
            if default := re.compile(r"\s*,\s*").match(text, pos):
                value = ENV_DEFAULT.match(text, default.end())
                if not value or not re.compile(r"\s*\)").match(text, value.end()):
                    raise ValueError
                edits[value.start()] = (value.end(), "'[default]'")
                pos = value.end()
            closing = re.compile(r"\s*\)").match(text, pos)
            if not closing:
                raise ValueError
            pos = closing.end()
        # A fallback can follow any number of enclosing parentheses, or
        # the close of a conversion such as String(process.env.NAME).
        pos = ENV_PARENS.match(text, pos).end()
        if ENV_WRITE.match(text, pos) or re.compile(r"\s*(?:\?(?!\?)|/\*)").match(text, pos):
            raise ValueError
        if fallback := ENV_FALLBACK.match(text, pos):
            value = ENV_DEFAULT.match(text, fallback.end())
            if not value or not ENV_TAIL.match(text, value.end()):
                raise ValueError
            edits[value.start()] = (value.end(), "'[default]'")
    if not edits:
        return text
    pieces, pos = [], 0
    for start, (end, placeholder) in sorted(edits.items()):
        if pos > start:
            raise ValueError
        pieces.extend((text[pos:start], placeholder))
        pos = end
    return "".join([*pieces, text[pos:]])


def safe_code(path, text, analysis):
    extension = Path(path).suffix.lower()
    parser = PARSERS.get(extension)
    if parser is PythonIndex and private(text):
        text = mask_forwarding(text)
    if PRIVATE_VALUE.search(unicodedata.normalize("NFKC", text)):
        raise ValueError
    text = project_env(text)
    # The parser can compare a literal before redaction. Never use this
    # in-memory view for excerpts, cache records, diffs or diagnostics.
    if parser in (PythonIndex, ScriptIndex) or extension == ".vue":
        if re.search(r"/(?:api|v\d+)/", text):
            analysis.extend(text.split("\n"))
    elif private(text):
        raise ValueError
    else:
        return text
    # Remove literal route shapes entirely, never exempt a path from filtering.
    # No queries, escape sequences, operators, absolute host or drive paths.
    text = re.sub(r"""(["'\x60])/(?:api|apps|src|v\d+)/(?:[\w{}.-]+/)*[\w{}.-]*\1""",
                  r"\1[route]\1", text)
    text = re.sub(r"""\x60/(?:api|v\d+)/[\w{}.$/-]{1,240}\x60""", "'[dynamic]'", text)
    if parser is ScriptIndex and private(text):
        # e.g. split(/\r?\n/) looks like a Unix path. Blank the whole literal
        # only in regex positions. Keep strings and comments for the final veto.
        text = JS_MASK.sub(lambda m: "/* regexp */" if m.lastgroup == "regex" and private("(" + m[0]) else m[0], text)
    if private(text):
        raise ValueError
    return text


def source(path, entry):
    if entry is None:
        return None
    data = worktree(path) if entry is True else git("cat-file", "blob", entry)
    if data is None:
        return None
    return decode_source(path, data)


def decode_source(path, data):
    """One filter for the worktree, committed files and streamed Git blobs."""
    text = data.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
    if len(data) > MAX_FILE or UNSAFE.search(text) or any(len(line) > 4096 for line in text.split("\n")):
        raise ValueError
    manifest = manifest_path(path)
    analysis = []
    if not manifest:
        text = safe_code(path, text, analysis)
    lines = text.split("\n")
    if len(lines) > 1 and not lines[-1]:
        lines.pop()
    if len(lines) > 4096 or any(len(line) > 4096 for line in lines):
        raise ValueError
    if manifest:
        lines = manifest_lines(path, lines)
        if private("\n".join(lines)):
            raise ValueError
    projected = Source(lines, len(data))
    projected.analysis = analysis[:len(lines)]
    return projected


@dataclass(frozen=True)
class Symbol:
    kind: str
    name: str
    first: int
    last: int


@dataclass(frozen=True)
class Use:
    scope: tuple
    name: str
    kind: str
    line: int
    # A literal reference interpreted within the selected in-memory index.
    module: str | None = None


class Index:
    """Local qualified names with occurrence numbers pair successive versions."""

    def __init__(self, path, lines, parser):
        self.parser = parser
        self.symbols = {(): Symbol("file", Path(path).name, 1, len(lines))}
        self.imports = {}
        self.bindings = {}
        self.exports = {}
        self.shadowed = set()
        self.uses = []
        self.signals = defaultdict(list)
        self.route_counts = Counter()
        self.counts = Counter()
        self.truncated = False

    def signal(self, scope, kind, line, **fields):
        signal = dict(kind=kind, line=line, **fields)
        if kind == "route":
            self.route_counts[fields["key"]] += 1
        if len(self.signals[scope]) >= 32:
            self.truncated = True
        elif signal not in self.signals[scope]:
            self.signals[scope].append(signal)

    def endpoint(self, scope, kind, line, method, route, binding="literal"):
        if not isinstance(route, str) or len(route) > 240 or not re.fullmatch(ROUTE_PATH, route):
            self.signal(scope, "unknown", line)
            return
        self.signal(scope, kind, line, method=method, key=route_key(method, route), binding=binding)

    def define(self, scope, node):
        if len(scope) >= 8 or len(self.symbols) >= MAX_NODES:
            self.truncated = True
            return None
        key = (scope, node.kind, node.name)
        self.counts[key] += 1
        qualified = (*scope, (node.kind, node.name, self.counts[key]))
        self.symbols[qualified] = node
        return qualified


def expression(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        prefix = expression(node.value)
        if prefix:
            return prefix + "." + node.attr
    return ""


class PythonIndex(Index, ast.NodeVisitor):
    def __init__(self, path, lines):
        super().__init__(path, lines, "ast")
        self.scope = ()
        self.routes = {}
        self.clients = set()
        self.constants = {}
        self.package = path.split("/")[:-1]
        # Do not let parser warnings echo lines from a selected file to stderr.
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            tree = ast.parse("\n".join(lines))
        # Only a direct construction is recognised. Prefixes, dynamic router
        # options and multiple bindings cannot establish a literal endpoint.
        for item in tree.body:
            if not (isinstance(item, ast.Assign) and len(item.targets) == 1
                    and isinstance(item.targets[0], ast.Name)):
                continue
            name = item.targets[0].id
            if name in self.routes:
                self.routes[name] = False
            elif isinstance(item.value, ast.Call):
                constructor = expression(item.value.func).split(".")[-1]
                if constructor in ("APIRouter", "FastAPI"):
                    self.routes[name] = all(kw.arg not in ("prefix", None) for kw in item.value.keywords)
                if constructor == "TestClient":
                    self.clients.add(name)
        self.visit(tree)

    def visit_FunctionDef(self, node):
        kind = "class" if isinstance(node, ast.ClassDef) else "function"
        routes = []
        if kind == "function":
            for decorator in node.decorator_list:
                if not isinstance(decorator, ast.Call):
                    continue
                owner, _, method = expression(decorator.func).rpartition(".")
                if owner in self.routes and method.upper() in HTTP:
                    value = decorator.args[0] if decorator.args else None
                    url = value.value if self.routes[owner] and isinstance(value, ast.Constant) else None
                    routes.append((decorator.lineno, method.upper(), url))
        first = routes[0][0] if routes else node.lineno
        scope = self.define(self.scope, Symbol(kind, node.name, first, node.end_lineno))
        if scope:
            self.scope = scope
            for line, method, url in routes:
                self.endpoint(scope, "route", line, method, url)
            previous = self.constants
            self.constants = {}
            if node.name.startswith("test_") and kind == "function":
                # Top-level single assignment only, and never resolve through
                # shadowing, reassignment or a condition in the test body.
                stores = Counter(n.id for n in ast.walk(node) if isinstance(n, ast.Name)
                                 and isinstance(n.ctx, (ast.Store, ast.Del)))
                for stmt in node.body:
                    if (isinstance(stmt, ast.Assign) and len(stmt.targets) == 1
                            and isinstance(stmt.targets[0], ast.Name) and stores[stmt.targets[0].id] == 1
                            and isinstance(stmt.value, ast.Constant) and isinstance(stmt.value.value, str)):
                        self.constants[stmt.targets[0].id] = (stmt.lineno, stmt.value.value)
            self.generic_visit(node)
            self.constants = previous
            self.scope = scope[:-1]

    visit_ClassDef = visit_AsyncFunctionDef = visit_FunctionDef

    def visit_Import(self, node):
        for alias in node.names:
            name = alias.asname or alias.name.partition(".")[0]
            if (self.scope, name) in self.imports:
                self.shadowed.add((self.scope, name))
            self.imports[self.scope, name] = alias.name if alias.asname else name
            self.uses.append(Use(self.scope, alias.name, "import", alias.lineno))

    def visit_ImportFrom(self, node):
        if node.level > len(self.package):
            # A relative import cannot climb above its package. In particular
            # it must not silently turn into an absolute import of a namesake.
            for alias in node.names:
                self.shadowed.add((self.scope, alias.asname or alias.name))
                self.uses.append(Use(self.scope, "", "import", alias.lineno))
            return
        prefix = self.package[:len(self.package) - node.level + 1] if node.level else []
        if node.module:
            prefix.append(node.module)
        for alias in node.names:
            target = ".".join([*prefix, alias.name])
            name = alias.asname or alias.name
            if (self.scope, name) in self.imports:
                self.shadowed.add((self.scope, name))
            self.imports[self.scope, name] = target
            self.uses.append(Use(self.scope, target, "import", alias.lineno))

    def visit_Call(self, node):
        name = expression(node.func)
        self.uses.append(Use(self.scope, name, "call", node.func.lineno))
        arg = node.args[0] if node.args else None
        if name in ("os.getenv", "os.environ.get"):
            if isinstance(arg, ast.Constant) and environment_name(arg.value):
                self.signal(self.scope, "env", node.lineno, name=arg.value)
            else:
                self.signal(self.scope, "unknown", node.lineno)
        if self.scope and self.scope[-1][1].startswith("test_"):
            receiver, _, verb = name.rpartition(".")
            if verb.upper() in HTTP and (receiver in self.clients or receiver.endswith("client")
                                         or getattr(self, "http_assertion", None) is node):
                if isinstance(arg, ast.Constant):
                    self.endpoint(self.scope, "test", node.lineno, verb.upper(), arg.value)
                elif isinstance(arg, ast.Name) and arg.id in self.constants:
                    assignment, path = self.constants[arg.id]
                    if assignment < node.lineno:
                        self.endpoint(self.scope, "test", node.lineno, verb.upper(), path, "variable")
                else:
                    self.signal(self.scope, "unknown", node.lineno)
        # A script path in a process argument list is a reference, not proof
        # the process ran. Never read the path or search outside selected files.
        if (name in ("subprocess.run", "subprocess.Popen", "subprocess.call", "subprocess.check_call",
                     "subprocess.check_output") and node.args and isinstance(node.args[0], (ast.List, ast.Tuple))):
            for arg in node.args[0].elts[:8]:
                if isinstance(arg, ast.Constant) and isinstance(arg.value, str) and allowed(arg.value):
                    self.uses.append(Use(self.scope, "", "reference", arg.lineno, arg.value))
        if not name:
            self.visit(node.func)
        for child in [*node.args, *node.keywords]:
            self.visit(child)

    def visit_arg(self, node):
        self.shadowed.add((self.scope, node.arg))
        self.generic_visit(node)

    def visit_Name(self, node):
        if isinstance(node.ctx, (ast.Store, ast.Del)):
            self.shadowed.add((self.scope, node.id))
        if isinstance(node.ctx, ast.Load):
            self.uses.append(Use(self.scope, node.id, "reference", node.lineno))

    def visit_Subscript(self, node):
        if expression(node.value) == "os.environ" and isinstance(node.ctx, ast.Load):
            if isinstance(node.slice, ast.Constant) and environment_name(node.slice.value):
                self.signal(self.scope, "env", node.lineno, name=node.slice.value)
            else:
                self.signal(self.scope, "unknown", node.lineno)
        self.generic_visit(node)

    def visit_Attribute(self, node):
        name = expression(node)
        if not name:
            if node.attr == "status_code" and isinstance(node.value, ast.Call):
                self.http_assertion = node.value
            self.visit(node.value)
        elif isinstance(node.ctx, ast.Load):
            self.uses.append(Use(self.scope, name, "reference", node.lineno))


JS_MASK = re.compile(
    r"""//[^\n]*|/\*.*?(?:\*/|$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`"""
    r"|(?P<regex>(?:(?<=[=(:,!?;])|(?<==>))[ \t]*/(?![*/])"
    r"(?:\\[^\n]|\[(?:\\[^\n]|[^\\\]\n])*\]|[^/\\\[\n])+/[dgimsuvy]*(?=[\s,;.)}\]]|$))", re.S)
JS_NAME = r"[a-zA-Z_$][\w$]*"
JS_CLASS = re.compile(rf"\bclass\s+({JS_NAME})")
JS_FN = re.compile(rf"\bfunction\s*\*?\s*({JS_NAME})\s*\(")
JS_ARROW = re.compile(rf"\b(?:const|let|var)\s+({JS_NAME})\s*=\s*(?:async\s+)?"
                      rf"(?:{JS_NAME}|\([^)]*\))\s*(?::[^=]+)?=>")
JS_METHOD = re.compile(rf"^\s*(?:(?:public|private|protected|static|async|get|set)\s+)*"
                       rf"({JS_NAME})\s*\([^)]*\)\s*(?::[^{{]+)?\{{")
JS_CALL = re.compile(rf"(?<![\w$.])({JS_NAME}(?:\.{JS_NAME})*)\s*\(")
JS_BIND = re.compile(rf"\b(?:const|let|var)\s+({JS_NAME}|\{{[^{{}}]*\}})\s*=\s*$")
JS_PATH = re.compile(r"""\s*(['"])(\.\.?/[\w./-]+)\1\s*\)""")
JS_MEMBER = re.compile(rf"\s*\.\s*({JS_NAME})")
JS_EXPORT = re.compile(rf"\b(?:module\.)?exports(?:\.({JS_NAME}))?\s*=\s*({JS_NAME}|\{{[^{{}}]*\}})")
# Match syntax in masked text first. Only a simple, relative module literal
# can resolve to a file, but an external binding must still hide a namesake.
ES_IMPORT = re.compile(r"^\s*import\s+([^;]+?)\s+from\b")
ES_PATH = re.compile(r"""\s*(['"])(\.\.?/[\w./-]+)\1\s*;?\s*(?://.*)?$""")
ES_EXPORT = re.compile(r"^\s*export\s*\{([^{}]+)\}\s*;?\s*$")
JS_LOCAL = re.compile(rf"\b(?:const|let|var)\s+({JS_NAME})\b")
JS_KEYWORDS = {"if", "for", "switch", "while", "catch", "function", "return", "throw", "typeof", "await"}
JS_ENV = re.compile(r"(?<![\w$.])(?:process|import\.meta)\.env(?=[.\[])")
JS_ENV_NAME = re.compile(r"""(?:\.([A-Za-z_$][\w$]*)|\[\s*(['"])([^'"]+)\2\s*\])""")
JS_ROUTE = re.compile(r"""\s*(["'])(/[^'"\s]+)\1\s*(?=[,)])""")
JS_VERB = re.compile(r"""\s*,\s*\{\s*method\s*:\s*(['"])([A-Za-z]+)\1\s*,?\s*\}\s*\)""")
TEST_PATH = re.compile(r"(?:^|[/._-])(?:tests?|spec|e2e|__tests__)(?:[/._-]|$)", re.I)


def script_signals(index, scope, path, number, raw, line):
    # Find syntax in comment/string-blanked text. Only then consult the
    # literal at that precise column. Never evaluate JavaScript options.
    for match in JS_ENV.finditer(line):
        found = JS_ENV_NAME.match(raw, match.end())
        name = found and (found[1] or found[3])
        if environment_name(name):
            index.signal(scope, "env", number, name=name)
        else:
            index.signal(scope, "unknown", number)
    for call in JS_CALL.finditer(line):
        if call[1] not in ("fetch", "window.fetch", "globalThis.fetch", "api"):
            continue
        literal = JS_ROUTE.match(raw, call.end())
        if not literal:
            index.signal(scope, "unknown", number)
            continue
        method = "UNKNOWN"
        if call[1] != "api":
            # Omitted options default to GET. Unknown wrappers, dynamic
            # methods, spread options and overrides never establish a verb.
            if raw[literal.end()] == ")":
                method = "GET"
            elif (verb := JS_VERB.match(raw, literal.end())) and verb[2].upper() in HTTP:
                method = verb[2].upper()
        kind = "test" if TEST_PATH.search(path) else "request"
        index.endpoint(scope, kind, number, method, literal[2])


class ScriptIndex(Index):
    """Line and brace heuristic, deliberately never promoted to a parser."""

    def __init__(self, path, lines):
        super().__init__(path, lines, "heuristic")
        masked = JS_MASK.sub(lambda m: re.sub(r"[^\n]", " ", m[0]), "\n".join(lines))
        self.module_imports = False
        stack, scope, depth = [], (), 0
        for number, line in enumerate(masked.split("\n"), 1):
            raw = lines[number - 1]
            if not scope:
                if imported := ES_IMPORT.match(line):
                    self.module_imports = True
                    self.es_import(path, number, raw, imported)
                    continue
                if exported := ES_EXPORT.match(line):
                    for original, public in self.es_names(exported[1]):
                        self.exports["" if public == "default" else public] = original
                    continue
            declaration = JS_CLASS.search(line) or JS_FN.search(line) or JS_ARROW.search(line)
            if not declaration and self.symbols[scope].kind == "class":
                declaration = JS_METHOD.match(line)
            current = scope
            if declaration and declaration[1] not in JS_KEYWORDS:
                kind = "class" if declaration.re is JS_CLASS else "function"
                node = self.define(scope, Symbol(kind, declaration[1], number, number))
                if node:
                    current = node
                    if not scope and re.match(r"\s*export\s+", line):
                        self.exports["" if "default" in line[:declaration.start()] else declaration[1]] = declaration[1]
                    # A parameter takes precedence over an imported binding.
                    tail = line[declaration.end(1):]
                    if declaration.re is JS_ARROW:
                        tail = re.sub(r"^\s*=\s*(?:async\s+)?", "", tail)
                    params = re.match(rf"\s*(?:\(([^()]*)\)|({JS_NAME})\s*=>)", tail)
                    if params:
                        for arg in (params[1] or params[2] or "").split(","):
                            # Conservatively block destructuring aliases too.
                            for parameter in re.findall(JS_NAME, arg.partition("=")[0]):
                                self.shadowed.add((current, parameter))
                    if declaration.re is JS_METHOD or "{" in line[declaration.end():]:
                        stack.append((scope, depth))
                        scope = node
            if not scope:
                exported = JS_EXPORT.search(line)
                if exported:
                    if exported[2].startswith("{"):
                        for key, name in self.pairs(exported[2]):
                            self.exports[key] = name
                    else:
                        self.exports[exported[1] or ""] = exported[2]
            script_signals(self, current, path, number, raw, line)
            for match in JS_CALL.finditer(line):
                if match[1] == "require":
                    self.require(path, current, number, raw, line, match)
                elif match[1] not in JS_KEYWORDS and (not declaration or match.start(1) != declaration.start(1)):
                    self.uses.append(Use(current, match[1], "call", number))
            for local in JS_LOCAL.finditer(line):
                if (declaration and declaration.start(1) == local.start(1)) or (current, local[1]) in self.bindings:
                    continue
                self.shadowed.add((current, local[1]))
            depth += line.count("{") - line.count("}")
            while stack and depth <= stack[-1][1]:
                node = self.symbols[scope]
                self.symbols[scope] = Symbol(node.kind, node.name, node.first, number)
                scope, _ = stack.pop()
        if depth != 0:
            raise ValueError

    @staticmethod
    def es_names(text):
        for part in text.split(","):
            match = re.fullmatch(rf"\s*({JS_NAME})(?:\s+as\s+({JS_NAME}))?\s*", part)
            if match:
                yield match[1], match[2] or match[1]

    def bind(self, scope, alias, module, original):
        if (scope, alias) in self.bindings:
            self.shadowed.add((scope, alias))
        self.bindings[scope, alias] = module, original

    def es_import(self, path, number, raw, match):
        clause = match[1].strip()
        if clause.startswith("type "):
            return
        literal = ES_PATH.match(raw, match.end())
        module = posixpath.normpath(posixpath.join(posixpath.dirname(path), literal[2])) if literal else ""
        self.uses.append(Use((), "", "import", number, module))
        if default := re.fullmatch(rf"({JS_NAME})(?:\s*,\s*(.+))?", clause):
            self.bind((), default[1], module, "default")
            clause = default[2] or ""
        if star := re.fullmatch(rf"\*\s+as\s+({JS_NAME})", clause):
            self.bind((), star[1], module, "*")
        elif clause.startswith("{") and clause.endswith("}"):
            for original, alias in self.es_names(clause[1:-1]):
                self.bind((), alias, module, original)

    @staticmethod
    def pairs(text):
        for item in text[1:-1].split(","):
            match = re.fullmatch(rf"\s*({JS_NAME})(?:\s*:\s*({JS_NAME}))?\s*", item)
            if match:
                yield match[1], match[2] or match[1]

    def require(self, path, scope, number, raw, line, match):
        # Never ask Node to resolve a module. Dynamic/third-party imports are
        # deliberately left unresolved and block global same-name guesses.
        literal = JS_PATH.match(raw, match.end())
        module = posixpath.normpath(posixpath.join(posixpath.dirname(path), literal[2])) if literal else ""
        self.uses.append(Use(scope, "", "import", number, module))
        member = JS_MEMBER.match(line, literal.end()) if literal else None
        name = member[1] if member else ""
        called = literal and re.match(r"\s*\(", line[member.end() if member else literal.end():])
        if called:
            self.uses.append(Use(scope, name, "call", number, module))
        binding = JS_BIND.search(line[:match.start()])
        if binding:
            names = self.pairs(binding[1]) if binding[1].startswith("{") else [(name, binding[1])]
            for original, alias in names:
                self.bind(scope, alias, "" if called else module, original)


PARSERS = {".py": PythonIndex, ".pyi": PythonIndex,
           **dict.fromkeys((".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"), ScriptIndex)}


def parse(path, lines):
    if lines is None:
        return None
    try:
        if manifest_path(path):
            index = Index(path, lines, "manifest" if any(lines) else "unparsed")
            for number, line in enumerate(lines, 1):
                for field in line.split(" ; "):
                    script = re.fullmatch(r"scripts\.[\w.:-]+ = (?:node )?([\w./-]+)", field)
                    if script and Path(script[1]).suffix in PARSERS:
                        target = posixpath.normpath(posixpath.join(posixpath.dirname(path), script[1]))
                        index.uses.append(Use((), "", "reference", number, target))
            return index
        extension = Path(path).suffix.lower()
        parser = PARSERS.get(extension)
        material = getattr(lines, "analysis", None) or lines
        if parser:
            return parser(path, material)
        index = Index(path, lines, "unparsed")
        if extension == ".vue":
            # Inspect only a simple, self-contained script block. Keep the
            # component unparsed instead of inferring template or SFC bindings.
            block = False
            code = []
            for row in material:
                code.append(row if block else "")
                if re.fullmatch(r"""\s*<script(?:\s+(?:setup|lang=["'](?:ts|js)["'])){0,2}\s*>\s*""", row):
                    block = True
                elif row.strip() == "</script>":
                    block = False
                    code[-1] = ""
            if not block:
                masked = JS_MASK.sub(lambda m: re.sub(r"[^\n]", " ", m[0]), "\n".join(code))
                for number, line in enumerate(masked.split("\n"), 1):
                    if line.strip():
                        script_signals(index, (), path, number, material[number-1], line)
        return index
    except (SyntaxError, ValueError, RecursionError, OverflowError):
        return Index(path, lines, "unparsed")


def excerpt(lines, changed, first, last):
    # Inclusive spans, never cut a line when the next window can show it whole.
    end = first
    size = len(lines[first - 1])
    while end < min(last, first + 31) and size + len(lines[end]) + 1 <= 1200:
        size += 1 + len(lines[end])
        end += 1
    while end > first and not lines[end - 1]:
        end -= 1
    code = "\n".join(lines[first - 1:end])[:1200]
    return dict(line=first, end=end, code=code, changed=[i for i in range(first, end + 1) if i in changed])


def windows(symbol, lines, changed):
    # Keep the historical first-hunk anchor. Additional disjoint windows retain
    # both earlier declarations and later changes, references and entry points.
    start, last = symbol.first, symbol.last
    anchor = next((i for i in range(start, last + 1) if i in changed), None)
    if anchor is None:
        anchor = next((i for i in range(start, last + 1) if lines[i - 1]), start)
    first = max(start, anchor - 4)
    while first < anchor and (not lines[first - 1] or len("\n".join(lines[first - 1:anchor])) > 1200):
        first += 1
    primary = excerpt(lines, changed, first, last)
    yield primary
    for i, stop in ((start, first - 1), (primary["end"] + 1, last)):
        while i <= stop:
            if not lines[i - 1].strip():
                i += 1
                continue
            part = excerpt(lines, changed, i, stop)
            yield part
            i = part["end"] + 1


def changes(before, after):
    old, new = set(), set()
    for tag, i, j, x, y in difflib.SequenceMatcher(None, before or [], after or []).get_opcodes():
        if tag != "equal":
            old.update(range(i + 1, j + 1))
            new.update(range(x + 1, y + 1))
    return old, new


def projection_changes(before, after):
    # Ignore raw lines hidden by the projection. Blank padding would otherwise
    # make a moved field look like a change, especially in large lock files.
    old = {i: value for i, value in enumerate(before or (), 1) if value}
    new = {i: value for i, value in enumerate(after or (), 1) if value}
    left, right = changes(list(old.values()), list(new.values()))
    return ({n for i, n in enumerate(old, 1) if i in left},
            {n for i, n in enumerate(new, 1) if i in right})


class Graph:
    def __init__(self, task=""):
        self.nodes = []
        self.edges = []
        self.groups = {}
        self.files = {}
        self.ids = {}
        self.local = defaultdict(list)
        self.qualified = defaultdict(list)
        self.suffixes = defaultdict(list)
        self.names = defaultdict(list)
        self.file_by_id = {}
        self.truncated = False
        self.unresolved = 0
        self.use_budget = 60_000
        self.signal_budget = 6000
        self.extra_budget = 2 * 1024**2
        self.omitted = 0
        self.terms = set(re.findall(r"[^\W_]{2,}", task.casefold()))

    def excerpts(self, node, side, symbol, lines, changed, links):
        main, *extra = windows(symbol, lines, changed)
        node[side] = main

        def priority(window):
            text = window["code"].casefold()
            linked = any(i in links for i in range(window["line"], window["end"] + 1))
            hits = sum(word in text for word in self.terms)
            return (bool(window["changed"]), hits, linked, "engines.node" in text,
                    window["line"] == symbol.first)

        keep = []
        for window in sorted(extra, key=priority, reverse=True):
            size = len(json.dumps(window, ensure_ascii=False).encode()) + 24
            if len(keep) < 6 and self.extra_budget >= size:
                self.extra_budget -= size
                keep.append(window)
            else:
                self.omitted += 1
        if keep:
            node[side + "More"] = sorted(keep, key=lambda window: window["line"])

    def node(self, name, kind, path, parser, parent=None):
        key = f"n{len(self.nodes) + 1}"
        node = dict(id=key, name=name[:128], kind=kind, path=path, parser=parser)
        if parent:
            node["parent"] = parent
            self.edges.append(dict(source=parent, target=key, kind="contains",
                                   confidence="inferred" if parser == "heuristic" else "certain"))
        self.nodes.append(node)
        return node

    def add(self, path, before, after, compare):
        old = parse(path, before)
        new = parse(path, after)
        left, right = set(), set()
        if compare and manifest_path(path):
            if new and old and (new.parser == "unparsed" or old.parser == "unparsed"):
                # An unreadable version does not establish an addition/deletion.
                new.parser = "unparsed"
            else:
                left, right = projection_changes(before, after)
        elif compare:
            left, right = changes(before, after)
        refs = defaultdict(set)
        if new:
            for scope, signals in new.signals.items():
                refs[scope].update(s["line"] for s in signals)
            for use in new.uses:
                if use.module or (use.scope, use.name) in new.bindings:
                    refs[use.scope].add(use.line)
        folder = str(Path(path).parent)
        if folder not in self.groups:
            self.groups[folder] = self.node(Path(folder).name or "root", "module", folder, "group")["id"]
        self.files[path] = new
        symbols = old.symbols if old else {}
        active = new.symbols if new else {}
        if new:
            if new.parser == "unparsed":
                self.unresolved += 1
            if len(new.uses) > self.use_budget:
                self.truncated = True
                del new.uses[self.use_budget:]
            self.use_budget -= len(new.uses)
        module = str(Path(path).with_suffix("")).replace("/", ".").removesuffix(".__init__")
        if any(index and index.truncated for index in (new, old)):
            self.truncated = True
        for scope, symbol in (active | symbols).items():
            if len(self.nodes) >= MAX_NODES:
                self.truncated = True
                return
            parent = self.ids[path, scope[:-1]] if scope else self.groups[folder]
            parser = new.parser if scope in active else old.parser
            node = self.node(symbol.name, symbol.kind, path, parser, parent)
            key = node["id"]
            self.ids[path, scope] = key
            if scope in symbols:
                self.excerpts(node, "before", symbols[scope], before, left, ())
            if scope in active:
                self.excerpts(node, "after", active[scope], after, right, refs[scope])
                if new.signals.get(scope):
                    retained = {i for part in (node["after"], *node.get("afterMore", ()))
                                for i in range(part["line"], part["end"]+1)}
                    for signal in new.signals[scope]:
                        if not self.signal_budget:
                            self.truncated = True
                            break
                        line = signal["line"]
                        if line in retained and len(after[line - 1]) <= 1200:
                            node.setdefault("signals", []).append(signal)
                            self.signal_budget -= 1
                        else:
                            self.unresolved += 1
                if scope and ((scope[:-1], symbol.name) in new.imports or
                              (scope[:-1], symbol.name) in new.bindings):
                    # A definition shadows an import (or vice versa). Without
                    # control flow, neither is a safe unique static target.
                    new.shadowed.add((scope[:-1], symbol.name))
                if scope and (scope[:-1], symbol.name) in new.shadowed:
                    continue
                if scope:
                    if len(scope) == 1:
                        self.names[new.parser, symbol.name].append(key)
                    self.local[path, scope[:-1], symbol.name].append(key)
                full = ".".join([module, *(part[1] for part in scope)])
                if parser == "ast" and not any(kind == "function" for kind, *_ in scope[:-1]):
                    self.qualified[full].append(key)
                    # src-layout packages may omit one or more source roots in imports.
                    for shift in range(1, min(5, len(module.split(".")))):
                        self.suffixes[full.split(".", shift)[-1]].append(key)
                self.file_by_id[key] = self.ids[path, ()]

    def imported(self, name):
        if name in self.qualified:
            return self.qualified[name], True
        return self.suffixes.get(name, []), False

    def script_target(self, module, name, reference=False):
        if not module:
            return []
        # Resolve only within already authorized files. Ambiguous basename,
        # dynamic exports and package entry points stay unresolved.
        if module not in self.files and not Path(module).suffix:
            paths = [prefix + ext for prefix in (module, module + "/index")
                     for ext in (".js", ".cjs", ".mjs", ".ts", ".jsx", ".tsx")
                     if self.files.get(prefix + ext)]
            if len(paths) != 1:
                return []
            module = paths[0]
        index = self.files.get(module)
        if not index:
            return []
        if reference:
            return [self.ids[module, ()]]
        target = index.exports.get(name)
        return self.local.get((module, (), target), []) if target else []

    def resolve(self, path, index, use):
        if use.module is not None:
            return self.script_target(use.module, use.name, use.kind != "call"), False
        name, _, attr = use.name.partition(".")
        if not name:
            return [], False
        if use.kind == "import":
            # A reference to the defining module, even for 'from x import y'.
            targets, exact = self.imported(use.name)
            if not targets:
                targets, exact = self.imported(use.name.rpartition(".")[0])
            return [self.file_by_id[t] for t in targets], exact
        if name in ("self", "cls", "this") and attr and len(use.scope) >= 2:
            owner = use.scope[:-1]
            if owner[-1][0] != "class":
                return [], False
            return self.local.get((path, owner, attr), []), False
        scope = use.scope
        while True:
            if (scope, name) in index.shadowed:
                return [], False
            if (scope, name) in index.bindings:
                module, original = index.bindings[scope, name]
                if original == "*":
                    return (self.script_target(module, attr) if attr else []), False
                if original == "default":
                    return ([] if attr else self.script_target(module, "")), False
                if original and attr:
                    return [], False
                return self.script_target(module, original or attr), False
            imported = index.imports.get((scope, name))
            if imported:
                full = imported + ("." + attr if attr else "")
                return self.imported(full)
            if not attr and (path, scope, name) in self.local:
                return self.local[path, scope, name], True
            if not scope:
                break
            scope = scope[:-1]
            if scope and scope[-1][0] == "class":
                scope = scope[:-1]
        # Heuristic matches require one unique target. Never guess a member by
        # its last component alone, or treat an arbitrary variable as a call.
        # Classic scripts may share globals. Do not apply that fallback to
        # unbound names inside Python functions, or to nested definitions.
        if ((index.parser == "heuristic" or not use.scope) and not getattr(index, "module_imports", False)
                and use.kind == "call" and not attr
                and not path.lower().endswith((".cjs", ".mjs"))):
            return self.names.get((index.parser, name), []), False
        return [], False

    def api_links(self):
        # Compare inside this slice only. A literal match cannot prove router
        # mounting, caller identity, test coverage or the observed response.
        counts = Counter()
        routes = {}
        for index in self.files.values():
            if index:
                counts.update(index.route_counts)
        for node in self.nodes:
            for signal in node.get("signals", ()):
                if signal["kind"] == "route" and counts[signal["key"]] == 1:
                    routes[signal["key"]] = node["id"]
        seen = set()
        for node in self.nodes:
            for signal in node.get("signals", ()):
                if signal["kind"] not in ("request", "test"):
                    continue
                target = routes.get(signal["key"])
                if not target or target == node["id"]:
                    # Preserve a missing/ambiguous endpoint at the caller and
                    # line, even if it was an unchanged, cached search hit.
                    signal["unresolved"] = True
                    self.unresolved += 1
                    continue
                key = node["id"], target, signal["line"]
                if key in seen:
                    continue
                if len(self.edges) >= MAX_EDGES:
                    self.truncated = True
                    return
                seen.add(key)
                self.edges.append(dict(source=node["id"], target=target, line=signal["line"],
                                       kind="reference", via="api", confidence="inferred"))

    def connect(self):
        self.api_links()
        seen = set()
        for path, index in self.files.items():
            if index is None:
                continue
            for use in index.uses:
                source = self.ids.get((path, use.scope))
                if not source:
                    continue
                targets, exact = self.resolve(path, index, use)
                if len(targets) != 1:
                    self.unresolved += int(use.kind != "reference")
                    continue
                target = targets[0]
                kind = "call" if use.kind == "call" else "reference"
                link = (source, target, kind, use.line)
                if link in seen:
                    continue
                seen.add(link)
                if len(self.edges) >= MAX_EDGES:
                    self.truncated = True
                    return
                confidence = "certain" if exact and index.parser == "ast" else "inferred"
                self.edges.append(dict(source=source, target=target, kind=kind,
                                       confidence=confidence, line=use.line))

    def rank(self, task):
        terms = set(re.findall(r"[^\W_]{2,}", task.casefold()))
        direct = {}
        for node in self.nodes:
            name = node["name"].casefold()
            path = node["path"].casefold()
            spans = [span for side in ("before", "after") if side in node
                     for span in (node[side], *node.get(side + "More", ()))]
            excerpt = "\n".join(span["code"] for span in spans).casefold()
            changed = any(span["changed"] for span in spans)
            score = sum(25 if t in name else 14 if t in path else 7 if t in excerpt else 0 for t in terms)
            node["score"] = direct[node["id"]] = min(100, score + (20 if changed else 0))
        by_id = {node["id"]: node for node in self.nodes}
        for edge in self.edges:
            source, target = edge["source"], edge["target"]
            weight = 2 if edge["kind"] == "call" else 4
            for a, b in ((source, target), (target, source)):
                by_id[a]["score"] = max(by_id[a]["score"], direct[b] // weight)


def scan(scopes, task, base, ref):
    if not sys.platform.startswith("linux") or sys.version_info < (3, 10):
        raise ScanError("请使用 WSL / Linux 和 Python 3.10 或更高版本。")
    if not Path(".git").exists() or git("rev-parse", "--is-inside-work-tree", "--show-prefix") != b"true\n\n":
        raise ScanError("请从获准的 Git 工作树根目录运行。")
    if not scopes or len(scopes) > 32 or any(not s or len(s) > 240 or s.startswith(("/", "-")) or
                               ".." in s.split("/") or re.search(r"[:\\\n\r\t]", s) for s in scopes):
        raise ScanError("请指定项目内的相对文件或目录名。")
    task = normalize_task(task)
    scopes = [str(Path(s)) for s in scopes]
    base, ref = commit(base), commit(ref)
    old = listing(scopes, base) if base else {}
    new = listing(scopes, ref)
    paths = old.keys() | new.keys()
    graph = Graph(task)
    budget = MAX_INPUT
    for count, path in enumerate(eligible(sorted(paths), old, new), 1):
        if count > MAX_FILES * 4:
            graph.truncated = True
            break
        if len(graph.files) >= MAX_FILES or len(graph.nodes) + 2 > MAX_NODES:
            graph.truncated = True
            break
        try:
            before, after = source(path, old.get(path)), source(path, new.get(path))
        except (OSError, ValueError):
            continue
        if before is None and after is None:
            continue
        budget -= sum(lines.size for lines in (before, after) if lines)
        if budget < 0:
            graph.truncated = True
            break
        graph.add(path, before, after, bool(base))
    if not graph.files:
        raise ScanError("所选路径中没有可扫描的受跟踪源文件，请检查版本、过滤规则和范围。")
    graph.connect()
    graph.rank(task)
    report = dict(version="atlas/1", ref=ref or "WORKTREE", nodes=graph.nodes, edges=graph.edges,
                  stats=dict(files=len(graph.files), skipped=len(paths) - len(graph.files),
                             unresolved=graph.unresolved, truncated=graph.truncated, omitted=graph.omitted))
    if base:
        report["base"] = base
    if task:
        report["task"] = task
    try:
        # An unborn branch can already have tracked files. History is optional.
        log = git("--literal-pathspecs", "log", "-5", "--format=%H", "--no-show-signature",
                  "--no-mailmap", "--no-renames",
                  "--no-ext-diff", "--no-textconv", ref or "HEAD", "--", *graph.files)
        report["history"] = [s.decode("ascii") for s in log.splitlines()
                             if re.fullmatch(rb"[a-f0-9]{40}(?:[a-f0-9]{24})?", s)][:5]
    except ScanError:
        pass
    return report


def write(report, output):
    root = Path.cwd()
    folder = output.parent
    temp = Path(os.environ.get("TMPDIR") or "/tmp")
    if (folder.anchor != "/" or folder == Path("/") or ".." in folder.parts
            or output.suffix != ".json" or folder not in (temp, Path("/tmp")) or folder.is_relative_to(root)):
        raise ScanError("输出必须为项目外 /tmp 或 TMPDIR 下全新的 .json 文件。")
    data = json.dumps(report, ensure_ascii=False, separators=(",", ":")).encode()
    if len(data) > MAX_OUTPUT:
        raise ScanError("扫描结果超过 8 MiB，请缩小 --include 范围。")
    try:
        # Pin each parent independently. A concurrent rename cannot redirect
        # the final create through a newly substituted intermediate symlink.
        mode = os.O_DIRECTORY | os.O_NOFOLLOW
        directory = os.open("/", mode)
        for name in folder.parts[1:]:
            try:
                child = os.open(name, mode, dir_fd=directory)
            finally:
                os.close(directory)
            directory = child
        try:
            fd = os.open(output.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                         0o600, dir_fd=directory)
        finally:
            os.close(directory)
    except OSError:
        raise ScanError("无法新建文件，不会覆盖任何已有路径。") from None
    with os.fdopen(fd, "wb") as stream:
        stream.write(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--include", action="append", required=True, help="项目内相对路径，允许重复，. 表示全部")
    parser.add_argument("--base", help="可选的旧提交，例如 HEAD~1")
    parser.add_argument("--ref", help="目标提交，省略时使用已跟踪的工作树")
    parser.add_argument("--task", default="", help="可选的本地关键词")
    parser.add_argument("--out", type=Path, required=True, help="全新的项目外临时文件，例如 /tmp/atlas.json")
    args = parser.parse_args()
    try:
        with isolated_git():
            report = scan(args.include, args.task, args.base, args.ref)
        write(report, args.out)
    except ScanError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired):
        print("读取或输出失败，请核对权限、Git 版本和扫描范围。", file=sys.stderr)
        return 2
    print("已扫描", report["stats"]["files"], "个文件。结果含源码，仅限本机，请勿上传或提交。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
