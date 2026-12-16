"""Password login for the initial private deployment; tokens remain server-signed."""
import hashlib
import hmac
import os
import threading
import time

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from access_control import COOKIE, authenticate, issue_token, settings


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=256)


def password_hash(password: str, salt: str) -> str:
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()


def make_login_router():
    router = APIRouter()
    attempts = []
    lock = threading.Lock()

    @router.get("/auth/status")
    def status(request: Request):
        required = settings()[0] == "token"
        try:
            authenticate(request)
            logged_in = True
        except HTTPException:
            logged_in = False
        return {"requires_login": required, "authenticated": logged_in,
                "deployment": bool(os.environ.get("AI_CUT_PUBLIC_ORIGIN"))}

    @router.post("/auth/login")
    def login(request: Request, body: LoginRequest):
        if settings()[0] != "token":
            raise HTTPException(409, "Local mode does not require a login")
        public_origin = os.environ.get("AI_CUT_PUBLIC_ORIGIN", "").rstrip("/")
        origin = request.headers.get("origin")
        if origin and origin != (public_origin or str(request.base_url).rstrip("/")):
            raise HTTPException(403, "Login request origin is not allowed")
        encoded = os.environ.get("AI_CUT_LOGIN_PASSWORD_HASH", "")
        if not encoded:
            raise HTTPException(503, "Login is not configured yet")
        with lock:
            now = time.monotonic()
            attempts[:] = [stamp for stamp in attempts if stamp > now - 60]
            if len(attempts) >= 5:
                raise HTTPException(429, "Too many attempts. Please try again in a minute.",
                                    headers={"Retry-After": "60"})
            try:
                salt, expected = encoded.split(":", 1)
                actual = password_hash(body.password, salt)
            except ValueError:
                raise HTTPException(503, "Login configuration is invalid")
            if not hmac.compare_digest(actual, expected):
                attempts.append(now)
                raise HTTPException(401, "Incorrect password")
            attempts.clear()
        token = issue_token(os.environ.get("AI_CUT_LOGIN_USER_ID", "owner"), ttl=86400)
        response = JSONResponse({"ok": True})
        response.set_cookie(COOKIE, token, httponly=True, secure=True,
                            samesite="strict", max_age=86400)
        response.headers["Cache-Control"] = "no-store"
        return response

    return router
