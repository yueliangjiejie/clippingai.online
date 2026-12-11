"""可信网关签发的短期访问令牌；不代替微信登录或账号系统。"""
import base64
import hashlib
import hmac
import json
import os
import re
import time
from pathlib import Path

from fastapi import HTTPException, Request, Security
from fastapi.security import HTTPBearer

COOKIE = "ai_cut_session"
PUBLIC = {"/", "/site.css", "/tool-embed.js", "/workbench-theme.css", "/tools/ai-video-clipper/", "/tools/auto-captions/", "/tools/video-trim/", "/tools/remove-silence/", "/tools/video-converter/", "/tools/video-compressor/", "/tools/filler-word-cut/", "/tools/video-templates/", "/tools/image-upscaler/", "/tools/image-enhancer/", "/tools/image-repair/", "/tools/video-enhancer/", "/tools/video-temporal-denoise/", "/tools/video-subtitle-repair/", "/tools/video-mark-repair/", "/app", "/app/captions", "/app/quick-cut", "/app/templates", "/health", "/auth/status", "/auth/login", "/docs", "/docs/oauth2-redirect", "/openapi.json", "/redoc"}
BEARER = HTTPBearer(auto_error=False, description="token 模式由可信身份网关签发；local 模式仅供本机单用户")


def settings():
    mode = os.environ.get("AI_CUT_AUTH_MODE", "local")
    secret = os.environ.get("AI_CUT_TOKEN_SECRET", "")
    if mode not in {"local", "token"}:
        raise RuntimeError("AI_CUT_AUTH_MODE 必须为 local 或 token")
    if mode == "token" and len(secret.encode()) < 32:
        raise RuntimeError("token 模式需要至少 32 字节的 AI_CUT_TOKEN_SECRET")
    return mode, secret


def encode(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def issue_token(user_id: str, ttl: int = 3600):
    mode, secret = settings()
    if mode != "token" or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", user_id) or user_id == "local":
        raise ValueError("只能由可信服务为非 local 的内部用户签发 token")
    if not 1 <= ttl <= 86400:
        raise ValueError("令牌有效期必须为 1–86400 秒")
    issued = int(time.time())
    payload = encode(json.dumps({"v": 1, "sub": user_id, "iat": issued, "exp": issued + ttl}, separators=(",", ":")).encode())
    signature = encode(hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest())
    return payload + "." + signature


def verify_token(token):
    _, secret = settings()
    try:
        if len(token) > 2048:
            raise ValueError()
        payload, signature = token.split(".")
        expected = encode(hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(signature, expected):
            raise ValueError()
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        if (claims["v"] != 1 or not isinstance(claims["sub"], str) or claims["sub"] == "local"
                or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", claims["sub"])
                or type(claims["iat"]) is not int or type(claims["exp"]) is not int
                or not claims["iat"] <= time.time() < claims["exp"]
                or not 0 < claims["exp"] - claims["iat"] <= 86400):
            raise ValueError()
        return claims
    except (ValueError, KeyError, TypeError, UnicodeError):
        raise HTTPException(401, "访问凭证无效或已过期", headers={"WWW-Authenticate": "Bearer"})


def authenticate(request: Request):
    if getattr(request.state, "principal", None):
        return request.state.principal
    if settings()[0] == "local":
        principal = "local"
    else:
        authorization = request.headers.get("authorization", "")
        if authorization and not authorization.startswith("Bearer "):
            raise HTTPException(401, "需要 Bearer 访问凭证")
        token = authorization[7:] if authorization.startswith("Bearer ") else request.cookies.get(COOKIE, "")
        claims = verify_token(token)
        principal = claims["sub"]
        request.state.token_expires = claims["exp"]
        # Cookie 媒体访问只用于同源 Web；跨站写入必须拒绝。
        origin = request.headers.get("origin")
        expected_origin = os.environ.get("AI_CUT_PUBLIC_ORIGIN", "").rstrip("/") or str(request.base_url).rstrip("/")
        if not authorization and origin and origin != expected_origin:
            raise HTTPException(403, "Cookie 会话只允许同源访问")
    request.state.principal = principal
    return principal


def belongs_to(record, principal):
    return record.get("owner_id", "local") == principal


def require_access(data: Path, recover_clip=None):
    def guard(request: Request, _credential=Security(BEARER)):
        if request.url.path in PUBLIC:
            return
        principal = authenticate(request)
        match = re.match(r"^/(jobs|clips|media-tools|batches|process)/([0-9a-f]{32})(?:/|$)", request.url.path)
        if not match:
            return
        kind, resource_id = match.groups()
        path = {"jobs": data / resource_id / "job.json",
                "clips": data / resource_id / "job.json",
                "media-tools": data / resource_id / "job.json",
                "batches": data / "batches" / resource_id / "batch.json",
                "process": data / "processing" / resource_id / "task.json"}[kind]
        try:
            record = json.loads(path.read_text())
        except FileNotFoundError:
            if kind != "clips" or recover_clip is None:
                raise HTTPException(404, "任务不存在")
            record = recover_clip(principal, resource_id)
            if record is None:
                raise HTTPException(404, "任务不存在")
        if not belongs_to(record, principal):
            raise HTTPException(404, "任务不存在")
    return guard
