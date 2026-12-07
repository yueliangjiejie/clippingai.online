#!/usr/bin/env python3
"""Create private deployment secrets locally; never print passwords or keys."""
import json
import os
import secrets
import sys
from pathlib import Path

from dotenv import dotenv_values, set_key

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from web_login import password_hash


def main():
    path = ROOT / ".env"
    values = dotenv_values(path)
    required = ("R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
    if any(not values.get(name) for name in required):
        raise SystemExit("请先配置本地 R2 凭证")
    if not values.get("AI_CUT_ADMIN_PASSWORD"):
        set_key(path, "AI_CUT_ADMIN_PASSWORD", secrets.token_urlsafe(24))
    if not values.get("AI_CUT_TOKEN_SECRET"):
        set_key(path, "AI_CUT_TOKEN_SECRET", secrets.token_hex(32))
    values = dotenv_values(path)
    # Reuse the hash while the private operator password remains the same.
    encoded = values.get("AI_CUT_LOGIN_PASSWORD_HASH", "")
    valid = False
    if encoded:
        salt, expected = encoded.split(":", 1)
        valid = password_hash(values["AI_CUT_ADMIN_PASSWORD"], salt) == expected
    if not valid:
        salt = secrets.token_hex(16)
        encoded = salt + ":" + password_hash(values["AI_CUT_ADMIN_PASSWORD"], salt)
        set_key(path, "AI_CUT_LOGIN_PASSWORD_HASH", encoded)
    path.chmod(0o600)
    output = ROOT / ".runtime/cloudflare-secrets.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    data = {name: values[name] for name in required}
    data.update(AI_CUT_TOKEN_SECRET=values["AI_CUT_TOKEN_SECRET"],
                AI_CUT_LOGIN_PASSWORD_HASH=encoded)
    if values.get("DEEPSEEK_API_KEY"):
        data["DEEPSEEK_API_KEY"] = values["DEEPSEEK_API_KEY"]
    for name in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "AI_CUT_SUBSCRIBERS"):
        if values.get(name):
            data[name] = values[name]
    descriptor = os.open(output, os.O_CREAT | os.O_TRUNC | os.O_WRONLY, 0o600)
    with os.fdopen(descriptor, "w") as stream:
        json.dump(data, stream)
    output.chmod(0o600)
    print("已准备 .runtime/cloudflare-secrets.json；访问密码位于本地 .env 的 AI_CUT_ADMIN_PASSWORD。")
    print("文件均被 Git 忽略；未输出秘密，未执行部署。")


if __name__ == "__main__":
    main()
