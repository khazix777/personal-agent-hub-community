"""Shared local database and request limits."""
from contextlib import contextmanager
import json
import sqlite3
from threading import Lock
from time import monotonic, time

from ...auth.store import checked
from ...db import transaction


def epoch():
    return int(time())


def midnight(now):
    """Start of this Asia/Tokyo day. No tzdata dependency on Windows."""
    return (now + 32400) // 86400 * 86400 - 32400


class Failure(Exception):
    """Only for fixed messages safe to display. Never include provider exceptions."""


def unique_fields(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError
    return result


def token_count(value):
    return value if type(value) is int and 0 <= value < 2**63 else None


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


@contextmanager
def connect(path, *, write=False):
    with transaction(checked(path)) as db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db


class Throttle:
    def __init__(self, stop, interval=1.0):
        self.stop, self.interval = stop, interval
        self.lock = Lock()
        self.next = 0.0

    def wait(self):
        with self.lock:
            if self.stop.wait(max(0, self.next - monotonic())):
                raise Failure("服务正在停止")
            self.next = monotonic() + self.interval
