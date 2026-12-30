"""Check local campaign saves through the session and revision boundaries."""
import json
from pathlib import Path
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
DEW = dict(amber=27, rank=1, cleared=2, stars=[3, 1] + [0] * 24, deck=[0, 1], sound=True)
GAMES = [("spark", SPARK), ("aero", AERO), ("dew", DEW)]


def distinct(profile, i):
    if "stars" in profile:
        return dict(profile, amber=50 + i)
    return dict(profile, best=[530 + i, *profile["best"][1:]])


def test_accounts_and_games_have_independent_saves_after_restart(tmp_path):
    path = tmp_path / "hub.sqlite3"
    admin = admin_client(path)
    players = [register(admin.app, "探索者甲"), register(admin.app, "探索者乙"), admin]
    for i, player in enumerate(players):
        apps = player.get("/api/apps").json()
        assert [(a["name"], a["route"]) for a in apps[3:6]] == [
            ("霆芽荒野", "/apps/spark"), ("星隼航线", "/apps/aero"), ("露庭守望", "/apps/dew")]
        for game, profile in GAMES:
            url = "/api/arcade/" + game
            payload = distinct(profile, i)
            assert player.get(url).json() == {"revision": 0, "profile": None}
            assert player.put(url, json=dict(revision=0, profile=payload)).json() == {"revision": 1}
    reopened = create_app(path)
    for i, player in enumerate(players):
        restored = local_client(reopened, cookies=player.cookies)
        for game, profile in GAMES:
            response = restored.get("/api/arcade/" + game)
            assert response.headers["cache-control"] == "no-store"
            expected = distinct(profile, i)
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
    elif game == "dew":
        invalid.extend([dict(stars=[0] * 25), dict(stars=[0] * 25 + [4]), dict(stars=[True] * 26),
                        dict(deck=list(range(7))), dict(deck=[16]), dict(deck=[False]), dict(rank=6),
                        dict(cleared=26), dict(amber=-1), dict(amber=1_000_000)])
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


@pytest.mark.parametrize("game,short,key", [("spark", SPARK, "spark.rift"), ("aero", AERO, "aero.routes")])
def test_extension_survives_short_write_and_corruption_is_not_replaced(tmp_path, game, short, key):
    path = tmp_path / "campaign.sqlite3"
    owner = admin_client(path)
    url = "/api/arcade/" + game
    other = register(owner.app, "第二位玩家")
    long = dict(short, best=short["best"] + [104, 205, 365, 403])
    if game == "spark":
        long.update(cleared=8, strategy=3)
    assert owner.put(url, json=dict(profile=short, revision=0)).is_success
    assert owner.put(url, json=dict(profile=long, revision=1)).is_success
    assert other.get(url).json() == {"revision": 0, "profile": None}
    with transaction(path) as db:
        base = json.loads(db.execute("SELECT profile FROM arcade_profile WHERE game=?", (game,)).fetchone()[0])
        assert base["best"] == short["best"]
        if game == "spark":
            assert base["cleared"] == 4
    legacy = dict(short, best=[1] * len(short["best"]))
    legacy.pop("strategy", None)
    if game == "spark":
        legacy.update(cleared=0, skin=0)
    assert owner.put(url, json=dict(profile=legacy, revision=2)).is_success
    restored = local_client(create_app(path), cookies=owner.cookies)
    scores = [short["best"][0]] + [1] * (len(short["best"]) - 1) + long["best"][-4:]
    assert restored.get(url).json() == dict(revision=3, profile=dict(long, best=scores))
    broken = dict(long, best=long["best"][:-1])
    assert owner.put(url, json=dict(profile=broken, revision=3)).status_code == 422
    with transaction(path) as db:
        db.execute("UPDATE arcade_profile SET profile='bad' WHERE game=?", (key,))
    assert restored.get(url).status_code == 409
    assert restored.put(url, json=dict(profile=long, revision=3)).status_code == 409
    with transaction(path) as db:
        assert db.execute("SELECT profile FROM arcade_profile WHERE game=?", (key,)).fetchone() == ("bad",)


@pytest.mark.parametrize("game,case", json.loads(
    (Path(__file__).resolve().parents[2] / "frontend/tests/arcade/campaign-saves.json").read_text()
).items())
def test_new_campaign_authorization_and_restore(tmp_path, game, case):
    path = tmp_path / "hub.sqlite3"
    app = create_app(path)
    base = "/api/arcade/" + game
    payload = {"revision": 0, "profile": case["profile"]}
    assert local_client(app).get(base).status_code == 401
    a, b = register(app, "测试旅人甲"), register(app, "测试旅人乙")
    assert a.put(base, headers={"X-Hub-Session": "wrong"}, json=payload).status_code == 401
    for change in [*case["invalid"], {"other": 1}]:
        assert a.put(base, json=dict(payload, profile=case["profile"] | change)).status_code == 422
    assert a.put(base, json=payload).json() == {"revision": 1}
    assert a.put(base, json=payload).status_code == 409
    assert b.get(base).json() == {"revision": 0, "profile": None}
    reopened = local_client(create_app(path), cookies=a.cookies)
    assert reopened.get(base).json() == dict(payload, revision=1)


def test_frostline_records_survive_restart_and_classic_clients(tmp_path):
    fixtures = Path(__file__).resolve().parents[2] / "frontend/tests"
    cases = json.loads((fixtures / "frostline/score-cases.json").read_text())
    classic = json.loads((fixtures / "arcade/campaign-saves.json").read_text())["frostline"]["profile"]
    extended = dict(classic, scores=cases["valid"])
    path = tmp_path / "ski.sqlite3"
    app = create_app(path)
    a, b = register(app, "雪场甲"), register(app, "雪场乙")
    url = "/api/arcade/frostline"
    assert a.put(url, json=dict(revision=0, profile=classic)).json() == {"revision": 1}
    assert a.get(url).json() == dict(revision=1, profile=classic)
    assert a.put(url, json=dict(revision=1, profile=extended)).json() == {"revision": 2}
    a = local_client(create_app(path), cookies=a.cookies)
    assert a.get(url).json() == dict(revision=2, profile=extended)
    assert b.get(url).json() == dict(revision=0, profile=None)
    assert b.put(url, json=dict(revision=2, profile=classic)).status_code == 409
    assert a.put(url, json=dict(revision=1, profile=classic)).status_code == 409
    bad = [[0] * n for n in [*range(7, 42), 43, 84]]
    for index, value in cases["invalidCells"]:
        scores = cases["valid"].copy()
        scores[index] = value
        bad.append(scores)
    for scores in bad:
        payload = dict(revision=2, profile=dict(classic, scores=scores))
        assert a.put(url, json=payload).status_code == 422
    assert a.get(url).json() == dict(revision=2, profile=extended)
    assert a.put(url, json=dict(revision=2, profile=dict(classic, sound=False))).json() == {"revision": 3}
    assert a.get(url).json() == dict(revision=3, profile=dict(extended, sound=False))
