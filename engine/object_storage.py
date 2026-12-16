"""Optional private R2 media storage for the short-clip workflow."""
from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import re
from functools import lru_cache
from pathlib import Path


class R2Storage:
    def __init__(self, account_id: str, bucket: str, access_key: str, secret_key: str):
        from boto3 import client
        from boto3.s3.transfer import TransferConfig
        from botocore.config import Config

        self.bucket = bucket
        self.client = client(
            "s3", endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
            aws_access_key_id=access_key, aws_secret_access_key=secret_key,
            region_name="auto",
            config=Config(signature_version="s3v4", connect_timeout=10, read_timeout=60,
                          retries={"mode": "standard", "max_attempts": 3},
                          request_checksum_calculation="when_required",
                          response_checksum_validation="when_required"),
        )
        # Keep each request under the Container outbound body limit.
        self.transfer = TransferConfig(multipart_threshold=16 * 1024**2,
                                       multipart_chunksize=16 * 1024**2, max_concurrency=2)

    @staticmethod
    def key(owner_id: str, job_id: str, filename: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", owner_id):
            raise ValueError("Invalid media owner")
        if not re.fullmatch(r"[0-9a-f]{32}", job_id):
            raise ValueError("Invalid media job")
        if not re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9]+", filename):
            raise ValueError("Invalid media filename")
        owner = hashlib.sha256(owner_id.encode()).hexdigest()
        return f"users/{owner}/clips/{job_id}/{filename}"

    def upload(self, owner_id: str, job_id: str, path: Path):
        key = self.key(owner_id, job_id, path.name)
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        self.client.upload_file(str(path), self.bucket, key,
                                ExtraArgs={"ContentType": content_type}, Config=self.transfer)

    def download_url(self, owner_id: str, job_id: str, filename: str, *, attachment=False):
        params = {"Bucket": self.bucket, "Key": self.key(owner_id, job_id, filename)}
        if attachment:
            params["ResponseContentDisposition"] = f'attachment; filename="clippingai-{filename}"'
        return self.client.generate_presigned_url("get_object", Params=params, ExpiresIn=300)

    def save_job(self, job):
        self.client.put_object(Bucket=self.bucket,
            Key=self.key(job["owner_id"], job["id"], "job.json"),
            Body=json.dumps(job, ensure_ascii=False).encode(), ContentType="application/json")

    def load_job(self, owner_id, job_id):
        from botocore.exceptions import ClientError
        try:
            response = self.client.get_object(Bucket=self.bucket, Key=self.key(owner_id, job_id, "job.json"))
        except ClientError as exc:
            if exc.response["Error"]["Code"] in {"NoSuchKey", "404"}:
                return None
            raise
        with response["Body"] as body:
            record = json.loads(body.read(2 * 1024**2))
        if record.get("id") != job_id or record.get("owner_id") != owner_id or record.get("workflow") != "short_clips":
            raise ValueError("Cloud job record verification failed")
        return record

    def restore_file(self, owner_id, job_id, filename, destination: Path):
        pending = destination.with_suffix(destination.suffix + ".download")
        try:
            self.client.download_file(self.bucket, self.key(owner_id, job_id, filename), str(pending), Config=self.transfer)
            pending.replace(destination)
        finally:
            pending.unlink(missing_ok=True)


@lru_cache(maxsize=1)
def get_storage() -> R2Storage | None:
    backend = os.environ.get("AI_CUT_STORAGE", "local")
    if backend == "local":
        return None
    if backend != "r2":
        raise RuntimeError("AI_CUT_STORAGE must be local or r2")
    names = ("R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
    values = [os.environ.get(name, "").strip() for name in names]
    missing = [name for name, value in zip(names, values) if not value]
    if missing:
        raise RuntimeError("R2 mode is missing configuration: " + ", ".join(missing))
    if not re.fullmatch(r"[a-f0-9]{32}", values[0]):
        raise RuntimeError("R2_ACCOUNT_ID must be a Cloudflare account ID")
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]", values[1]):
        raise RuntimeError("R2_BUCKET format is invalid")
    return R2Storage(*values)
