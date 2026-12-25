"""Offline-only browser fixture. Install before creating an app. No developer credentials."""
from email.message import Message
from io import BytesIO
from pathlib import Path
import sys
import json
from types import SimpleNamespace

from cryptography.hazmat.primitives.asymmetric import rsa
from pytest import MonkeyPatch
import uvicorn

from backend.app.main import create_app
from backend.app.modules.ai import local, plan_auth, plan_inference
from backend.app.modules.ai.runtime import encode
from backend.tests.test_plan_auth import Issuer


def offline(root, patch, answer="OK"):
    issuer = Issuer(rsa.generate_private_key(public_exponent=65537, key_size=2048))
    issuer.claims["email"] = "demo@example.invalid"
    issuer.revoke = [(200, {})] * 8
    state = SimpleNamespace(issuer=issuer, calls=[], status=200, answer=answer, complete=True,
                            slug="demo-model", before_read=lambda: None)

    original = plan_auth.Auth

    class LocalAuth(original):
        def __init__(self, owner, *, installation):
            super().__init__(owner, root, installation=installation)

        def begin(self, profile, redirect_uri):
            flow = super().begin(profile, redirect_uri)
            issuer.nonce = flow.nonce
            return flow

    class Capture:
        def __init__(self, host, timeout):
            assert host == "api.openai.com"

        def request(self, method, path, body, headers):
            state.calls.append((method, path, body, headers))
            self.path = path

        def getresponse(self):
            state.before_read()
            headers = Message()
            if self.path == "/v1/models":
                headers["Content-Type"] = "application/json"
                raw = encode({"models": [dict(visibility="list", slug=state.slug, display_name="Demo Model"),
                                         dict(visibility="hide", slug="hidden", display_name="Hidden")]})
            else:
                assert self.path == "/v1/responses"
                headers["Content-Type"] = "text/event-stream"
                raw = "data: " + encode(dict(type="response.output_text.delta", delta=state.answer)) + "\n\n"
                if state.complete:
                    counts = dict(input_tokens=7, output_tokens=3, total_tokens=10)
                    raw += "data: " + encode(dict(type="response.completed", response=dict(usage=counts))) + "\n\n"
            data = BytesIO(raw.encode())
            return SimpleNamespace(status=state.status, headers=headers, read1=data.read1)

        def close(self):
            pass

    state.local_calls = []
    tag = dict(name="qwen3.5:4b", model="qwen3.5:4b", size=4_000_000_000,
               details={"format": "gguf"}, digest="a" * 64)
    state.replies = {
        "tags": {"models": [tag]}, "ps": {"models": [dict(tag, size_vram=0)]},
        "show": dict(details=tag["details"], model_info={"general.architecture": "fixture"},
                     capabilities=["completion"]),
        "generate": dict(model=tag["name"], done=True, done_reason="stop", response="本机模拟回复"),
    }
    state.local_status = 200

    class Loopback:
        def __init__(self, host, port, timeout):
            assert (host, port) == ("127.0.0.1", 11434) and 0 < timeout <= 90

        def request(self, method, path, body=None, headers=None):
            self.endpoint = path.removeprefix("/api/")
            assert path.startswith("/api/") and self.endpoint in state.replies
            assert not headers or headers == {"Content-Type": "application/json"}
            state.local_calls.append((method, path, json.loads(body) if body else None))

        def getresponse(self):
            data = BytesIO(encode(state.replies[self.endpoint]).encode())
            headers = Message()
            headers["Content-Type"] = "application/json"
            headers["Location"] = "https://invalid.invalid/"
            return SimpleNamespace(status=state.local_status, headers=headers, read1=data.read1)

        def close(self):
            pass

    patch.setattr(local, "offline_service", lambda: (1, 2))
    patch.setattr(local, "resources", lambda: (10, 30))
    patch.setattr(local, "HTTPConnection", Loopback)
    patch.setattr(plan_auth, "Auth", LocalAuth)
    patch.setattr(plan_auth, "HTTPSConnection", None)
    patch.setattr(plan_auth, "_request", issuer)
    patch.setattr(plan_inference, "HTTPSConnection", Capture)
    return state


if __name__ == "__main__":
    path = Path(sys.argv[1])
    offline(path.parent / "isolated", MonkeyPatch())
    uvicorn.run(create_app(path, ui_port=5183), host="127.0.0.1", port=8775, proxy_headers=False, access_log=False)
