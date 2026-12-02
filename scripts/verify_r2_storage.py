#!/usr/bin/env python3
"""Offline SDK/authorization checks; does not claim live Cloudflare verification."""
import json
import os
import secrets
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from botocore.stub import Stubber
from object_storage import R2Storage, get_storage


def main():
    with patch.dict(os.environ, {"AI_CUT_STORAGE": "r2", "R2_ACCOUNT_ID": "",
                                "R2_ACCESS_KEY_ID": "", "R2_SECRET_ACCESS_KEY": ""}):
        get_storage.cache_clear()
        try:
            get_storage()
            raise AssertionError("Incomplete R2 configuration was accepted")
        except RuntimeError:
            pass
    get_storage.cache_clear()
    storage = R2Storage("a" * 32, "clippingai", "test-access-key", "test-secret-key")
    job_id = "b" * 32
    assert storage.key("creator_a", job_id, "source.mp4") != storage.key("creator_b", job_id, "source.mp4")
    for filename in ("../source.mp4", "folder/source.mp4", "source.mp4\r\nHeader:x"):
        try:
            storage.key("creator_a", job_id, filename)
            raise AssertionError("Unsafe filename was accepted")
        except ValueError:
            pass

    with tempfile.TemporaryDirectory(prefix="clippingai-r2-") as temp:
        root = Path(temp)
        source = root / "source.mp4"
        source.write_bytes(b"offline transport fixture")
        operations = []
        def record(params, model, **kwargs):
            operations.append((model.name, params.copy()))
        storage.client.meta.events.register("before-parameter-build.s3", record)
        with Stubber(storage.client) as stub:
            stub.add_response("put_object", {})
            storage.upload("creator_a", job_id, source)
            stub.assert_no_pending_responses()
        assert operations[-1][1]["Key"] == storage.key("creator_a", job_id, source.name)

        # Exercise the SDK's multipart transfer without connecting to R2.
        source.write_bytes(b"0" * (17 * 1024**2))
        operations.clear()
        with Stubber(storage.client) as stub:
            stub.add_response("create_multipart_upload", {"UploadId": "offline"})
            stub.add_response("upload_part", {"ETag": '"part-one"'})
            stub.add_response("upload_part", {"ETag": '"part-two"'})
            stub.add_response("complete_multipart_upload", {"ETag": '"done"'})
            storage.upload("creator_a", job_id, source)
            stub.assert_no_pending_responses()
        assert [name for name, _ in operations].count("UploadPart") == 2
        assert storage.transfer.multipart_chunksize == 16 * 1024**2

        os.environ.update(AI_CUT_DATA_DIR=str(root / "data"), AI_CUT_AUTH_MODE="token",
                          AI_CUT_TOKEN_SECRET=secrets.token_hex(32), AI_CUT_STORAGE="local")
        get_storage.cache_clear()
        import app
        from access_control import issue_token
        from fastapi.testclient import TestClient
        directory = app.folder(job_id)
        directory.mkdir()
        (directory / "source.mp4").write_bytes(b"fixture")
        (directory / "source_transcript.json").write_text(json.dumps({"segments": [
            {"start": 0, "end": 1, "text": "fixture"}]}))
        job = {"id": job_id, "owner_id": "creator_a", "workflow": "short_clips",
               "filename": "source.mp4", "status": "queued", "candidates": [
                   {"id": "clip-01", "start": 0, "end": 1}],
               "selected_clip_ids": ["clip-01"],
               "object_storage": {"backend": "r2", "bucket": storage.bucket}}
        with patch.object(app, "get_storage", return_value=storage), patch.object(storage, "save_job"):
            app.save(job)
        owner = TestClient(app.app, headers={"Authorization": "Bearer " + issue_token("creator_a")},
                           follow_redirects=False)
        other = TestClient(app.app, headers={"Authorization": "Bearer " + issue_token("creator_b")},
                           follow_redirects=False)
        anonymous = TestClient(app.app, follow_redirects=False)
        with patch.object(app, "get_storage", return_value=storage), patch.object(storage, "save_job"):
            with patch.object(storage, "download_url", wraps=storage.download_url) as signing:
                assert other.get(f"/clips/{job_id}/source").status_code == 404
                assert anonymous.get(f"/clips/{job_id}/source").status_code == 401
                signing.assert_not_called()
                response = owner.get(f"/clips/{job_id}/source")
                assert response.status_code == 307
                assert response.headers["cache-control"] == "no-store"
                location = urlparse(response.headers["location"])
                assert location.hostname == "a" * 32 + ".r2.cloudflarestorage.com"
                assert parse_qs(location.query)["X-Amz-Expires"] == ["300"]

            def render_fixture(source, output, subtitles, start, end, framing):
                output.write_bytes(b"offline render fixture")
            measured = {"has_audio": True, "width": 720, "height": 1280, "duration": 1}
            with patch.object(app, "render_clip", side_effect=render_fixture), \
                 patch.object(app, "probe", return_value=measured):
                with patch.object(storage, "upload", side_effect=OSError("offline upload failure")):
                    app._active.add(job_id)
                    app.execute(job_id, app.render_short_clips)
                    assert app.read(job_id)["status"] == "failed"
                    assert owner.get(f"/clips/{job_id}/download/clip-01").status_code == 404
                with patch.object(storage, "upload") as upload:
                    app._active.add(job_id)
                    app.execute(job_id, app.render_short_clips)
                    assert app.read(job_id)["status"] == "done"
                    assert [call.args[2].suffix for call in upload.call_args_list] == [".mp4", ".srt", ".zip"]
                response = owner.get(f"/clips/{job_id}/download/clip-01")
                assert response.status_code == 307
                query = parse_qs(urlparse(response.headers["location"]).query)
                assert query["response-content-disposition"][0].startswith("attachment;")
                assert other.get(f"/clips/{job_id}/download/clip-01").status_code == 404
                assert owner.get(f"/clips/{job_id}/bundle").status_code == 307
                assert other.get(f"/clips/{job_id}/bundle").status_code == 404

        # Configuration changes fail closed; existing local jobs still use local files.
        with patch.object(app, "get_storage", return_value=None):
            assert owner.get(f"/clips/{job_id}/source").status_code == 503
            del job["object_storage"]
            job["status"] = "review"
            app.save(job)
            response = owner.get(f"/clips/{job_id}/source")
            assert response.status_code == 200 and response.content == b"fixture"
    print("PASS: R2 configuration, private keys, SDK multipart upload, signed downloads, "
          "ownership, failed upload gate, missing storage, and local fallback (offline only)")


if __name__ == "__main__":
    main()
