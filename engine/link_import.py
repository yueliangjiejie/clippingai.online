"""Download a direct public HTTPS media file without reaching private networks."""
import ipaddress
import socket
import subprocess
from pathlib import Path
from urllib.parse import urlsplit


def direct_media_url(raw: str):
    if not raw or len(raw) > 2048 or any(c.isspace() or ord(c) < 32 or c == "\\" for c in raw):
        raise ValueError("请输入不含空格的 HTTPS 视频文件链接")
    try:
        parsed = urlsplit(raw)
    except ValueError as exc:
        raise ValueError("链接格式无效") from exc
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("链接端口无效") from exc
    if parsed.scheme != "https" or not parsed.hostname or port not in (None, 443) or parsed.username or parsed.password or parsed.fragment:
        raise ValueError("仅支持直接指向公开视频文件的 HTTPS 链接（443 端口）")
    try:
        hostname = parsed.hostname.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise ValueError("链接域名无效") from exc
    if not hostname or hostname.endswith(".") or "." not in hostname:
        raise ValueError("链接域名无效")
    try:
        ipaddress.ip_address(hostname)
    except ValueError:
        pass
    else:
        raise ValueError("不接受 IP 地址链接")
    suffix = Path(parsed.path).suffix.lower()
    if suffix not in {".mp4", ".mov", ".m4v", ".mkv", ".webm"}:
        raise ValueError("链接须直接指向 MP4、MOV、M4V、MKV 或 WebM 文件")
    return hostname, suffix


def download_direct_media(raw: str, destination: Path, max_bytes: int):
    hostname, suffix = direct_media_url(raw)
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(hostname, 443, type=socket.SOCK_STREAM)}
    except OSError as exc:
        raise ValueError("无法解析视频链接域名") from exc
    if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
        raise ValueError("链接域名不能指向本机或内网地址")
    ipv4 = sorted(address for address in addresses if ipaddress.ip_address(address).version == 4)
    if not ipv4:
        raise ValueError("该来源目前需要公开 IPv4 地址")
    # URL stays on stdin instead of the process command line. --resolve pins the checked IP.
    escaped = raw.replace("\\", "\\\\").replace('"', '\\"')
    command = ["curl", "--silent", "--show-error", "--fail", "--proto", "=https",
               "--noproxy", "*", "--connect-timeout", "10", "--max-time", "600",
               "--max-filesize", str(max_bytes), "--resolve", f"{hostname}:443:{ipv4[0]}",
               "--output", str(destination), "--write-out", "%{http_code}", "--config", "-"]
    try:
        result = subprocess.run(command, input=f'url = "{escaped}"\n', text=True,
                                capture_output=True, timeout=610)
    except (OSError, subprocess.TimeoutExpired) as exc:
        destination.unlink(missing_ok=True)
        raise ValueError("下载超时或下载程序不可用，请改用文件上传") from exc
    if result.returncode or result.stdout.strip() in {"301", "302", "303", "307", "308"} or not destination.exists() or not destination.stat().st_size:
        destination.unlink(missing_ok=True)
        if result.returncode == 63:
            raise ValueError("链接文件超过当前导入限制")
        if result.stdout.strip() in {"301", "302", "303", "307", "308"}:
            raise ValueError("链接发生跳转；请提供最终视频文件地址")
        raise ValueError("链接无法下载为视频文件；请检查公开访问权限或改用上传")
    if destination.stat().st_size > max_bytes:
        destination.unlink(missing_ok=True)
        raise ValueError("链接文件超过当前导入限制")
    return suffix
