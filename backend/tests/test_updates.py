from concurrent.futures import ThreadPoolExecutor
from threading import Event
from uuid import uuid4

import pytest

from backend.app.updates.checkout import ORIGIN
from backend.tests.clients import admin_client, register
from backend.tests.update_fixture import URL, candidate, fixture, git


@pytest.fixture
def setup(tmp_path):
    checkout = fixture(tmp_path)
    database = tmp_path / "game.db"
    client = admin_client(database, updater=checkout, headers={"x-hub-client": "local-ui"})
    token = client.get("/api/updates/session").json()["csrf"]
    client.headers.update({"x-hub-csrf": token})
    return checkout, client, database


def check(client):
    return client.post("/api/updates/check").json()


def apply(client, ticket):
    return client.post("/api/updates/apply", json={"ticket": ticket})


def test_fast_forward_and_single_use(setup):
    checkout, client, database = setup
    offer = check(client)
    assert offer["mode"] == "ready" and offer["current"] != offer["candidate"]
    assert apply(client, offer["ticket"]).json() == {"current": offer["candidate"]}
    assert checkout.head() == offer["candidate"]
    assert apply(client, offer["ticket"]).status_code == 409
    assert check(client)["mode"] == "current" and not database.exists()


@pytest.mark.parametrize("change", ["dirty", "wrong_branch", "changed_tip", "unsupported", "diverged", "offline"])
def test_revalidate_before_apply(setup, change):
    checkout, client, _ = setup
    offer = check(client)
    if change == "dirty":
        (checkout.root / "notes.txt").write_text("mine")
    elif change == "wrong_branch":
        git(checkout.root, "switch", "-c", "my-work")
    elif change == "changed_tip":
        candidate(checkout.upstream)
    elif change == "unsupported":
        candidate(checkout.upstream, "frontend/package.json")
    elif change == "diverged":
        candidate(checkout.root, "personal.txt")
    else:
        checkout.upstream.rename(checkout.upstream.with_name("unavailable"))
    original = checkout.head()
    assert apply(client, offer["ticket"]).status_code == 409
    assert checkout.head() == original
    fresh = check(client)
    assert fresh["mode"] == {"offline": "offline", "changed_tip": "ready"}.get(change, "manual")
    if change == "dirty":
        assert (checkout.root / "notes.txt").read_text() == "mine"


@pytest.mark.parametrize("header,value", [
    ("origin", ""), ("origin", "http://localhost:5173"), ("host", "example.invalid"),
    ("sec-fetch-site", "cross-site"), ("x-hub-csrf", ""), ("x-hub-client", "")
])
def test_request_boundary(setup, header, value):
    checkout, client, _ = setup
    previous = checkout.head()
    offer = check(client)
    client.headers.pop(header, None)
    if value:
        client.headers[header] = value
    assert apply(client, offer["ticket"]).status_code == 403
    assert checkout.head() == previous


def test_fixed_request_and_in_progress_hand(setup):
    checkout, client, _ = setup
    offer = check(client)
    assert client.post("/api/updates/apply", json={"ticket": offer["ticket"], "branch": "elsewhere"}).status_code == 422
    assert client.post("/api/poker/actions", json={"id": str(uuid4()), "version": 0, "action": "create"}).is_success
    assert check(client)["playing"]
    assert apply(client, offer["ticket"]).status_code == 409
    assert checkout.head() == offer["current"]


def test_game_commands_wait_for_apply(setup, monkeypatch):
    checkout, client, _ = setup
    started, release = Event(), Event()
    original = checkout.apply
    def paused_apply(offer):
        started.set()
        assert release.wait(5)
        original(offer)
    monkeypatch.setattr(checkout, "apply", paused_apply)
    ticket = check(client)["ticket"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        update = pool.submit(apply, client, ticket)
        assert started.wait(3)
        game = pool.submit(client.post, "/api/poker/actions",
                           json={"id": str(uuid4()), "version": 0, "action": "create"})
        assert not game.done()
        release.set()
        assert update.result().is_success and game.result().is_success


def test_merge_failure_is_not_reported_as_success(setup):
    checkout, client, _ = setup
    offer = check(client)
    (checkout.root / ".git/index.lock").touch()
    assert apply(client, offer["ticket"]).status_code == 409
    assert checkout.head() == offer["current"]


def test_allowlist_and_wrong_repository(setup):
    checkout, client, _ = setup
    assert ORIGIN.fullmatch(URL) and ORIGIN.fullmatch(URL.replace("khazix777@", ""))
    git(checkout.root, "remote", "set-url", "origin", "https://github.com/example/other")
    assert check(client)["mode"] == "manual"


@pytest.mark.parametrize("path", ["backend/app/main.py", "scripts/dev-api.cmd", "frontend/src/LocalUpdate.vue",
                                  "data/hub.sqlite3", "frontend/src/modules/poker/NewFace.vue"])
def test_ineligible_changes_have_no_ticket(setup, path):
    checkout, client, _ = setup
    candidate(checkout.upstream, path)
    result = check(client)
    assert result["mode"] == "manual" and not result["ticket"]
    assert result["candidate"] == git(checkout.upstream, "rev-parse", "HEAD")


def test_check_cache_does_not_contact_remote_on_each_visit(setup, monkeypatch):
    checkout, client, _ = setup
    first = check(client)
    def unexpected_check():
        pytest.fail("a cached check contacted Git")
    monkeypatch.setattr(checkout, "inspect", unexpected_check)
    assert check(client) == first


def test_user_cannot_use_even_a_valid_update_ticket_or_csrf(setup):
    checkout, admin, _ = setup
    offer = check(admin)
    guest = register(admin.app, "guest")
    guest.headers.update({"x-hub-client": "local-ui", "x-hub-csrf": admin.headers["x-hub-csrf"]})
    assert guest.get("/api/updates/session").status_code == 403
    assert guest.post("/api/updates/check").status_code == 403
    assert apply(guest, offer["ticket"]).status_code == 403
    assert checkout.head() == offer["current"]
    assert apply(admin, offer["ticket"]).is_success


def test_admin_update_waits_for_other_players_hand(setup):
    checkout, admin, _ = setup
    offer = check(admin)
    guest = register(admin.app, "guest")
    create = {"id": str(uuid4()), "version": 0, "action": "create"}
    assert guest.post("/api/poker/actions", json=create).is_success
    assert check(admin)["playing"]
    assert apply(admin, offer["ticket"]).status_code == 409
    assert checkout.head() == offer["current"]


@pytest.mark.parametrize("admin", [True, False])
def test_bridge_board_started_after_check_blocks_update(setup, admin):
    checkout, client, _ = setup
    offer = check(client)
    assert not offer["playing"]
    player = client if admin else register(client.app, "player")
    assert player.get("/api/bridge/state").json()["phase"] == "ready"
    assert not check(client)["playing"]
    start = player.post("/api/bridge/next", json={"rev": 0, "value": "club", "seat": 1})
    assert start.json()["phase"] == "auction"
    assert check(client)["playing"]
    assert apply(client, offer["ticket"]).status_code == 409
    assert checkout.head() == offer["current"]


def test_nested_directory_cannot_report_another_checkout(setup):
    from backend.app.updates.checkout import Checkout, Manual
    checkout, _, _ = setup
    with pytest.raises(Manual):
        Checkout(checkout.root / "frontend").head()
