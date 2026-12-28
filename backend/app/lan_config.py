"""Local operator policy. No discovery service, wildcard binds or trust-store changes."""
from contextlib import contextmanager
from ipaddress import IPv4Address, IPv4Network
import json
import os
from pathlib import Path, PureWindowsPath
import re
import socket
import ssl

import psutil

from .lan_site import Endpoint

PRIVATE = tuple(IPv4Network(item) for item in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


class SetupError(Exception):
    """Only fixed, non-sensitive instructions may be shown on the console."""


def network(bind, subnet, name, port):
    try:
        if type(bind) is not str or type(subnet) is not str or "/" not in subnet:
            raise ValueError
        ip, block = IPv4Address(bind), IPv4Network(subnet)
        if (not any(block.subnet_of(net) for net in PRIVATE)
                or not block.network_address < ip < block.broadcast_address):
            raise ValueError
        if type(port) is not int or not 1024 <= port <= 65535:
            raise ValueError
        if name != bind:
            if (not isinstance(name, str) or len(name) > 253 or "." not in name or
                    not re.fullmatch(r"[a-z][a-z0-9-]*", name.rsplit(".", 1)[-1]) or
                    name.endswith(".localhost") or any(not re.fullmatch(
                        r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part) for part in name.split("."))):
                raise ValueError
        return Endpoint(ip, block, name, port)
    except ValueError:
        raise SetupError("请核对专用 IPv4、本机所在的允许子网、端口及小写 DNS 名称。") from None


def check_adapter(site):
    stats = psutil.net_if_stats()
    matches = []
    for name, addrs in psutil.net_if_addrs().items():
        if not stats.get(name) or not stats[name].isup:
            continue
        for addr in addrs:
            if addr.family == socket.AF_INET and addr.address == str(site.bind) and addr.netmask:
                matches.append(IPv4Network((addr.address, addr.netmask), strict=False))
    if len(matches) != 1 or not site.subnet.subnet_of(matches[0]):
        raise SetupError("所选地址未唯一匹配已启用的网卡，或允许范围超出直连子网。")


def unique(pairs):
    if len(dict(pairs)) != len(pairs):
        raise ValueError
    return dict(pairs)


def ordinary_file(path):
    return (not path.is_symlink() and not path.is_junction() and path.is_file()
            and path.stat().st_nlink == 1 and path.resolve(strict=True) == path)


def fixed_drive(value, drive_type):
    # Validate the path form before any filesystem lookup, including mixed
    # slashes, device paths and UNC shares. A letter can map to a network drive.
    path = PureWindowsPath(value)
    return (path.is_absolute() and re.fullmatch("[a-zA-Z]:", path.drive)
            and not path.is_reserved() and ".." not in path.parts and ":" not in str(path)[2:]
            and drive_type(path.anchor) == 3)  # DRIVE_FIXED


def certificate_path(root, value):
    if not isinstance(value, str) or value.replace("\\", "/").startswith("//"):
        raise ValueError
    if os.name == "nt":
        import ctypes
        import stat
        if not fixed_drive(value, ctypes.windll.kernel32.GetDriveTypeW):
            raise ValueError
        path = Path(value)
        for item in (*reversed(path.parents), path):
            if item.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                raise ValueError
    path = Path(value)
    if not path.is_absolute() or path.is_relative_to(root) or not ordinary_file(path):
        raise ValueError
    return path


def configuration(root):
    try:
        source = root / "lan/local.json"
        if not ordinary_file(source) or source.stat().st_size > 8192:
            raise ValueError
        data = json.loads(source.read_text(encoding="utf-8-sig"), object_pairs_hook=unique)
        if not isinstance(data, dict) or data.keys() - {"bind", "subnet", "port", "name", "cert", "key"}:
            raise ValueError
        site = network(data["bind"], data["subnet"], data.get("name", data["bind"]), data.get("port", 8443))
        check_adapter(site)
        cert, key = (certificate_path(root, data[field]) for field in ("cert", "key"))
        if cert.samefile(key):
            raise ValueError
        return site, cert, key
    except (OSError, KeyError, ValueError, TypeError, RuntimeError, psutil.Error):
        raise SetupError("请按 docs/lan.md 检查 lan/local.json 和仓库之外的证书、私钥文件。") from None


def verify_chain(server, hostname, client):
    # Complete the trust, time, chain, EKU and SAN checks in memory before
    # binding a socket. No request to the selected network is needed.
    incoming, outgoing = ssl.MemoryBIO(), ssl.MemoryBIO()
    peer = server.wrap_bio(incoming, outgoing, server_side=True)
    probe = client.wrap_bio(outgoing, incoming, server_hostname=hostname)
    for _ in range(8):
        try:
            probe.do_handshake()
            return
        except ssl.SSLWantReadError:
            try:
                peer.do_handshake()
            except ssl.SSLWantReadError:
                pass
    raise ssl.SSLError("handshake not completed")


def tls_context(site, cert, key):
    try:
        server = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        server.minimum_version = ssl.TLSVersion.TLSv1_2
        server.load_cert_chain(cert, key, password=lambda: "")
        client = ssl.create_default_context(ssl.Purpose.SERVER_AUTH)
        client.hostname_checks_common_name = False
        verify_chain(server, site.name, client)
        return server
    except (ValueError, OSError):
        raise SetupError("TLS 校验未通过。请让 IT 核对信任链、有效期、SAN 及匹配的 PEM 私钥。") from None


@contextmanager
def storage(root: Path):
    folder = root / "data-lan"
    try:
        folder.mkdir(mode=0o700, exist_ok=True)
        if folder.resolve(strict=True) != folder or folder.is_junction() or not folder.is_dir():
            raise ValueError
        for path in folder.rglob("*"):
            if path.is_symlink() or path.is_junction() or not (path.is_dir() or ordinary_file(path)):
                raise ValueError
        # A second instance would advance the same poker clocks twice.
        lock = (folder / ".lock").open("a+b")
    except (OSError, ValueError):
        raise SetupError("独立存档目录不可用，拒绝使用链接或其他位置。") from None
    with lock:
        try:
            if os.name == "nt":
                import msvcrt
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise SetupError("内网版已运行或无法独占存档。") from None
        yield folder / "hub.sqlite3"
