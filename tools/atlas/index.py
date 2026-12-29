"""Opt-in local search over committed Git trees. Run trusted copy with python3 -I -S.

Store bounded, opaque search hints outside the repository. Never take code,
paths, graph nodes or citations from that cache. Resolve the selected slice
again from pinned Git objects through the ordinary atlas/1 scanner.
"""
import sys

if __name__ == "__main__" and not sys.flags.isolated:
    sys.exit("请用可信的 Python 解释器加 -I -S 运行。")

import argparse
from bisect import bisect_left
from collections import Counter, defaultdict
from contextlib import contextmanager
from hashlib import sha256
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
from threading import Timer

# Do not search the scanned project for Python modules, even with -I.
SCANNER = Path(__file__).resolve().with_name("scan.py")
spec = importlib.util.spec_from_file_location("_trusted_atlas_scanner", SCANNER)
scan = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = scan
sys.dont_write_bytecode = True
spec.loader.exec_module(scan)

VERSION = "atlas-index/1"
MAX_PATHS = 32_000
MAX_BYTES = 128 * 1024**2
MAX_CACHE = 48 * 1024**2
MAX_TERMS = 128
MAX_LINKS = 32
BAD_CACHE = "缓存必须是扫描项目外，位于本机 TMPDIR 直属的 atlas- 前缀私有目录。"


def digest(*parts):
    return sha256("\0".join(parts).encode()).hexdigest()


@contextmanager
def cache_folder(folder):
    parent = Path(os.environ.get("TMPDIR") or "/tmp")
    root = Path.cwd()
    if (not parent.is_absolute() or parent == Path("/") or parent.resolve() != parent
            or folder.parent != parent or not re.fullmatch(r"atlas-[a-zA-Z0-9_-]{1,64}", folder.name)
            or folder.is_relative_to(root) or root.is_relative_to(folder)):
        raise scan.ScanError(BAD_CACHE)
    mode = os.O_DIRECTORY | os.O_NOFOLLOW
    # Open every component from the root. A symlink swap must not redirect
    # even an intermediate parent of the requested private cache.
    top = os.open("/", mode)
    for part in parent.parts[1:]:
        try:
            child = os.open(part, mode, dir_fd=top)
        finally:
            os.close(top)
        top = child
    try:
        try:
            os.mkdir(folder.name, 0o700, dir_fd=top)
        except FileExistsError:
            pass
        fd = os.open(folder.name, mode, dir_fd=top)
    finally:
        os.close(top)
    try:
        st = os.fstat(fd)
        if st.st_uid != os.getuid() or stat.S_IMODE(st.st_mode) != 0o700:
            raise scan.ScanError(BAD_CACHE)
        yield fd
    finally:
        os.close(fd)


def record_ok(row):
    return (isinstance(row, list) and len(row) == 6 and type(row[0]) is int
            and 0 <= row[0] <= scan.MAX_FILE * 2 and type(row[1]) is bool and type(row[2]) is bool
            and all(isinstance(value, str) and len(value) <= 16 * limit and len(value) % 16 == 0
                    and re.fullmatch("[a-f0-9]*", value)
                    for value, limit in zip(row[3:], (MAX_TERMS, MAX_TERMS, MAX_LINKS))))


def load_cache(fd, name, schema):
    try:
        raw = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
    except FileNotFoundError:
        return {}
    with os.fdopen(raw, "rb") as f:
        st = os.fstat(raw)
        if (not stat.S_ISREG(st.st_mode) or st.st_uid != os.getuid()
                or st.st_nlink != 1 or stat.S_IMODE(st.st_mode) != 0o600):
            raise scan.ScanError(BAD_CACHE)
        if st.st_size > MAX_CACHE:
            return {}
        # The checksum detects accidental corruption, not malicious edits.
        # Bound, type-check and use every entry only as a search hint.
        header = f.readline(131)
        if len(header) != 130 or not header.startswith(schema.encode() + b" "):
            return {}
        checksum = sha256()
        records = {}
        try:
            while line := f.readline(5000):
                checksum.update(line)
                key, row = json.loads(line)
                if (len(records) >= MAX_PATHS or not isinstance(key, str)
                        or not re.fullmatch("[0-9a-f]{64}", key) or not record_ok(row) or key in records):
                    return {}
                records[key] = row
        except (ValueError, RecursionError, TypeError):
            return {}
        return records if header[65:-1] == checksum.hexdigest().encode() else {}


