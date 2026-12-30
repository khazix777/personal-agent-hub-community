"""Linux-only end-to-end check. Never selects a physical interface or system trust store."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from http.client import HTTPConnection, HTTPSConnection
from ipaddress import IPv4Address
import json
import os
import secrets
from pathlib import Path
import shutil
import signal
import socket
import ssl
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

ROOT = Path(__file__).resolve().parents[1]
LOCAL = "127.0.0.1"


def certificates(tmp):
    # The throwaway CA's private key never leaves this function.
    now = datetime.now(timezone.utc)
    key = ec.generate_private_key(ec.SECP256R1())
    ca_key = ec.generate_private_key(ec.SECP256R1())
    issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Isolated test")])

    def issue(ca):
        builder = (x509.CertificateBuilder().issuer_name(issuer)
                   .subject_name(issuer if ca else x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, LOCAL)]))
                   .public_key((ca_key if ca else key).public_key()).serial_number(x509.random_serial_number())
                   .not_valid_before(now - timedelta(minutes=1)).not_valid_after(now + timedelta(hours=1))
                   .add_extension(x509.BasicConstraints(ca, None), critical=True)
                   .add_extension(x509.KeyUsage(True, False, False, False, False, ca, ca, None, None), critical=True)
                   .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), False)
                   .add_extension(x509.SubjectKeyIdentifier.from_public_key((ca_key if ca else key).public_key()), False))
        if not ca:
            builder = (builder.add_extension(x509.SubjectAlternativeName([x509.IPAddress(IPv4Address(LOCAL))]), False)
                       .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False))
        return builder.sign(ca_key, hashes.SHA256()).public_bytes(serialization.Encoding.PEM)

    (tmp / "ca.pem").write_bytes(issue(True))
    (tmp / "cert.pem").write_bytes(issue(False))
    (tmp / "test.key").write_bytes(key.private_bytes(serialization.Encoding.PEM,
                                    serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))


def sandbox(tmp, port):
    root = tmp / "site"
    (root / "lan").mkdir(parents=True)
    for file in ("package.json", "lan/start.cjs", "lan/start.py", "lan/build.mjs"):
        shutil.copyfile(ROOT / file, root / file)
    (root / "frontend").mkdir()
    for folder in ("frontend/src", "frontend/arcadeFiles.mjs", "frontend/windImages.json", "frontend/package.json", "frontend/index.html", "frontend/tsconfig.json",
                   "frontend/node_modules", "backend", ".venv"):
        (root / folder).symlink_to(ROOT / folder, target_is_directory=True)
    # In the isolated test checkout only, replace the interface provider
    # and trust anchor. The shipped program has no test or loopback flag.
    entry = root / "lan/start.py"
    fixture = f"""
from ipaddress import IPv4Address, IPv4Network
import ssl
from backend.app import lan_server, lan_config
from backend.app.lan_site import Endpoint
select = lan_config.network
def loopback(*args):
    site = select(*args)
    return Endpoint(IPv4Address("127.0.0.1"), IPv4Network("127.0.0.0/8"), "127.0.0.1", site.port)
lan_config.network = loopback
def assert_loopback(site):
    if not site.bind.is_loopback:
        raise RuntimeError()
