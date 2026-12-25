from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path
import sqlite3

DEFAULT_DATABASE = Path(__file__).resolve().parents[2] / "data" / "hub.sqlite3"


@contextmanager
def transaction(path: Path) -> Iterator[sqlite3.Connection]:
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as connection:
        connection.execute("PRAGMA foreign_keys = ON")
        with connection:
            yield connection