def store_cache(fd, name, schema, records):
    # Readers see either the previous complete generation or this one. A
    # SIGKILL can only leave a randomly named private staging file, never read.
    temp = ".pending-" + secrets.token_hex(16)
    raw = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=fd)
    try:
        with os.fdopen(raw, "wb") as f:
            f.seek(130)
            checksum = sha256()
            for entry in records.items():
                line = json.dumps(entry, separators=(",", ":")).encode() + b"\n"
                if f.tell() + len(line) > MAX_CACHE:
                    break  # The uncached suffix will be indexed again next time.
                f.write(line)
                checksum.update(line)
            f.seek(0)
            f.write((schema + " " + checksum.hexdigest() + "\n").encode())
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp, name, src_dir_fd=fd, dst_dir_fd=fd)
        os.fsync(fd)
    finally:
        try:
            os.unlink(temp, dir_fd=fd)
        except FileNotFoundError:
            pass


@contextmanager
def blobs():
    cmd, env = scan.git_command("cat-file", "--batch")
    with subprocess.Popen(cmd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL) as p:
        timer = Timer(120, p.kill)
        timer.start()

        def read(oid):
            if not re.fullmatch("[a-f0-9]{40}(?:[a-f0-9]{24})?", oid):
                raise ValueError
            p.stdin.write(oid.encode() + b"\n")
            p.stdin.flush()
            key, kind, size = p.stdout.readline(96).split()
            if key != oid.encode() or kind != b"blob" or not 0 <= int(size) <= scan.MAX_FILE:
                raise ValueError
            data = p.stdout.read(int(size))
            if len(data) != int(size) or p.stdout.read(1) != b"\n":
                raise ValueError
            return data

        try:
            yield read
            p.stdin.close()
            if p.wait(timeout=5):
                raise ValueError
        finally:
            timer.cancel()
            if p.poll() is None:
                p.kill()


WORDS = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]{1,127}|[0-9]{3,5}|[\u3400-\u9fff]{2,64}")


def words(text):
    for word in WORDS.findall(text):
        yield word.casefold()
        if "_" in word or any(c.isupper() for c in word[1:]):
            for part in re.sub(r"([a-z])([A-Z])", r"\1_\2", word).split("_"):
                if len(part) > 1:
                    yield part.casefold()


# Limited vocabulary expansion only. Every selected target must still come
# from the user's scope, and no alias creates evidence or an edge.
ALIASES = {
    "版本": "version engines", "升级": "upgrade", "迁移": "migrate", "构建": "build",
    "依赖": "dependencies devdependencies deps", "锁文件": "lock", "安装": "install",
    "下载": "download", "测试": "test spec", "回归": "test", "权限": "access permission",
    "缓存": "cache", "超时": "timeout", "网络": "network", "请求": "request fetch",
    "接口": "api", "环境变量": "env", "配置": "config", "异常": "error exception",
    "订单": "order", "支付": "payment pay", "保存": "save", "校验": "check verify",
    "登录": "login", "路由": "router route", "前端": "frontend", "后端": "backend",
}
NODE_QUERY = re.compile(r"(?<![a-z0-9_])node(?:\.js)?(?=\d|v\d|[^a-z0-9_]|$)", re.I)
NODE_CHECK = re.compile(r"\b(?:process\.versions?\.node|engines\.node|node-version|setup-node)\b")
NODE_INPUT = "@runtime.node"


def query_words(task):
    # An explicit method + path should search the opaque route, not every
    # unrelated call to get() or post() in the selected tree.
    lexical = re.sub(r"\b[A-Z]+ @(?=a[0-9a-f]{24}\b)", "", task)
    terms = set(words(lexical)) - {"js", "ts", "py", "the", "and", "for", "why", "how", "to"}
    for word, aliases in ALIASES.items():
        if word in task:
            terms.update(aliases.split())
    if NODE_QUERY.search(task):
        terms.add("node")
        if re.search(r"\d|升级|版本|迁移|upgrade|migrat|version", task, re.I):
            terms.add(NODE_INPUT)
    return terms


