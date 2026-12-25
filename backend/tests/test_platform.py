import sqlite3

import pytest
from fastapi.testclient import TestClient

from backend.app.auth.store import Accounts
from backend.app.db import transaction
from backend.app.main import create_app


def test_health_creates_local_database(tmp_path):
    path = tmp_path / "nested" / "hub.sqlite3"
    response = TestClient(create_app(path)).get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert Accounts(path).path.is_file() and not path.exists()


def test_health_reports_invalid_database(tmp_path):
    path = tmp_path / "broken"
    Accounts(path).path.write_bytes(b"invalid sqlite file" * 100)
    assert TestClient(create_app(path)).get("/api/health").status_code == 503


def test_transactions_commit_and_rollback(tmp_path):
    path = tmp_path / "test.sqlite3"
    with transaction(path) as db:
        db.execute("CREATE TABLE sample (value INTEGER UNIQUE)")
        db.execute("INSERT INTO sample VALUES (1)")
    with pytest.raises(sqlite3.IntegrityError), transaction(path) as db:
        db.execute("INSERT INTO sample VALUES (2)")
        db.execute("INSERT INTO sample VALUES (1)")
    with transaction(path) as db:
        assert db.execute("SELECT value FROM sample").fetchall() == [(1,)]
        assert db.execute("PRAGMA foreign_keys").fetchone() == (1,)
