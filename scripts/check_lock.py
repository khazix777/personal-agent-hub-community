"""Run with the project's isolated interpreter. Exit 10 requests a normal uv sync."""
from importlib import metadata, util
import os
from pathlib import Path
import re
import sqlite3  # noqa: F401 - required by the backend
import subprocess
import sys
import sysconfig

SYNC = 10
ROOT = Path(__file__).resolve().parents[1]
VENV = ROOT / ".venv"
LOCK = ROOT / "backend/requirements.lock"
MANAGED = ROOT / ".tools/python/cpython-3.12.14-windows-x86_64-none"


def verify_fresh():
    if sys.version_info[:3] != (3, 12, 14) or sys.implementation.name != "cpython":
        sys.exit("Expected managed CPython 3.12.14")
    if sys.platform == "win32" and (sys.maxsize != 2**63 - 1 or Path(sys.base_prefix).resolve() != MANAGED):
        sys.exit("Unexpected managed Python base")


def create_environment():
    # Invoked with the fixed local executable and -I -S. Do not run ensurepip
    # until the new venv has independently passed check_environment().
    verify_fresh()
    if (sys.platform != "win32" or not sys.flags.isolated or not sys.flags.no_site
            or Path(sys.prefix).resolve() != MANAGED
            or Path(sys.executable).resolve() != MANAGED / "python.exe"):
        sys.exit("Invalid managed interpreter")
    import venv

    VENV.mkdir()  # exclusive, never clear or adopt a partial environment
    venv.EnvBuilder(symlinks=False, with_pip=False).create(VENV)


def project_path(path):
    """Reject links and junctions in every component of an install destination."""
    if ".." in path.parts or not path.is_relative_to(VENV):
        return False
    while path != VENV.parent:
        if path.is_symlink() or path.is_junction():
            return False
        path = path.parent
    return True


def check_environment():
    cfg = VENV / "pyvenv.cfg"
    destinations = [Path(sysconfig.get_path(k)) for k in ("purelib", "platlib", "scripts")]
    if (not sys.flags.isolated or sys.version_info[:2] != (3, 12)
            or Path(sys.prefix).resolve() != VENV or Path(sys.base_prefix).resolve() == VENV
            or not project_path(cfg) or not cfg.is_file()
            or any(not project_path(p) or not p.is_dir() for p in destinations)
            or (sys.platform == "win32" and not project_path(Path(sys.executable)))
            or re.findall(r"(?im)^include-system-site-packages\s*=\s*(\S+)\s*$",
                          cfg.read_text(encoding="utf-8").lower()) != ["false"]
            or any(Path(p).name.lower() == "site-packages" and not project_path(Path(p))
                   for p in sys.path)):
        sys.exit("Invalid isolated project .venv (Python 3.12 required)")


def local_module(name):
    spec = util.find_spec(name)
    if spec is None:
        return False
    if not spec.origin or not project_path(Path(spec.origin)):
        sys.exit(f"Refusing non-project module: {name}")
    return True


def pins(lines, requirement):
    result = {}
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        req = requirement(line)
        spec, = req.specifier  # exactly one specifier per package
        if req.url or req.extras or spec.operator != "==" or "*" in spec.version:
            raise ValueError("Expected an exact package pin")
        if not req.marker or req.marker.evaluate():
            name = re.sub(r"[-_.]+", "-", req.name.lower())
            if name in result:
                raise ValueError(f"Duplicate active pin: {name}")
            result[name] = spec.version
    if not result:
        raise ValueError("No active pins")
    return result


def satisfied(locked, installed, roots):
    from packaging.requirements import Requirement
    from packaging.specifiers import SpecifierSet
    from packaging.utils import canonicalize_name
    from packaging.version import Version

    packages = {}
    python_version = ".".join(map(str, sys.version_info[:3]))
    for dist in installed:
        name = canonicalize_name(dist.name)
        if name not in locked:
            continue
        if (name in packages or not Path(dist.locate_file("")).resolve().is_relative_to(VENV)
                or Version(dist.version) != Version(locked[name])
                or not SpecifierSet(dist.metadata.get("Requires-Python", "")).contains(python_version)):
            return False
        # A surviving dist-info directory alone doesn't make an installation usable.
        files = dist.files
        if not files:
            return False
        for file in files:
            if file.suffix in {".py", ".pyd", ".so"}:
                path = dist.locate_file(file)
                if not path.is_file() or not path.resolve().is_relative_to(VENV):
                    return False
        packages[name] = dist
    if packages.keys() != locked.keys():
        return False

    # Validate the dependency graph, including extras requested in requirements.in.
    pending = [(line, "") for line in roots if line.strip() and not line.lstrip().startswith("#")]
    pending.extend((name, "") for name in locked)
    checked = set()
    while pending:
        line, extra = pending.pop()
        req = Requirement(line)
        if req.marker and not req.marker.evaluate({"extra": extra}):
            continue
        name = canonicalize_name(req.name)
        if req.url or name not in locked or not req.specifier.contains(locked[name], prereleases=True):
            return False
        for feature in req.extras | {""}:
            if (name, feature) not in checked:
                checked.add((name, feature))
                pending.extend((dep, feature) for dep in packages[name].requires or ())
    return True


def repair(lines):
    # No index for bootstrapping pip. Never use PATH pip, user config, a source
    # build, or a second interpretation of the lock as pip command-line options.
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("PIP_")}
    env["PIP_CONFIG_FILE"] = os.devnull
    python = [sys.executable, "-I", "-m"]
    if not local_module("pip"):
        subprocess.run([*python, "ensurepip"], check=True, env=env)
        if not local_module("pip"):
            sys.exit("No project pip available")
    from pip._vendor.packaging.requirements import Requirement

    locked = pins(lines, Requirement)
    pip = [*python, "pip", "--isolated", "--require-virtualenv", "--no-input",
           "--disable-pip-version-check", "--cache-dir", str(ROOT / ".cache/pip")]
    subprocess.run([*pip, "install", "--only-binary=:all:", "--no-deps",
                    *(f"{name}=={version}" for name, version in locked.items())], check=True, env=env)
    subprocess.run([*pip, "check"], check=True, env=env)


def main():
    args = sys.argv[1:]
    if args == ["--create"]:
        create_environment()
        return 0
    check_environment()
    lines = LOCK.read_text(encoding="utf-8").splitlines()
    if args == ["--fresh"]:
        verify_fresh()
    elif len(args) == 2 and args[0] == "--repair":
        if args[1] != ".".join(map(str, sys.version_info[:3])):
            sys.exit("Interpreter does not match uv probe")
        repair(lines)
        return 0
    elif args:
        sys.exit("Unknown lock check option")
    if not local_module("packaging"):
        return SYNC
    try:
        from packaging.requirements import Requirement
        locked = pins(lines, Requirement)
        roots = LOCK.with_suffix(".in").read_text(encoding="utf-8").splitlines()
        if satisfied(locked, metadata.distributions(), roots):
            return 0
    except (ImportError, ValueError, TypeError) as exc:
        print(f"Lock check failed: {exc}", file=sys.stderr)
    return SYNC


if __name__ == "__main__":
    sys.exit(main())