def packed(items):
    return "".join(sorted(items))


def unpacked(value):
    return {value[i:i + 16] for i in range(0, len(value), 16)}


def extract(path, pair, read, token):
    size = 0
    limited = False
    definitions, terms, links = set(), set(), set()
    for oid in dict.fromkeys(pair):
        if not oid:
            continue
        data = read(oid)
        size += len(data)
        try:
            lines = scan.decode_source(path, data)
        except ValueError:
            return [size, False, False, "", "", ""]
        index = scan.parse(path, lines)
        if not index:
            continue
        limited |= index.truncated
        if index.parser == "manifest" or any(NODE_CHECK.search(line) for line in lines):
            definitions.add(NODE_INPUT)
        for items in index.signals.values():
            definitions.update(item["key"] for item in items if "key" in item)
        for symbol in index.symbols.values():
            definitions.update(words(symbol.name))
        for use in index.uses:
            if use.module:
                links.add(use.module)
            elif use.kind == "import" and use.name:
                links.add(use.name)
                if "." in use.name:
                    links.add(use.name.rsplit(".", 1)[0])
        terms.update(words("\n".join(lines)))
    values = []
    for group, limit in ((definitions, MAX_TERMS), (terms, MAX_TERMS), (links, MAX_LINKS)):
        limited |= len(group) > limit
        values.append(packed(token(w) for w in sorted(group)[:limit]))
    return [size, True, limited, *values]


