"""One-shot, user-initiated inference on a verified same-user loopback Ollama service."""
from contextlib import closing
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import re
import shutil
import stat
from threading import Lock
from time import monotonic

import psutil

from .runtime import Failure, token_count, unique_fields

# Conservative available RAM and free disk estimates in GiB, including headroom.
MODELS = {
    "qwen3.5:0.8b": (3, 3), "qwen3.5:2b": (5, 5), "qwen3.5:4b": (7, 6),
    "qwen3.5:9b": (12, 11), "qwen3.5:27b": (28, 25), "qwen4:35b-a3b": (52, 48),
}
GIB = 1024**3
BUSY = Lock()
UNSAFE = "无法确认本机离线模式，请按下方步骤配置并重启 Ollama"
UNAVAILABLE = "本机 Ollama 服务不可用，请确认已启动并使用本机默认端口"
UNVERIFIED = "未能核对本地权重，已停止发送。请检查模型及离线设置"


def request(endpoint, body, check, *, connection=None, timeout=4):
    """No environment proxies, redirects, credentials, user-supplied hosts or download endpoints."""
    if endpoint not in ("tags", "show", "ps", "generate"):
        raise Failure("不支持的模型接口")
    try:
        deadline = monotonic() + timeout
        with closing((connection or HTTPConnection)("127.0.0.1", 11434, timeout=timeout)) as conn:
            check()
            if body is None:
                conn.request("GET", "/api/" + endpoint)
            else:
                conn.request("POST", "/api/" + endpoint, json.dumps(body).encode(),
                             {"Content-Type": "application/json"})
            response = conn.getresponse()
            if response.status != 200 or response.headers.get_content_type() != "application/json":
                raise Failure("本机 Ollama 请求失败，请检查服务和本地标签")
            limit = 64 * 1024 if endpoint == "generate" else 512 * 1024
            raw = bytearray()
            while chunk := response.read1(16384):
                if monotonic() >= deadline:
                    raise TimeoutError
                raw.extend(chunk)
                if len(raw) > limit:
                    raise Failure("本机 Ollama 响应超出限制")
            check()
            data = json.loads(raw, object_pairs_hook=unique_fields)
            if not isinstance(data, dict) or "error" in data:
                raise ValueError
            return data
    except TimeoutError:
        raise Failure("本机 Ollama 超时，请使用较小的已安装模型") from None
    except (OSError, HTTPException, ValueError, RecursionError):
        raise Failure("本机 Ollama 未连接或响应无效") from None


def gguf(info):
    details = info.get("details")
    return (isinstance(details, dict) and details.get("format") == "gguf"
            and all(not obj.get(key) for obj in (info, details)
                    for key in ("remote_host", "remote_model", "cloud", "remote", "is_cloud"))
            and "cloud" not in str(details).casefold())


def installed(match, name):
    return (match.get("model") == name and gguf(match)
            and (token_count(match.get("size")) or 0) >= 1024 * 1024
            and re.fullmatch("[0-9a-f]{64}", str(match.get("digest"))))


def completion(show):
    info, capabilities = show.get("model_info"), show.get("capabilities")
    return (gguf(show) and isinstance(info, dict) and isinstance(info.get("general.architecture"), str)
            and re.fullmatch("[a-z0-9._-]+", info["general.architecture"])
            and isinstance(capabilities, list) and "completion" in capabilities)


def offline_service():
    """Fail closed on ambiguous listeners, service accounts, stale or absent local-only config."""
    try:
        listeners = [c for c in psutil.net_connections(kind="tcp")
                     if c.status == psutil.CONN_LISTEN and c.laddr.port == 11434]
        if not listeners:
            return None
        if len(listeners) != 1 or listeners[0].laddr.ip != "127.0.0.1" or not listeners[0].pid:
            raise Failure(UNSAFE)
        proc = psutil.Process(listeners[0].pid)
        if (Path(proc.exe()).name.lower() not in {"ollama", "ollama.exe"}
                or proc.username() != psutil.Process().username()):
            raise Failure(UNSAFE)
        config = Path.home() / ".ollama" / "server.json"
        info = config.lstat()
        if (not stat.S_ISREG(info.st_mode) or info.st_size > 65536 or config.parent.is_symlink()
                or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
                or info.st_mtime >= proc.create_time()):
            raise Failure(UNSAFE)
        options = json.loads(config.read_text(encoding="utf-8-sig"), object_pairs_hook=unique_fields)
        if not isinstance(options, dict) or options.get("disable_ollama_cloud") is not True:
            raise Failure(UNSAFE)
        return proc.pid, proc.create_time()
    except (psutil.Error, OSError, ValueError, RecursionError):
        raise Failure(UNSAFE) from None


