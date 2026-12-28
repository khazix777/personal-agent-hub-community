"""Check local campaign saves through the session and revision boundaries."""
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

from backend.app.db import transaction
from backend.app.main import create_app
from backend.tests.clients import admin_client, local_client, register

SPARK = dict(coins=95, cleared=1, skin=2, starter=3, forge=[1, 2, 3, 4, 5],
             best=[30, 0, 0, 0], auto=True, mode=0, strategy=1, sound=True, high=False)
AERO = dict(credits=81, best=[410, 0, 0], frame=1, cannon=1, hull=2, gun=3,
            wing=4, rocket=5, hard=False, sound=False, high=True)
GAMES = [("spark", SPARK), ("aero", AERO)]


def test_accounts_and_games_have_independent_saves_after_restart(tmp_path):
    path = tmp_path / "hub.sqlite3"
    admin = admin_client(path)
    players = [register(admin.app, "探索者甲"), register(admin.app, "探索者乙"), admin]
    for i, player in enumerate(players):
        apps = player.get("/api/apps").json()
        assert [(a["name"], a["route"]) for a in apps[-2:]] == [
            ("霆芽荒野", "/apps/spark"), ("星隼航线", "/apps/aero")]
        for game, profile in GAMES:
            url = "/api/arcade/" + game
            payload = dict(profile, best=[530 + i, *profile["best"][1:]])
            assert player.get(url).json() == {"revision": 0, "profile": None}
            assert player.put(url, json=dict(revision=0, profile=payload)).json() == {"revision": 1}
    reopened = create_app(path)
    for i, player in enumerate(players):
        restored = local_client(reopened, cookies=player.cookies)
        for game, profile in GAMES:
            response = restored.get("/api/arcade/" + game)
            assert response.headers["cache-control"] == "no-store"
            expected = dict(profile, best=[530 + i, *profile["best"][1:]])
            assert response.json() == {"revision": 1, "profile": expected}


def test_arcade_writes_leave_existing_games_intact(tmp_path):
    path = tmp_path / "hub.sqlite3"
    client = register(create_app(path), "探险家")
    deal = dict(id=str(uuid4()), action="create", version=0)
    assert client.post("/api/poker/actions", json=deal).is_success
    table = client.get("/api/poker/table").json()
    board = client.post("/api/bridge/next", json=dict(rev=0, value="club", seat=3)).json()
    assert table["hand"] and board["seat"] == 3
    for game, profile in GAMES:
        assert client.put("/api/arcade/" + game, json=dict(revision=0, profile=profile)).is_success
    restored = local_client(create_app(path), cookies=client.cookies)
    assert restored.get("/api/bridge/state").json() == board
    assert restored.get("/api/poker/table").json() == table


@pytest.mark.parametrize("game,profile", GAMES)
def test_session_and_input_validation_before_writes(tmp_path, game, profile):
    app = create_app(tmp_path / "hub.sqlite3")
    url = "/api/arcade/" + game
    payload = dict(revision=0, profile=profile)
    anonymous = local_client(app)
    assert anonymous.get(url).status_code == anonymous.put(url, json=payload).status_code == 401
    client = register(app, "驾驶员")
    without_tag = local_client(app)
    without_tag.cookies.update(client.cookies)
    assert without_tag.get(url).status_code == without_tag.put(url, json=payload).status_code == 403
    assert client.put(url, headers={"X-Hub-Session": "old"}, json=payload).status_code == 401
    assert client.put(url, headers={"Origin": "http://localhost"}, json=payload).status_code == 403
    assert client.get(url + "?id=other").status_code == 422
    assert client.put(url + "?user=other", json=payload).status_code == 422
    assert client.post(url, json=payload).status_code == 403
    assert client.get("/api/arcade/future").status_code == 403
    assert client.put(url, content=b"wrong").status_code == 415
    assert client.put(url, json={"bad": "a" * 5000}).status_code == 413
    assert client.put(url, json=dict(payload, revision=True)).status_code == 422
    assert client.put(url, json=dict(payload, username="other")).status_code == 422
    other = AERO if game == "spark" else SPARK
    assert client.put(url, json=dict(payload, profile=other)).status_code == 422
    invalid = [dict(sound=1), dict(high=None), dict(best=[]), dict(player="other")]
    if game == "spark":
        invalid.extend([dict(forge=[0]), dict(mode=3), dict(coins=-1), dict(skin="2"),
                        dict(strategy=-1), dict(strategy=True), dict(strategy=4)])
    else:
        invalid.extend([dict(credits=-1), dict(wing=6), dict(gun=0), dict(frame=2), dict(cannon="1")])
    for change in invalid:
        assert client.put(url, json=dict(payload, profile=profile | change)).status_code == 422
    assert client.get(url).json() == {"revision": 0, "profile": None}


def test_racing_writers_and_unreadable_data(tmp_path):
    path = tmp_path / "hub.sqlite3"
    first = admin_client(path)
    second = local_client(first.app, cookies=first.cookies)
    url = "/api/arcade/aero"

    def save(tab):
        client, credits = tab
        return client.put(url, json=dict(revision=0, profile=dict(AERO, credits=credits))).status_code

    with ThreadPoolExecutor(2) as pool:
        codes = list(pool.map(save, [(first, 10), (second, 20)]))
    assert sorted(codes) == [200, 409]
    assert first.get(url).json()["profile"]["credits"] == [10, 20][codes.index(200)]
    with transaction(path) as db:
        db.execute("UPDATE arcade_profile SET profile='future' WHERE game='aero'")
    assert first.get(url).status_code == 409
    assert first.put(url, json=dict(revision=1, profile=AERO)).status_code == 409
    with transaction(path) as db:
        assert db.execute("SELECT revision, profile FROM arcade_profile").fetchone() == (1, "future")


def test_spark_strategy_not_reset_by_partial_client(tmp_path):
    path = tmp_path / "hub.sqlite3"
    client = register(create_app(path), "萤火虫")
    url = "/api/arcade/spark"
    selected = dict(SPARK, strategy=3)
    assert client.put(url, json=dict(revision=0, profile=selected)).json() == {"revision": 1}
    assert client.put(url, json=dict(revision=0, profile=SPARK)).status_code == 409
    payload = dict(SPARK, coins=230)
    del payload["strategy"]
    assert client.put(url, json=dict(revision=1, profile=payload)).json() == {"revision": 2}
    reopened = local_client(create_app(path), cookies=client.cookies)
    assert reopened.get(url).json() == dict(revision=2, profile=dict(selected, coins=230))
