"""Loopback HTTP clients for the disposable per-test stores."""
from secrets import token_urlsafe

from fastapi.testclient import TestClient

from backend.app.auth.store import Accounts
from backend.app.main import create_app

HOST = "http://127.0.0.1:5173"


def local_client(app, *, cookies=None, headers=None):
    client = TestClient(app, base_url=HOST, client=("127.0.0.1", 33333), cookies=cookies,
                        headers={"origin": HOST, **(headers or {})})
    if cookies:
        client.headers["x-hub-session"] = client.get("/api/auth/session").json()["sessionTag"]
    return client


def new_password():
    return token_urlsafe(24) + "Aa4!"


def admin_client(database, *, updater=None, headers=None):
    password = new_password()
    Accounts(database).initialize_admin(password)
    client = local_client(create_app(database, updater=updater), headers=headers)
    result = client.post("/api/auth/login", json={"username": "khazix777", "password": password})
    assert result.status_code == 200 and result.json()["role"] == "admin"
    client.headers["x-hub-session"] = result.json()["sessionTag"]
    return client


def register(app, username):
    client = local_client(app)
    result = client.post("/api/auth/register", json={"username": username, "password": new_password()})
    assert result.status_code == 200 and result.json()["role"] == "user"
    client.headers["x-hub-session"] = result.json()["sessionTag"]
    return client