def select(entries, query, token, limit):
    # Weight rare terms more than shared framework words. Definitions beat
    # mentions. Literal imports can recover dependencies with no query terms.
    modules = defaultdict(list)
    matched = {}
    positions = {term: i for i, term in enumerate(sorted(query))}
    frequencies = Counter()
    for path, row in entries.items():
        base = path.rsplit(".", 1)[0]
        for alias in {path, base, base.replace("/", ".").removesuffix(".__init__")}:
            modules[token(alias)].append(path)
        direct = unpacked(row[3]) & query
        terms = (unpacked(row[4]) | direct | {token(w) for w in words(path)}) & query
        if terms:
            # Keep compact integer positions, not repeated digest strings,
            # even if every file matches the same broad query.
            ids = tuple(sorted(positions[t] for t in terms))
            matched[path] = (tuple(positions[t] for t in direct), ids)
            frequencies.update(ids)

    node_input = positions.get(token(NODE_INPUT))

    def score(path):
        direct, terms = matched[path]
        weight = sum(1 / frequencies[t] for t in terms) + sum(2 / frequencies[t] for t in sorted(direct))
        return node_input in direct, weight

    roots = sorted(matched, key=score, reverse=True)
    seeds = set(roots[:max(1, limit // 4)])
    adjacent = set()
    for path, row in entries.items():
        for target in unpacked(row[5]):
            choices = modules.get(target)
            if not choices or len(choices) != 1:
                continue
            if path in seeds:
                adjacent.add(choices[0])
            if choices[0] in seeds:
                adjacent.add(path)
    order = list(dict.fromkeys([*roots[:len(seeds)], *sorted(adjacent), *roots]))
    return order[:limit], len(roots), len(order) > limit


def add_stable(nodes):
    parents = {}
    counts = Counter()
    for node in nodes:
        key = (node["path"], parents.get(node.get("parent"), ""), node["kind"], node["name"])
        counts[key] += 1
        stable = digest(*key, str(counts[key]))[:24]
        node["stable"] = parents[node["id"]] = stable


def build(args):
    if (not sys.platform.startswith("linux") or sys.version_info < (3, 10)
            or not Path(".git").exists()
            or scan.git("rev-parse", "--is-inside-work-tree", "--show-prefix") != b"true\n\n"):
        raise scan.ScanError("请在获准的 Linux / WSL Git 项目根目录用 Python 3.10+ 运行。")
    scopes = sorted({str(Path(s)) for s in args.include})
    if (len(args.include) > 32 or not all(args.include)
            or any(len(s) > 240 or s.startswith(("/", "-")) or ".." in s.split("/")
                   or re.search(r"[:\\\n\r\t]", s) for s in scopes)):
        raise scan.ScanError("请指定最多 32 个项目内相对路径。")
    task = scan.normalize_task(args.task)
    if not 1 <= args.limit <= 32:
        raise scan.ScanError("请检查任务文本和切片大小。")
    base, ref = scan.commit(args.base), scan.commit(args.ref)
    old = scan.listing(scopes, base) if base else {}
    new = scan.listing(scopes, ref)
    paths = sorted(old.keys() | new.keys())
    if len(paths) > MAX_PATHS:
        raise scan.ScanError("超过 32,000 条文件记录，请缩小范围。")
    # A Git path that changed from a file to a directory could silently
    # widen a later --include pathspec. Skip the ambiguous file itself.
    def also_folder(path):
        position = bisect_left(paths, path + "/")
        return position < len(paths) and paths[position].startswith(path + "/")

    namespace = digest(str(Path.cwd()), *scopes)
    schema = digest(VERSION, sys.version.split()[0], sha256(Path(__file__).read_bytes()).hexdigest(),
                    sha256(SCANNER.read_bytes()).hexdigest())

    def token(word):
        return digest(namespace, word)[:16]

    query = {token(w) for w in query_words(task)}
    if not query:
        raise scan.ScanError("请提供关键词或符号名。")
    name = namespace + ".idx"
    indexed, fresh = {}, {}
    read = reused = used = 0
    limited = False
    with cache_folder(args.cache) as fd, blobs() as read_blob:
        previous = load_cache(fd, name, schema)
        for path in scan.eligible(paths, old, new):
            pair = (old.get(path), new.get(path))
            if False in pair or also_folder(path) or path.startswith("-"):
                continue
            key = digest(path, pair[0] or "", pair[1] or "")
            row = previous.get(key)
            if row is None:
                row = extract(path, pair, read_blob, token)
                read += 1
            else:
                reused += 1
            used += row[0]
            if used > MAX_BYTES:
                limited = True
                break
            fresh[key] = row
            if row[1]:
                indexed[path] = row
                limited |= row[2]
        if fresh != previous:
            store_cache(fd, name, schema, fresh)
    selected, matched, cut = select(indexed, query, token, args.limit)
    if not selected:
        raise scan.ScanError("没有命中可用的索引项。请换用项目内标识符或缩小范围。")
    graph = scan.scan(selected, args.task, base, ref)
    if (graph["stats"]["truncated"]
            and not any(n["path"] == selected[0] for n in graph["nodes"])):
        # An alphabetically earlier neighbour may consume the graph budget.
        # Preserve the first ranked file. Never increase the graph limits.
        graph = scan.scan(selected[:1], args.task, base, ref)
        cut = True
    add_stable(graph["nodes"])
    graph["index"] = dict(version=VERSION, tracked=len(paths), indexed=len(indexed), read=read,
                          reused=reused, matched=matched, limited=limited or cut or graph["stats"]["truncated"])
    return graph


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--include", action="append", required=True)
    parser.add_argument("--task", required=True)
    parser.add_argument("--ref", required=True, help="已提交版本，不读取工作树内容")
    parser.add_argument("--base")
    parser.add_argument("--limit", type=int, default=32, help="返回 1 到 32 个候选文件")
    parser.add_argument("--cache", type=Path, required=True, help="TMPDIR 下专用的 atlas- 前缀目录")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    try:
        with scan.isolated_git():
            report = build(args)
        scan.write(report, args.out)
    except scan.ScanError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    except (OSError, ValueError, subprocess.TimeoutExpired, RuntimeError):
        print("无法安全读取本地 Git 对象、缓存或输出，请核对权限与范围。", file=sys.stderr)
        return 2
    info = report["index"]
    print("已索引", info["indexed"], "/", info["tracked"], "个文件，复用", info["reused"],
          "个缓存项，输出", report["stats"]["files"], "个文件。缓存和报告仅限本机。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
