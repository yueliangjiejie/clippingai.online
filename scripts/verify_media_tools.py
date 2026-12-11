#!/usr/bin/env python3
"""Local conversion/compression integration checks with synthetic audio and video."""
import json
import os
import secrets
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-media-tools-") as temporary:
        temp = Path(temporary)
        os.environ.update(AI_CUT_DATA_DIR=str(temp / "data"), AI_CUT_AUTH_MODE="token",
                          AI_CUT_TOKEN_SECRET=secrets.token_hex(32), AI_CUT_STORAGE="local")
        import app
        from access_control import issue_token
        from fastapi.testclient import TestClient

        source = temp / "source.mov"
        subprocess.run([app.FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc=size=640x360:rate=24:duration=2", "-f", "lavfi", "-i",
                        "sine=frequency=440:duration=2", "-c:v", "libx264", "-c:a", "aac",
                        str(source)], check=True)
        rights = {"material_rights": True, "portrait_rights": "not_applicable",
                  "music_rights": "not_applicable", "evidence_note": "合成测试素材"}
        owner = TestClient(app.app, headers={"Authorization": "Bearer " + issue_token("media_owner")})
        other = TestClient(app.app, headers={"Authorization": "Bearer " + issue_token("another_owner")})
        assert TestClient(app.app).post("/media-tools").status_code == 401

        for tool in ("trim_mp4", "convert_mp4", "compress_mp4"):
            with source.open("rb") as video:
                response = owner.post("/media-tools", files={"video": ("source.mov", video, "video/quicktime")},
                                      data={"tool": tool, "rights": json.dumps(rights),
                                            "start_seconds": ".3" if tool == "trim_mp4" else "0",
                                            "end_seconds": "1.6" if tool == "trim_mp4" else "0"})
            assert response.status_code == 202, response.text
            job_id = response.json()["id"]
            path = f"/media-tools/{job_id}"
            assert other.get(path).status_code == 404
            assert other.get(path + "/output").status_code == 404
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline:
                job = owner.get(path).json()
                if job["status"] in {"done", "failed"}:
                    break
                time.sleep(.1)
            assert job["status"] == "done", job
            assert job["input_bytes"] > 0 and job["output_bytes"] > 0
            assert abs(job["output_info"]["duration"] - (1.3 if tool == "trim_mp4" else 2)) < .2
            assert owner.get(path + "/source").status_code == 200
            assert owner.get(path + "/output").headers["content-type"] == "video/mp4"
            assert owner.get(path + "/output?download=true").status_code == 200
            assert job["source_info"]["has_audio"] and job["output_info"]["has_audio"]
            interrupted = app.read(job_id)
            interrupted["status"] = "queued"
            app.save(interrupted)
            assert owner.get(path).json()["status"] == "interrupted"
            assert owner.post(path + "/retry").status_code == 202
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline:
                resumed = owner.get(path).json()
                if resumed["status"] in {"done", "failed"}:
                    break
                time.sleep(.1)
            assert resumed["status"] == "done", resumed

        silent = temp / "silent.mp4"
        subprocess.run([app.FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc=size=640x360:rate=24:duration=4", "-f", "lavfi", "-i",
                        "sine=frequency=440:duration=4", "-filter_complex",
                        "[1:a]volume=0:enable='between(t,1,2)'[a]", "-map", "0:v", "-map", "[a]",
                        "-c:v", "libx264", "-c:a", "aac", str(silent)], check=True)
        with silent.open("rb") as video:
            response = owner.post("/media-tools", files={"video": ("silent.mp4", video, "video/mp4")},
                                  data={"tool": "remove_silence", "rights": json.dumps(rights)})
        assert response.status_code == 202, response.text
        path = "/media-tools/" + response.json()["id"]
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            job = owner.get(path).json()
            if job["status"] in {"review", "failed"}:
                break
            time.sleep(.1)
        assert job["status"] == "review" and job["candidates"], job
        assert other.get(path).status_code == 404
        assert owner.post(path + "/render", json={"candidate_ids": ["missing"]}).status_code == 422
        choice = job["candidates"][0]
        assert .7 < choice["start"] < 1.3 and 1.7 < choice["end"] < 2.3, choice
        response = owner.post(path + "/render", json={"candidate_ids": [choice["id"]]})
        assert response.status_code == 202, response.text
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            job = owner.get(path).json()
            if job["status"] in {"done", "failed"}:
                break
            time.sleep(.1)
        assert job["status"] == "done", job
        assert job["output_info"]["duration"] < job["source_info"]["duration"] - .6
        assert owner.get(path + "/output").status_code == 200
        usage = owner.get("/usage").json()
        assert usage["scope"] == "local_jobs_only" and usage["billing"] is False
        assert usage["by_tool"] == {"trim_mp4": 1, "convert_mp4": 1, "compress_mp4": 1, "remove_silence": 1}
        assert other.get("/usage").json()["tasks"] == 0
    print("PASS: time trim, conversion, compression and reviewed silence cuts with audio/duration, ownership, preview, download, retry")


if __name__ == "__main__":
    main()
