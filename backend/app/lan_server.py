"""One approved socket. No development server, API port, updater or proxy."""
import logging
import os
import socket
import subprocess
import sys
from threading import Thread

import uvicorn
from uvicorn.protocols.http.h11_impl import H11Protocol

from .lan_api import create_api
from .lan_config import SetupError, check_adapter, configuration, storage, tls_context
from .lan_site import Site, assets


class Protocol(H11Protocol):
    """Also bound the time for an incomplete request on a new TLS connection."""
    def connection_made(self, transport):
        super().connection_made(transport)
        self.request_guard = self.loop.call_later(25, transport.close)

    def on_response_complete(self):
        self.request_guard.cancel()
        super().on_response_complete()
        self.request_guard = self.loop.call_later(25, self.transport.close)

    def connection_lost(self, exc):
        self.request_guard.cancel()
        super().connection_lost(exc)


class Server(uvicorn.Server):
    def __init__(self, site, tls, application):
        self.site = site
        super().__init__(uvicorn.Config(
            application, host=str(site.bind), port=site.port, http=Protocol, ws="none",
            proxy_headers=False, server_header=False, log_config=None, access_log=False,
            ssl_context_factory=lambda *_: tls, lifespan="on", limit_concurrency=96,
            h11_max_incomplete_event_size=16384, backlog=64, timeout_keep_alive=3,
            timeout_graceful_shutdown=10,
        ))

    async def startup(self, sockets=None):
        await super().startup(sockets)
        if self.started and not self.should_exit:
            # Do not emit the operator's address into redirected output.
            print("内网好友版已启动。按 Ctrl+C 停止。", flush=True)
            if sys.stdout.isatty():
                print("仅向获准的同事分享此地址", self.site.origin + "/", flush=True)


def serve(site, tls, files, database):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        if os.name == "nt":
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            check_adapter(site)
            listener.bind((str(site.bind), site.port))
        except OSError:
            raise SetupError("无法独占指定地址和端口，请检查网卡或已有进程。") from None
        application = Site(site, files, create_api(database))
        server = Server(site, tls, application)

        def watch_parent():
            # The launcher owns the write end. An interrupted launcher must
            # not leave a background listener, including on Windows.
            try:
                os.read(0, 1)
            finally:
                server.should_exit = True

        Thread(target=watch_parent, daemon=True).start()
        server.run(sockets=[listener])
        if not server.started:
            raise SetupError("内网版未启动。")


def main(root, node, args):
    logging.disable(logging.CRITICAL)
    if args != ["--it-approved"]:
        print("未监听。请先取得 IT 许可并配置 lan/local.json，详见 docs/lan.md。", flush=True)
        return 2
    try:
        site, cert, key = configuration(root)
        tls = tls_context(site, cert, key)
        with storage(root) as db:
            print("正在构建内网版，启动前请勿关闭窗口。", flush=True)
            result = subprocess.run(
                [node, "lan/build.mjs"], cwd=root, stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180,
            )
            if result.returncode:
                raise SetupError("生产构建未通过。请确认本地依赖完整，并单独运行 node lan/build.mjs 检查。")
            files = assets(root / "lan/dist")
            serve(site, tls, files, db)
        return 0
    except SetupError as exc:
        print(str(exc), flush=True)
    except KeyboardInterrupt:
        return 0
    except Exception:
        print("内网版已停止。请检查独立目录、依赖和证书配置，勿替换现有数据。", flush=True)
    return 1
