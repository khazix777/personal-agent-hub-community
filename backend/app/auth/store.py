"""Local accounts. Never construct a database path from a submitted username."""
from contextlib import closing, contextmanager
import hashlib
from pathlib import Path
import re
import secrets
import sqlite3
import time
import unicodedata

from ..db import transaction
from .permissions import ADMIN, User

ITERATIONS = 600_000
SESSION_SECONDS = 12 * 3600


class AuthError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def normalize(name: str) -> tuple[str, str]:
    name = unicodedata.normalize("NFKC", name).strip()
    if not 3 <= len(name) <= 32 or not all(c.isalnum() or c in "_-" for c in name):
        raise AuthError("用户名须为 3–32 个文字、数字、下划线或短横线")
    return name, name.casefold()


def validate_password(password: str, *, admin=False):
    minimum = 16 if admin else 12
    if not minimum <= len(password) <= 128 or len(password.strip()) < minimum:
        raise AuthError(f"密码须为 {minimum}–128 个字符，首尾空白不计入最短长度")
    if admin and (len(set(password)) < 8 or not any(c.isalpha() for c in password)
                  or not any(not c.isalnum() and not c.isspace() for c in password)
                  or not any(c.isdigit() for c in password) or ADMIN in password.casefold()):
        raise AuthError("请使用不含用户名的强密码，混合字母、数字与符号，至少 8 种不同字符")


def derive(password: str, salt: bytes, iterations: int) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)


def token_hash(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


def checked(path: Path) -> Path:
    # Reject links/junctions and aliased files, including dangling symlinks.
    if (path.is_symlink() or path.parent.is_symlink() or path.parent.is_junction()
            or path.is_junction() or (path.exists() and (not path.is_file() or path.stat().st_nlink != 1))):
        raise OSError("不安全的数据路径")
    return path


class Accounts:
    def __init__(self, database: Path):
        self.legacy = database
        self.path = database.with_name(database.name + ".auth.sqlite3")
        self.players = database.with_name(database.name + ".players")

    @contextmanager
    def connect(self):
        with transaction(checked(self.path)) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY, username TEXT NOT NULL, name_key TEXT UNIQUE NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('admin','user')),
                salt BLOB NOT NULL, iterations INTEGER NOT NULL, digest BLOB NOT NULL,
                CHECK ((role='admin') = (name_key='khazix777')))""")
            db.execute("""CREATE TABLE IF NOT EXISTS sessions (
                digest BLOB PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
                expires INTEGER NOT NULL, tag TEXT NOT NULL)""")
            db.execute("CREATE TABLE IF NOT EXISTS attempts (name_key TEXT NOT NULL, at INTEGER NOT NULL)")
            yield db

    def game_path(self, user: User) -> Path:
        if user.role == "admin" and user.username == ADMIN:
            return checked(self.legacy)
        if user.role != "user" or not re.fullmatch("[0-9a-f]{32}", user.id):
            raise OSError("账户数据无效")
        return checked(self.players / (user.id + ".sqlite3"))

    def game_paths(self):
        with self.connect() as db:
            return [self.game_path(User(*row)) for row in db.execute("SELECT id,username,role FROM users")]

    def active_ids(self):
        with self.connect() as db:
            rows = db.execute("SELECT DISTINCT user_id FROM sessions WHERE expires>?", (int(time.time()),))
            return {user_id for user_id, in rows}

    @staticmethod
    def _insert(db, username, key, role, password):
        user = User(secrets.token_hex(16), username, role)
        salt = secrets.token_bytes(16)
        digest = derive(password, salt, ITERATIONS)
        db.execute("INSERT INTO users VALUES (?,?,?,?,?,?,?)",
                   (user.id, username, key, role, salt, ITERATIONS, digest))
        return user

    def initialize_admin(self, password: str) -> bool:
        """Only the local CLI can bind the original database. No copying into live player saves."""
        validate_password(password, admin=True)
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM users WHERE name_key=? OR role='admin'", (ADMIN,)).fetchone():
                return False
            if checked(self.legacy).exists():
                self._backup_legacy()
            # This unique row is the ownership record. Leave every legacy table intact.
            self._insert(db, ADMIN, ADMIN, "admin", password)
            return True

    def _backup_legacy(self):
        backup = self.legacy.with_name(self.legacy.name + ".before-accounts-" + secrets.token_hex(16))
        partial = backup.with_name(backup.name + ".partial")
        uri = self.legacy.resolve().as_uri() + "?mode=ro"
        with closing(sqlite3.connect(uri, uri=True)) as source:
            if source.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise sqlite3.DatabaseError("原存档校验失败")
            partial.touch(mode=0o600, exist_ok=False)
            with closing(sqlite3.connect(partial)) as dest:
                source.backup(dest)
                if dest.execute("PRAGMA quick_check").fetchone() != ("ok",):
                    raise sqlite3.DatabaseError("存档备份校验失败")
        if backup.exists():
            raise FileExistsError("备份已存在")
        partial.rename(backup)

    def _reserve_attempt(self, key):
        # Commit before verification, including concurrent and failed requests.
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            now = int(time.time())
            db.execute("DELETE FROM attempts WHERE at<=?", (now - 60,))
            count, same = db.execute("SELECT count(*), count(*) FILTER (WHERE name_key=?) FROM attempts",
                                     (key,)).fetchone()
            if same >= 8 or count >= 40:
                raise AuthError("尝试过于频繁，请一分钟后再试", 429)
            db.execute("INSERT INTO attempts VALUES (?,?)", (key, now))

    def authenticate(self, name: str, password: str, *, register: bool, previous: str):
        username, key = normalize(name)
        if register:
            if key == ADMIN:
                raise AuthError("该用户名不可用", 409)
            validate_password(password)
        self._reserve_attempt(key)
        with self.connect() as db:
            if register:
                db.execute("BEGIN IMMEDIATE")
                if db.execute("SELECT 1 FROM users WHERE name_key=?", (key,)).fetchone():
                    raise AuthError("该用户名不可用", 409)
                user = self._insert(db, username, key, "user", password)
            else:
                row = db.execute("""SELECT id,username,role,salt,iterations,digest FROM users
                                    WHERE name_key=?""", (key,)).fetchone()
                salt, cost, expected = row[3:] if row else (bytes(16), ITERATIONS, bytes(32))
                if not secrets.compare_digest(derive(password, salt, cost), expected) or not row:
                    raise AuthError("用户名或密码错误", 401)
                user = User(*row[:3])
                db.execute("DELETE FROM attempts WHERE name_key=?", (key,))
            token, tag = secrets.token_urlsafe(32), secrets.token_urlsafe(16)
            now = int(time.time())
            db.execute("DELETE FROM sessions WHERE digest=? OR expires<=?", (token_hash(previous), now))
            db.execute("INSERT INTO sessions VALUES (?,?,?,?)",
                       (token_hash(token), user.id, now + SESSION_SECONDS, tag))
            return user, token, tag

    def session(self, token: str):
        if not re.fullmatch("[A-Za-z0-9_-]{43}", token):
            return None
        with self.connect() as db:
            row = db.execute("""SELECT users.id,username,role,tag FROM sessions
                JOIN users ON users.id=sessions.user_id WHERE sessions.digest=? AND expires>?""",
                             (token_hash(token), int(time.time()))).fetchone()
            return (User(*row[:3]), row[3]) if row else None

    def lookup(self, token: str):
        session = self.session(token)
        return session[0] if session else None

    def revoke(self, token: str):
        with self.connect() as db:
            db.execute("DELETE FROM sessions WHERE digest=?", (token_hash(token),))
