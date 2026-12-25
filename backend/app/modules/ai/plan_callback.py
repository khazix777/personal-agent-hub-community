"""One short-lived, unprivileged code receiver. Only the initiating Hub session can redeem."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from secrets import compare_digest, token_urlsafe
from threading import Event, Lock, Thread
from time import monotonic
from urllib.parse import parse_qsl

from .runtime import Failure

PATH = "/auth/callback"
TTL = 600


class Receiver(BaseHTTPRequestHandler):
    timeout = 2

    def log_message(self, *args):
        # Even malformed request lines and unsupported verbs can contain a code.
        pass

    def send_error(self, code, *args, **kwargs):
        self.reply(400)

    def reply(self, code):
        reason = ("已收到返回。请关闭此页，回到 AI 模型设置查看授权结果。" if code == 200
                  else "此请求无效或已过期。请返回 AI 模型设置。")
        nonce = token_urlsafe(16)
        page = (f'<!doctype html><meta charset=utf-8><title>AI 模型设置</title>'
                f'<script nonce="{nonce}">history.replaceState(null,"",location.pathname)</script>'
                f'<p>{reason}</p>').encode()
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Security-Policy",
                         f"default-src 'none'; frame-ancestors 'none'; script-src 'nonce-{nonce}'")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)

    def do_GET(self):
        server = self.server
        path, _, query = self.path.partition("?")
        if (self.client_address[0] != "127.0.0.1" or self.headers.get_all("Host") != [server.host]
                or path != PATH or len(query) > 8192
                or self.headers.get_all("Origin", []) not in ([], ["https://auth.openai.com"])):
            return self.reply(400)
        try:
            items = parse_qsl(query, keep_blank_values=True, strict_parsing=True, max_num_fields=12,
                              errors="strict")
            fields = dict(items)
            if (len(fields) != len(items) or "iss" in fields and fields["iss"] != "https://auth.openai.com"
                    or not {"error", "code"}.intersection(fields)):
                raise ValueError
        except ValueError:
            return self.reply(400)
        with server.guard:
            if (server.closed.is_set() or monotonic() >= server.deadline or server.params is not None
                    or not compare_digest(fields.get("state", "").encode(), server.flow.state.encode())):
                return self.reply(400)
            server.params = {k: v for k, v in items if k in {"state", "code", "client_id", "error"}}
        self.reply(200)


class Pending(HTTPServer):
    allow_reuse_address = False
    timeout = 0.25

    def __init__(self, auth, profile, tag):
        self.guard, self.closed = Lock(), Event()
        self.key, self.tag, self.params = token_urlsafe(24), tag, None
        self.deadline = monotonic() + TTL
        super().__init__(("127.0.0.1", 0), Receiver)
        self.host = f"127.0.0.1:{self.server_port}"
        try:
            self.flow = auth.begin(profile, f"http://{self.host}{PATH}")
            Thread(target=self.listen_once, daemon=True, name="hub-callback").start()
        except Exception:
            self.server_close()
            raise

    def listen_once(self):
        try:
            while not self.closed.is_set() and monotonic() < self.deadline and self.params is None:
                self.handle_request()
        finally:
            self.server_close()
        # Release the secrets on timeout even if the initiating tab was closed.
        if not self.closed.wait(max(0, self.deadline - monotonic())):
            self.cancel()

    def handle_error(self, *args):
        # Suppress socketserver's default traceback and all request data.
        pass

    def check(self):
        if self.closed.is_set() or monotonic() >= self.deadline:
            raise Failure("授权已取消或过期，请重新连接")

    def take(self):
        with self.guard:
            self.check()
            if self.params is not None:
                return self.flow, self.params
            return None

    def cancel(self):
        with self.guard:
            self.closed.set()
            self.params = self.flow = None