lan_server.check_adapter = lan_config.check_adapter = assert_loopback
trusted = ssl.create_default_context
ssl.create_default_context = lambda purpose: trusted(purpose, cafile={str(tmp / 'ca.pem')!r})
"""
    entry.write_text(entry.read_text().replace('if __name__', fixture + '\nif __name__'))
    (root / "lan/local.json").write_text(json.dumps({
        "bind": "192.168.1.20", "subnet": "192.168.1.0/24", "port": port,
        "cert": str(tmp / "cert.pem"), "key": str(tmp / "test.key"),
    }))
    (root / "data").mkdir()
    (root / "data/hub.sqlite3").write_bytes(b"independent")
    return root


def request(ctx, port, path, extra=None):
    conn = HTTPSConnection(LOCAL, port, context=ctx, timeout=10)
    try:
        conn.request("GET", path, headers={"Sec-Fetch-Site": "same-origin", **(extra or {})})
        response = conn.getresponse()
        response.read()
        return response.status
    finally:
        conn.close()


@contextmanager
def run(root, ctx, port):
    cmd = ["npm", "run", "start:lan"]
    refused = subprocess.run(cmd, cwd=root, stdin=subprocess.DEVNULL, capture_output=True, timeout=20)
    assert refused.returncode and not (root / "data-lan").exists()
    import pty
    import select
    terminal, console = pty.openpty()
    connection = subprocess.Popen(cmd, cwd=root, stdin=console, stdout=console, stderr=console, start_new_session=True)
    os.close(console)
    transcript = bytearray()
    try:
        for _ in range(10):
            assert select.select([terminal], [], [], 8)[0]
            transcript.extend(os.read(terminal, 4096))
            if b"APPROVED" in transcript:
                break
        assert b"APPROVED" in transcript
        os.write(terminal, b"APPROVED\n")
        for _ in range(720):
            if connection.poll() is not None:
                raise RuntimeError("startup failed")
            try:
                assert request(ctx, port, "/") == 200
                break
            except ConnectionRefusedError:
                time.sleep(.25)
        else:
            raise RuntimeError("startup timeout")
        while select.select([terminal], [], [], .2)[0]:
            transcript.extend(os.read(terminal, 4096))
        assert (f"https://{LOCAL}:{port}/").encode() in transcript
        print("PASS npm run start:lan denied by default, terminal prompt and verified HTTPS URL", flush=True)
        yield
    finally:
        if connection.poll() is None:
            os.killpg(connection.pid, signal.SIGINT)
        try:
            connection.wait(timeout=15)
        except subprocess.TimeoutExpired:
            os.killpg(connection.pid, signal.SIGKILL)
            raise
        finally:
            os.close(terminal)
    with socket.socket() as check:
        assert check.connect_ex((LOCAL, port)) != 0
    assert (root / "data/hub.sqlite3").read_bytes() == b"independent"
    assert (root / "data-lan/hub.sqlite3.auth.sqlite3").exists()
    print("PASS stopped listener and independent data directory", flush=True)


@contextmanager
def local_app(tmp):
    # Run the existing loopback FastAPI application concurrently with LAN.
    # An inherited, pre-bound descriptor keeps this test on a fresh port.
    with socket.socket() as sock:
        sock.bind((LOCAL, 0))
        port = sock.getsockname()[1]
        script = """
