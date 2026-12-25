"""Offline Japanese study and the real loopback API, with disposable per-account stores."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
import json
from pathlib import Path
import re
from uuid import uuid4

import pytest

from backend.app.auth.permissions import ADMIN
from backend.app.main import create_app
from backend.app.modules import learning
from backend.app.modules.japanese.routes import words
from backend.tests.clients import admin_client, local_client, register


JP = "/api/japanese"
WORD = "it-029"
READING = dict(id=WORD, rev=0, mode="reading", choice=WORD)
JAPANESE_CALLS = [
    ("GET", JP + "/state", None),
    ("POST", JP + "/study", dict(id=WORD, rev=0, remembered=True)),
    ("POST", JP + "/favorite", dict(id=WORD, rev=0, favorite=True)),
    ("POST", JP + "/quiz", READING),
]


@pytest.fixture
def database(tmp_path):
    return tmp_path / "hub.sqlite3"


def state(client, module):
    response = client.get(module + "/state")
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    return response.json()


def test_denied_before_content_lookup_or_input_validation(database):
    app = create_app(database)
    anonymous = local_client(app)
    player = register(app, "learner")
    player.headers.update({"x-hub-role": "admin", "x-user-id": ADMIN})
    for method, path, body in JAPANESE_CALLS:
        response = anonymous.request(method, path, json=body)
        assert response.status_code == 401, path
        assert set(response.json()) == {"detail"}
        assert response.headers["cache-control"] == "no-store"
    assert anonymous.post(JP + "/quiz", content=b"{").status_code == 401
    assert player.get(JP + "/new").status_code == 403
    assert player.get(JP + "/state?user_id=" + ADMIN).status_code == 422
    for path in ("/api/apps", "/api/auth/session", JP + "/state"):
        result = player.get(path)
        assert result.status_code == 200
    assert not database.exists()  # A public lesson never claims the owner's original save.


def test_missing_cross_session_and_cross_origin_headers(database):
    admin = admin_client(database)
    player = register(admin.app, "student")
    for client, other in ((admin, player), (player, admin)):
        tag = client.headers.pop("x-hub-session")
        for method, path, body in JAPANESE_CALLS:
            assert client.request(method, path, json=body).status_code == 403
            if method == "POST":
                assert client.post(path, content=b"{").status_code == 403
            stale = {"x-hub-session": other.headers["x-hub-session"]}
            assert client.request(method, path, json=body, headers=stale).status_code == 401
            cross = {"origin": "https://example.org", "x-hub-session": tag}
            assert client.request(method, path, json=body, headers=cross).status_code == 403
        client.headers["x-hub-session"] = tag
    stale_tab = local_client(admin.app, cookies=admin.cookies)
    assert admin.post("/api/auth/logout").status_code == 204
    assert stale_tab.get(JP + "/state").status_code == 401
    assert stale_tab.post(JP + "/quiz", json=READING).status_code == 401


def test_japanese_progress_isolated_across_accounts_and_restart(database):
    admin = admin_client(database)
    first, second = (register(admin.app, name) for name in ("first", "second"))
    assert first.post(JP + "/favorite", json=dict(id=WORD, rev=0, favorite=True)).is_success
    assert second.post(JP + "/quiz", json=READING).json()["correct"] is True
    assert admin.post(JP + "/study", json=dict(id=WORD, rev=0, remembered=False)).is_success
    restarted = create_app(database)
    saved = []
    for client in (first, second, admin):
        snapshot = state(client, JP)
        restored = state(local_client(restarted, cookies=client.cookies), JP)
        assert restored["rev"] == snapshot["rev"] == 1
        assert restored["progress"] == snapshot["progress"]
        assert set(restored["progress"]) == {WORD}
        saved.append(restored["progress"][WORD])
    assert saved[0] == {"favorite": True}
    assert saved[1]["correct"] == 1 and saved[1]["stage"] == 1 and "favorite" not in saved[1]
    assert saved[2]["stage"] == 0 and "attempts" not in saved[2]


def test_japanese_first_write_preserves_active_poker_and_bridge_saves(database):
    client = register(create_app(database), "player")
    deal = dict(id=str(uuid4()), action="create", version=0)
    assert client.post("/api/poker/actions", json=deal).is_success
    table = client.get("/api/poker/table").json()
    board = client.post("/api/bridge/next", json=dict(rev=0, value="club", seat=3)).json()
    assert table["hand"] and board["seat"] == 3
    assert client.post(JP + "/quiz", json=READING).is_success
    restarted = local_client(create_app(database), cookies=client.cookies)
    assert restarted.get("/api/bridge/state").json() == board
    assert restarted.get("/api/poker/table").json() == table
    assert state(restarted, JP)["progress"][WORD]["attempts"] == 1


def test_japanese_invalid_updates_and_racing_replay(database):
    client = register(create_app(database), "learner")
    for extra, code in [({"id": "unknown"}, 404), ({"choice": "unknown"}, 422),
                        ({"id": "daily-017"}, 422), ({"mode": "kana"}, 422), ({"rev": True}, 422), ({"rev": -1}, 422),
                        ({"correct": True}, 422), ({"user_id": ADMIN}, 422)]:
        assert client.post(JP + "/quiz", json={**READING, **extra}).status_code == code
    assert client.post(JP + "/study", json=dict(id=WORD, rev=0, remembered=1)).status_code == 422
    assert state(client, JP)["progress"] == {}
    tab = local_client(client.app, cookies=client.cookies)
    with ThreadPoolExecutor(2) as pool:
        results = pool.map(lambda c: c.post(JP + "/quiz", json=READING), [client, tab])
        assert sorted(r.status_code for r in results) == [200, 409]
    snapshot = state(tab, JP)
    assert snapshot["rev"] == 1 and snapshot["progress"][WORD]["attempts"] == 1


def test_japanese_each_mistake_requires_its_own_correction(database, monkeypatch):
    client = register(create_app(database), "learner")
    monkeypatch.setattr(learning, "today", lambda: date(2028, 2, 28))

    def quiz(rev, mode, choice):
        body = dict(id=WORD, rev=rev, mode=mode, choice=choice)
        result = client.post(JP + "/quiz", json=body).json()
        assert result["correct"] is (choice == WORD)
        return result["record"]

    assert quiz(0, "meaning", "daily-001")["mistakes"] == ["meaning"]
    assert quiz(1, "reading", "it-001")["mistakes"] == ["meaning", "reading"]
    marked = client.post(JP + "/study", json=dict(id=WORD, rev=2, remembered=True)).json()["record"]
    assert marked["stage"] == 0 and marked["due"] == "2028-02-28"
    partial = quiz(3, "meaning", WORD)
    assert partial["mistakes"] == ["reading"] and partial["stage"] == 0
    fixed = quiz(4, "reading", WORD)
    assert fixed["mistakes"] == [] and fixed["due"] == "2028-02-29"
    assert (fixed["correct"], fixed["attempts"], fixed["sessions"]) == (2, 4, 5)
    assert quiz(5, "reading", WORD)["stage"] == 1
    monkeypatch.setattr(learning, "today", lambda: date(2028, 2, 29))
    assert state(client, JP)["today"] == fixed["due"]
    assert quiz(6, "reading", WORD)["due"] == "2028-03-03"


def test_schedule_caps_and_resets(monkeypatch):
    current = date(2027, 12, 31)
    monkeypatch.setattr(learning, "today", lambda: current)
    progress = {}
    for days in (1, 3, 7, 14, 30, 60, 60):
        learning.schedule(progress, True)
        assert progress["last"] == current.isoformat()
        current += timedelta(days=days)
        assert progress["due"] == current.isoformat()
    learning.schedule(progress, False)
    assert progress["stage"] == 0 and progress["due"] == current.isoformat()


def content(folder, name):
    path = Path(learning.__file__).parent / folder / name
    return json.loads(path.read_text(encoding="utf-8"))


def test_japanese_content_integrity():
    items = content("japanese", "daily.json") + content("japanese", "tech.json")
    assert len(items) == len(words()) >= 150
    for key in ("id", "term", "reading", "meaning", "example", "kana", "translation"):
        assert len({item[key] for item in items}) == len(items), key
    counts = Counter((item["topic"], item["level"]) for item in items)
    for topic in ("日常口语", "职场敬语", "IT 日语", "通用进阶"):
        for level in ("N3", "N2", "N1"):
            assert counts[topic, level] >= 8
    for item in items:
        assert re.fullmatch(r"[a-z]+-\d{3}", item["id"])
        assert all(item[key].strip() for key in ("scene", "pos", "usage", "meaning", "translation"))
        assert re.fullmatch(r"[ぁ-ゖァ-ヶー・]+", item["reading"]), item["id"]
        assert re.fullmatch(r"[ぁ-ゖァ-ヶー・。、？！「」]+", item["kana"]), item["id"]
        assert item["term"] in item["example"] and item["reading"] in item["kana"], item["id"]
        assert re.findall("[。、？！]", item["example"]) == re.findall("[。、？！]", item["kana"])
    by_term = {item["term"]: item["reading"] for item in items}
    assert by_term["引数"] == "ひきすう" and by_term["冪等性"] == "べきとうせい"
