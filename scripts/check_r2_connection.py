#!/usr/bin/env python3
"""Check live R2 with a generated probe; never print credentials or signed URLs."""
import os
import re
import sys
import tempfile
import uuid
from pathlib import Path

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from object_storage import get_storage


def main():
    load_dotenv(ROOT / ".env")
    required = ("R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
    missing = [name for name in required if not os.environ.get(name, "").strip()]
    if missing:
        print("尚未连接 R2；请在本地 .env 填写：" + ", ".join(missing))
        return 2
    # This check does not change the application's configured storage mode.
    os.environ["AI_CUT_STORAGE"] = "r2"
    get_storage.cache_clear()
    storage = None
    key = None
    result = 1
    try:
        storage = get_storage()
        owner, job_id = "connection_check", uuid.uuid4().hex
        payload = b"clippingai-r2-connectivity-check-v1\n"
        with tempfile.TemporaryDirectory(prefix="clippingai-r2-probe-") as temporary:
            path = Path(temporary) / "probe.txt"
            path.write_bytes(payload)
            key = storage.key(owner, job_id, path.name)
            storage.upload(owner, job_id, path)
            url = storage.download_url(owner, job_id, path.name)
            with httpx.Client(timeout=30, follow_redirects=False) as client:
                response = client.get(url)
                if response.status_code != 200 or response.content != payload:
                    print(f"R2 签名下载检查未通过（HTTP {response.status_code}）；未启用云存储。")
                    return 1
            result = 0
    except Exception as exc:
        # SDK/HTTP exception text can contain URLs; report only a safe error code.
        error = getattr(exc, "response", None)
        code = error.get("Error", {}).get("Code", "") if isinstance(error, dict) else ""
        code = code if re.fullmatch(r"[A-Za-z0-9_-]{1,80}", str(code)) else type(exc).__name__
        print(f"R2 连接检查未通过（{code}）；未输出密钥或签名链接。")
    finally:
        if storage and key:
            try:
                # Only remove this run's generated probe, never an existing user file.
                storage.client.delete_object(Bucket=storage.bucket, Key=key)
            except Exception:
                print("本次临时探针清理未完成；需后续核查，不涉及用户视频。")
                result = 1
    if result == 0:
        print("PASS：私有 R2 上传、签名下载及内容比对通过，临时探针已删除。")
        print("本地 .env 的 AI_CUT_STORAGE 未改动，服务尚未自动切换到 R2。")
    return result


if __name__ == "__main__":
    raise SystemExit(main())