from pathlib import Path
import socket, sys, uvicorn
from backend.app.main import create_app
sock = socket.socket(fileno=int(sys.argv[1]))
app = create_app(Path(sys.argv[2]), ui_port=sock.getsockname()[1])
server = uvicorn.Server(uvicorn.Config(app, proxy_headers=False, access_log=False, log_level="critical"))
server.run(sockets=[sock])
"""
        proc = subprocess.Popen(
            [sys.executable, "-c", script, str(sock.fileno()), str(tmp / "ordinary/hub.sqlite3")],
            cwd=ROOT, pass_fds=(sock.fileno(),))
        try:
            for _ in range(100):
                try:
                    conn = HTTPConnection(LOCAL, port, timeout=5)
                    conn.request("GET", "/api/health")
                    assert conn.getresponse().status == 200
                    conn.close()
                    break
                except ConnectionRefusedError:
                    time.sleep(.1)
            else:
                raise RuntimeError("ordinary service did not start")
            yield port
        finally:
            proc.terminate()
            proc.wait(timeout=10)


def check_isolation(ctx, local, port):
    credentials = json.dumps(dict(username="并行验证", password=secrets.token_urlsafe(24)))
    def post(conn, scheme, action, expected):
        try:
            conn.request("POST", "/api/auth/" + action, body=credentials,
                         headers={"Origin": f"{scheme}://{LOCAL}:{conn.port}", "Content-Type": "application/json"})
            res = conn.getresponse()
            assert res.status == expected
            res.read()
        finally:
            conn.close()
    post(HTTPConnection(LOCAL, local, timeout=8), "http", "register", 200)
    post(HTTPSConnection(LOCAL, port, timeout=8, context=ctx), "https", "login", 401)
    post(HTTPConnection(LOCAL, local, timeout=8), "http", "login", 200)
    print("PASS concurrent loopback service and LAN cannot share account credentials", flush=True)


def authenticated_load(ctx, port):
    conn = HTTPSConnection(LOCAL, port, context=ctx, timeout=10)
    try:
        conn.request("POST", "/api/auth/register",
                     body=json.dumps(dict(username="负载验证", password=secrets.token_urlsafe(24) + "Aa1!")),
                     headers={"Origin": f"https://{LOCAL}:{port}", "Content-Type": "application/json"})
        auth = conn.getresponse()
        assert auth.status == 200
        headers = {"Cookie": auth.getheader("Set-Cookie").split(";")[0],
                   "X-Hub-Session": json.loads(auth.read())["sessionTag"]}
    finally:
        conn.close()
    with ThreadPoolExecutor(max_workers=8) as pool:
        paths = ["/api/health", "/api/apps", "/api/arcade/spark"] * 24
        assert list(pool.map(lambda p: request(ctx, port, p, headers), paths)) == [200] * len(paths)
    print("PASS 72 authenticated HTTPS API reads at concurrency 8", flush=True)


def browser(tmp, port):
    home = tmp / "home"
    env = dict(os.environ, HOME=str(home), XDG_CONFIG_HOME=str(home / ".config"),
               XDG_DATA_HOME=str(home / ".local/share"), XDG_CACHE_HOME=str(home / ".cache"),
               TMPDIR=str(tmp))
    # Chromium's NSS profile moved starting with some Linux builds.
    for db in (home / ".pki/nssdb", home / ".local/share/pki/nssdb"):
        db.mkdir(parents=True)
        for action in (["-N", "--empty-password"],
                       ["-A", "-n", "fixture", "-t", "C,,", "-i", str(tmp / "ca.pem")]):
            subprocess.run(["certutil", "-d", "sql:" + str(db), *action], check=True, env=env)
    subprocess.run(["node", "lan/browser.mjs", f"https://{LOCAL}:{port}"], env=env, cwd=ROOT, check=True, timeout=300)


def main():
    assert os.name == "posix"
    cache = ROOT / ".cache"
    cache.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=cache) as directory:
        tmp = Path(directory)
        with socket.socket() as sock:
            sock.bind((LOCAL, 0))
            port = sock.getsockname()[1]
        certificates(tmp)
        ctx = ssl.create_default_context(cafile=tmp / "ca.pem")
        root = sandbox(tmp, port)
        with local_app(tmp) as ordinary, run(root, ctx, port):
            check_isolation(ctx, ordinary, port)
            for path in ("/.git/config", "/data-lan/hub.sqlite3.auth.sqlite3", "/api/updates/check",
                         "/api/ai/state", "/assets/../package.json", "/frontend/src/App.vue"):
                assert request(ctx, port, path) == 404
            assert request(ctx, port, "/", {"Host": "other.example"}) == 403
            assert request(ctx, port, "/", {"X-Forwarded-For": "192.168.1.20"}) == 403
            with ThreadPoolExecutor(max_workers=12) as pool:
                assert list(pool.map(lambda _: request(ctx, port, "/apps"), range(120))) == [200] * 120
            print("PASS restricted paths, spoofed headers, 120 requests at concurrency 12", flush=True)
            authenticated_load(ctx, port)
            browser(tmp, port)


if __name__ == "__main__":
    main()
