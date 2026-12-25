"""One opaque host ID per installation. Separate credentials for each local user."""
from contextlib import contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import stat
import tempfile
from threading import Lock
import uuid

from .runtime import Failure, encode, unique_fields

_LOCK = Lock()
_LIMIT = 4 * 1024 * 1024


def _dpapi(data: bytes, *, decrypt: bool) -> bytes:
    """Use the current Windows user only. Never fall back to writing plaintext."""
    import ctypes as ct
    from ctypes import wintypes

    class Blob(ct.Structure):
        _fields_ = [("size", wintypes.DWORD), ("ptr", ct.c_void_p)]

    library = ct.WinDLL("crypt32", use_last_error=True)
    crypt = library.CryptUnprotectData if decrypt else library.CryptProtectData
    crypt.argtypes = [ct.POINTER(Blob), ct.c_void_p, ct.c_void_p, ct.c_void_p, ct.c_void_p,
                      wintypes.DWORD, ct.POINTER(Blob)]
    crypt.restype = wintypes.BOOL
    free = ct.WinDLL("kernel32").LocalFree
    free.argtypes = [ct.c_void_p]
    free.restype = ct.c_void_p
    buffer = ct.create_string_buffer(data)
    source, result = Blob(len(data), ct.addressof(buffer)), Blob()
    # CRYPTPROTECT_UI_FORBIDDEN. In particular, no CRYPTPROTECT_LOCAL_MACHINE.
    if not crypt(ct.byref(source), None, None, None, None, 1, ct.byref(result)):
        raise OSError
    try:
        return ct.string_at(result.ptr, result.size)
    finally:
        free(result.ptr)


def _check(info, *, directory=False):
    correct_type = stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)
    if (not correct_type or (not directory and info.st_nlink != 1)
            or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise OSError
    if os.name == "posix" and (info.st_uid != os.geteuid() or info.st_mode & 0o077):
        raise OSError


@contextmanager
def _open(path: Path, *, lock=False):
    if os.name == "nt":
        try:
            _check(path.lstat())
        except FileNotFoundError:
            if not lock:
                raise
    mode = os.O_RDWR | os.O_CREAT if lock else os.O_RDONLY
    mode |= os.O_BINARY if os.name == "nt" else os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(path, mode, 0o600), "r+b" if lock else "rb") as file:
        _check(os.fstat(file.fileno()))
        if lock:
            # Closing this independent file handle releases the interprocess lock.
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(file.fileno(), msvcrt.LK_LOCK, 1)
            else:
                import fcntl
                fcntl.flock(file.fileno(), fcntl.LOCK_EX)
        yield file


class Vault:
    def __init__(self, owner: str, root: Path | None, installation: str):
        self.installation = sha256(installation.encode()).hexdigest()
        self.owner = sha256((self.installation + owner).encode()).hexdigest()
        self.root = root

    @staticmethod
    def _read(path):
        with _open(path) as file:
            data = file.read(_LIMIT + 1)
        if len(data) > _LIMIT:
            raise OSError
        raw = _dpapi(data, decrypt=True) if os.name == "nt" else data
        return json.loads(raw, object_pairs_hook=unique_fields)

    @contextmanager
    def locked(self, *, create=False):
        """Serialize the complete read/refresh/replace operation, even across processes."""
        try:
            if os.name not in {"nt", "posix"}:
                raise OSError
            # An explicit root is used only for isolated test installations.
            base = self.root if self.root is not None else Path.home()
            folder = base / (".hub-ai-" + self.installation)
            if self.root is None:
                if folder.resolve().is_relative_to(Path(__file__).resolve().parents[4]):
                    raise OSError
                if os.name == "posix":
                    home = base.stat()
                    if home.st_uid != os.geteuid() or home.st_mode & 0o022:
                        raise OSError
            with _LOCK:
                if create:
                    folder.mkdir(mode=0o700, parents=self.root is not None, exist_ok=True)
                try:
                    _check(folder.lstat(), directory=True)
                except FileNotFoundError:
                    yield None
                    return
                with _open(folder / "lock", lock=True):
                    self.path = folder / ("vault-" + self.owner)
                    try:
                        host = self._read(folder / "host")
                    except FileNotFoundError:
                        if any(folder.glob("vault-*")):
                            raise OSError
                        if not create:
                            yield None
                            return
                        host = uuid.uuid4().urn
                        self._write(folder / "host", host)
                    if uuid.UUID(host).urn != host or uuid.UUID(host).version != 4:
                        raise OSError
                    try:
                        record = self._read(self.path)
                    except FileNotFoundError:
                        if not create:
                            yield None
                            return
                        record = dict(owner=self.owner, host=host, revision=0, active=None, profiles={})
                        self.save(record)
                    if record["owner"] != self.owner or record["host"] != host:
                        raise OSError
                    yield record
        except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError, ImportError):
            raise Failure("无法安全读取或保存 ChatGPT 凭据，请检查系统账户和私有目录权限") from None

    def save(self, record):
        """Call only under locked(). No plaintext temp files on Windows."""
        self._write(self.path, record)

    @staticmethod
    def _write(path, record):
        raw = encode(record).encode()
        data = _dpapi(raw, decrypt=False) if os.name == "nt" else raw
        if len(data) > _LIMIT:
            raise OSError
        fd, name = tempfile.mkstemp(dir=path.parent)
        try:
            with os.fdopen(fd, "wb") as file:
                _check(os.fstat(fd))
                file.write(data)
                file.flush()
                os.fsync(fd)
            os.replace(name, path)
            if os.name == "posix":
                directory = os.open(path.parent, os.O_DIRECTORY)
                try:
                    os.fsync(directory)
                finally:
                    os.close(directory)
        finally:
            Path(name).unlink(missing_ok=True)
