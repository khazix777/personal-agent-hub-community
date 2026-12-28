"""Offline install checks using synthetic package metadata."""
from importlib.metadata import Distribution
from pathlib import Path
import shutil
import subprocess
import sys

from packaging import markers
from packaging.requirements import Requirement
import pytest

from scripts import check_lock as check


def test_isolated_seedless_venv_and_wrong_interpreter(tmp_path):
    tmp_path = tmp_path / "安装 测试"
    tmp_path.mkdir()
    (tmp_path / "scripts").mkdir()
    (tmp_path / "backend").mkdir()
    script = shutil.copy(check.__file__, tmp_path / "scripts")
    (tmp_path / "backend/requirements.lock").write_text("packaging==26.4\n")
    env = tmp_path / ".venv"
    subprocess.run([sys.executable, "-I", "-m", "venv", "--without-pip", env], check=True)
    python = env / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    assert subprocess.run([python, "-I", script]).returncode == check.SYNC
    assert subprocess.run([sys.executable, "-I", script]).returncode == 1
    assert subprocess.run([python, script]).returncode == 1
    cfg = env / "pyvenv.cfg"
    with cfg.open("a", encoding="utf-8") as out:
        out.write("\ninclude-system-site-packages = true\n")
    assert subprocess.run([python, "-I", script]).returncode == 1


@pytest.mark.parametrize("linked", ["Lib", "Lib/site-packages", "Scripts", "pyvenv.cfg"])
@pytest.mark.parametrize("method", ["is_junction", "is_symlink"])
def test_refuse_windows_linked_install_paths(tmp_path, monkeypatch, linked, method):
    root = tmp_path / ".venv"
    monkeypatch.setattr(check, "VENV", root)
    target = root / linked
    assert check.project_path(target)
    assert not check.project_path(root / ".." / "other")
    monkeypatch.setattr(Path, method, lambda path: path == target)
    assert not check.project_path(target / "contents")


def test_external_pip_never_runs(tmp_path, monkeypatch):
    from importlib.machinery import ModuleSpec

    monkeypatch.setattr(check.util, "find_spec", lambda name: ModuleSpec(name, None, origin=str(tmp_path / "pip.py")))
    monkeypatch.setattr(check.subprocess, "run", lambda *a, **kw: pytest.fail("unexpected subprocess"))
    with pytest.raises(SystemExit, match="non-project module"):
        check.repair(["app==1"])


def package(root, name, version="1", deps=(), python=">=3.12"):
    info = root / f"{name}-{version}.dist-info"
    info.mkdir(parents=True)
    (info / "METADATA").write_text(
        f"Name: {name}\nVersion: {version}\nRequires-Python: {python}\n"
        + "".join(f"Requires-Dist: {dep}\n" for dep in deps), encoding="utf-8")
    (info / "RECORD").write_text(f"{name}.py,,\n", encoding="utf-8")
    (root / f"{name}.py").touch()
    return Distribution.at(info)


@pytest.mark.parametrize("platform", ["win32", "linux"])
def test_platform_pins(platform, monkeypatch):
    defaults = markers.default_environment()
    monkeypatch.setattr(markers, "default_environment", lambda: {**defaults, "sys_platform": platform})
    locked = check.pins(["  # via", "Core_lib==1", "colorama==0.4.6 ; sys_platform == 'win32'",
                         "other==1 ; sys_platform == 'emscripten'"], Requirement)
    assert locked == ({"core-lib": "1", "colorama": "0.4.6"} if platform == "win32" else {"core-lib": "1"})


@pytest.mark.parametrize("bad", ["", "name", "x>=1", "x==1.*", "x[foo]==2", "x @ file:///tmp",
                                 "--index-url example.invalid", "-r other", "core.lib==2"])
def test_only_active_exact_pins(bad):
    lines = ["core_lib==1", bad] if bad else []
    with pytest.raises(ValueError):
        check.pins(lines, Requirement)


def test_pin_versions_isolation_and_files(tmp_path, monkeypatch):
    root = tmp_path / "env"
    monkeypatch.setattr(check, "VENV", root)
    exact = package(root, "core_lib")
    locked = {"core-lib": "1"}
    for installed in ([], [package(root, "core_lib", "1+local")], [package(root, "core_lib", "2")],
                      [package(tmp_path / "outside", "core_lib")], [exact, exact]):
        assert not check.satisfied(locked, installed, [])
    assert check.satisfied(locked, [exact], [])
    (root / "core_lib.py").unlink()
    assert not check.satisfied(locked, [exact], [])