def resources():
    memory = psutil.virtual_memory().available // GIB
    # The Hub and the service may have different environments. This is an estimate only.
    directory = Path(os.environ.get("OLLAMA_MODELS") or Path.home() / ".ollama" / "models")
    disk = None
    if directory.is_absolute() and not str(directory).startswith(("//", "\\\\")):
        try:
            disk = shutil.disk_usage(next(p for p in (directory, *directory.parents) if p.is_dir())).free // GIB
        except (StopIteration, OSError):
            pass
    return memory, disk


def listing(path, check):
    rows = request(path, None, check).get("models")
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise Failure(UNAVAILABLE)
    return rows


def find(rows, name):
    matches = [m for m in rows if m.get("name") == name]
    return matches[0] if len(matches) == 1 and installed(matches[0], name) else None


def probe(check):
    memory, disk = resources()
    fitting = [m for m, (ram, space) in MODELS.items() if ram <= memory and disk is not None and space <= disk]
    result = dict(memory=memory, disk=disk, gpu=None, recommend=fitting[-1] if fitting else None, models=[],
                  status="服务不可用", detail=UNAVAILABLE)
    try:
        check()
        if offline_service() is None:
            if not shutil.which("ollama"):
                result.update(status="未装运行器", detail="没有检测到 Ollama。若已安装，请先启动并检查命令路径。")
            return result
        running = listing("ps", check)
        tags = listing("tags", check)
        result["gpu"] = sum((token_count(m.get("size_vram")) or 0) for m in running if gguf(m)) // 1024**2
        present = False
        for name, (required, _) in reversed(MODELS.items()):
            tag = find(tags, name)
            if not tag:
                continue
            if not completion(request("show", {"model": name}, check)):
                continue
            present = True
            loaded = find(running, name)
            if required <= memory or (loaded and loaded["digest"] == tag["digest"]):
                result["models"].append(name)
        if result["models"]:
            result.update(status="可用", detail="只发送本次输入，不保存对话。请勿输入隐私或密钥。")
        elif present or not fitting:
            result.update(status="资源不足", detail="可用内存或磁盘空间不足或未知。请释放资源后重试。")
        else:
            result.update(status="未下载模型", detail="未找到受支持且通过本地校验的模型，请按下方步骤准备。")
    except Failure as error:
        result.update(detail=str(error), models=[])
    return result


def ask(model, prompt, session):
    if model not in MODELS or not prompt.strip() or len(prompt) > 400:
        raise Failure("请选择本机模型并输入 1 至 400 字的问题")
    if not BUSY.acquire(blocking=False):
        raise Failure("本机模型正忙，请稍后再试")
    try:
        instance = offline_service()

        def check():
            session()
            if not instance or instance != offline_service():
                raise Failure(UNSAFE)

        check()
        if model not in probe(session)["models"]:
            raise Failure(UNVERIFIED)
        tag = find(listing("tags", check), model)
        if not tag or not completion(request("show", {"model": model}, check)):
            raise Failure(UNVERIFIED)
        # Load without user data. Verify the exact local digest in memory before sending text.
        body = {"model": model, "stream": False, "keep_alive": "2m",
                "options": {"num_ctx": 2048, "num_predict": 256}}
        loaded = request("generate", body, check, timeout=60)
        active = find(listing("ps", check), model)
        if (loaded.get("done") is not True or loaded.get("model") != model or not active
                or active["digest"] != tag["digest"] or token_count(active.get("size_vram")) is None
                or tag != find(listing("tags", check), model)):
            raise Failure(UNVERIFIED)
        reply = request("generate", dict(body, prompt=prompt, think=False), check, timeout=90)
        answer = reply.get("response")
        if (reply.get("done") is not True or reply.get("done_reason") != "stop"
                or reply.get("model") != model or not isinstance(answer, str) or not answer.strip()
                or len(answer) > 4000):
            raise Failure("本机回复不完整，请用更短的问题重试")
        check()
        return {"answer": answer}
    finally:
        BUSY.release()