def test_unmet_transitive_requires_python_and_extras(tmp_path, monkeypatch):
    monkeypatch.setattr(check, "VENV", tmp_path)
    app = package(tmp_path, "app", deps=["dep>=2", "addon ; extra == 'opt'", "absent ; python_version < '3'"])
    dep = package(tmp_path, "dep", "2")
    locked = {"app": "1", "dep": "2"}
    assert check.satisfied(locked, [app, dep], ["app"])
    assert not check.satisfied(locked, [app, dep], ["app[opt]"])
    assert not check.satisfied(locked, [app, dep], ["app>=2"])
    assert not check.satisfied({"app": "1", "dep": "1"}, [app, package(tmp_path, "dep")], [])
    assert not check.satisfied({"bad": "1"}, [package(tmp_path, "bad", python=">=4")], [])


def test_repair_uses_only_project_python_and_pinned_wheels(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(check, "ROOT", tmp_path)
    monkeypatch.setattr(check, "local_module", lambda name: True)
    monkeypatch.setenv("PIP_TARGET", str(tmp_path / "outside"))
    monkeypatch.setenv("PIP_INDEX_URL", "https://example.invalid")
    monkeypatch.setitem(sys.modules, "pip._vendor.packaging.requirements", sys.modules["packaging.requirements"])
    monkeypatch.setattr(check.subprocess, "run", lambda args, **opts: calls.append((args, opts)))
    check.repair(["app==2", "inactive==1 ; python_version < '3'"])
    install, verify = calls
    args, opts = install
    assert args[:4] == [sys.executable, "-I", "-m", "pip"]
    assert "--isolated" in args and "--require-virtualenv" in args
    assert args[-4:] == ["install", "--only-binary=:all:", "--no-deps", "app==2"]
    assert not {"PIP_TARGET", "PIP_INDEX_URL"}.intersection(opts["env"])
    assert opts["check"] and verify[0][-1] == "check" and verify[1]["check"]
    with pytest.raises(ValueError):
        check.repair(["--extra-index-url https://example.invalid"])
    assert len(calls) == 2


def test_seedless_pip_check_failure_stops_repair(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(check, "ROOT", tmp_path)
    monkeypatch.setattr(check, "local_module", lambda name: bool(calls))
    monkeypatch.setitem(sys.modules, "pip._vendor.packaging.requirements", sys.modules["packaging.requirements"])

    def run(args, **opts):
        calls.append(args)
        assert opts["check"]
        if args[-1] == "check":
            raise subprocess.CalledProcessError(1, args)

    monkeypatch.setattr(check.subprocess, "run", run)
    with pytest.raises(subprocess.CalledProcessError):
        check.repair(["app==1"])
    assert calls[0] == [sys.executable, "-I", "-m", "ensurepip"]
    assert len(calls) == 3


def test_managed_create_is_exclusive(tmp_path, monkeypatch):
    from types import SimpleNamespace

    root = tmp_path / "安装 测试"
    root.mkdir()
    destination = root / ".venv"
    managed = root / "managed"
    runtime = SimpleNamespace(
        platform="win32", exit=sys.exit, flags=SimpleNamespace(isolated=1, no_site=1), maxsize=2**63 - 1,
        prefix=str(managed), base_prefix=str(managed), executable=str(managed / "python.exe"),
        version_info=(3, 12, 14), implementation=SimpleNamespace(name="cpython"))
    monkeypatch.setattr(check, "sys", runtime)
    monkeypatch.setattr(check, "MANAGED", managed)
    monkeypatch.setattr(check, "VENV", destination)
    for field, value in [("executable", str(root / "other.exe")), ("prefix", str(root)), ("base_prefix", str(root)),
                         ("version_info", (3, 12, 13)), ("maxsize", 2**31 - 1), ("platform", "linux")]:
        with monkeypatch.context() as patch:
            patch.setattr(runtime, field, value)
            with pytest.raises(SystemExit):
                check.create_environment()
            assert not destination.exists()
    check.create_environment()
    assert (destination / "pyvenv.cfg").is_file()
    sentinel = destination / "keep.txt"
    sentinel.write_bytes(b"untouched")
    with pytest.raises(FileExistsError):
        check.create_environment()
    assert sentinel.read_bytes() == b"untouched"


def test_repair_must_match_runtime(monkeypatch):
    monkeypatch.setattr(check, "check_environment", lambda: None)
    monkeypatch.setattr(check, "repair", lambda *_: pytest.fail("unexpected pip invocation"))
    monkeypatch.setattr(sys, "argv", ["check_lock.py", "--repair", "3.12.999"])
    with pytest.raises(SystemExit, match="does not match"):
        check.main()
