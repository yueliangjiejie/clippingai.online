#!/usr/bin/env python3
"""Check public tool entries and the local captions export with synthetic media."""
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
    with tempfile.TemporaryDirectory(prefix="clippingai-tools-") as temporary:
        temp = Path(temporary)
        os.environ.update(AI_CUT_DATA_DIR=str(temp / "data"), AI_CUT_AUTH_MODE="token",
                          AI_CUT_TOKEN_SECRET=secrets.token_hex(32), AI_CUT_STORAGE="local")
        import app
        from access_control import issue_token
        from fastapi.testclient import TestClient

        public = TestClient(app.app)
        for path, marker in (("/", "从长视频中"), ("/tools/ai-video-clipper/", "短视频切片"),
                             ("/tools/auto-captions/", "自动加字幕"), ("/app", "clipUpload"),
                             ("/app/captions", "captionPage")):
            response = public.get(path)
            assert response.status_code == 200 and marker in response.text, (path, response.status_code)
        assert public.get("/site.css").status_code == 200
        assert 'src="/app?embed=1"' in public.get("/tools/ai-video-clipper/").text
        assert 'src="/app/captions?embed=1"' in public.get("/tools/auto-captions/").text
        assert public.get("/tool-embed.js").status_code == 200
        assert public.get("/workbench-theme.css").status_code == 200
        assert public.get("/usage").status_code == 401
        assert public.get("/jobs/" + "c" * 32).status_code == 401

        source = temp / "speech.mp4"
        subprocess.run([app.FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "color=c=0x343434:size=640x360:rate=24:duration=3",
                        "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
                        "-c:v", "libx264", "-c:a", "aac", str(source)], check=True)
        owner = TestClient(app.app, headers={"Authorization": "Bearer " + issue_token("caption_owner")})
        other = TestClient(app.app, headers={"Authorization": "Bearer " + issue_token("another_owner")})
        rights = {"material_rights": True, "portrait_rights": "not_applicable",
                  "music_rights": "not_applicable", "evidence_note": "合成测试素材"}
        with source.open("rb") as video:
            response = owner.post("/jobs", files={"video": ("speech.mp4", video, "video/mp4")},
                                  data={"mode": "caption", "burn_subtitles": "true",
                                        "transcript": "[00:00.000] 原词字幕测试", "rights": json.dumps(rights)})
        assert response.status_code == 202, response.text
        job_id = response.json()["id"]
        path = f"/jobs/{job_id}"
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            job = owner.get(path).json()
            if job["status"] in {"review", "failed"}:
                break
            time.sleep(.1)
        assert job["status"] == "review" and job["mode"] == "caption" and job["cuts"] == [], job
        assert other.get(path).status_code == 404
        transcript = {"source": "test_fixture", "precision": "word", "segments": [{"start": 0, "end": 2.5,
            "text": "原词字幕测试", "words": [{"start": 0, "end": 1, "text": "原词"},
                                         {"start": 1, "end": 2, "text": "字幕"},
                                         {"start": 2, "end": 2.5, "text": "测试"}]}]}
        (app.folder(job_id) / "source_transcript.json").write_text(json.dumps(transcript, ensure_ascii=False))
        response = owner.post(path + "/render", json={"cuts": [], "word_edits": {"0": "改词"},
                                                        "packaging": {"preset": "clear", "caption_mode": "word"}})
        assert response.status_code == 202, response.text
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            job = owner.get(path).json()
            if job["status"] in {"done", "failed"}:
                break
            time.sleep(.1)
        assert job["status"] == "done" and job["quality"]["passed"], job
        assert "改词" in owner.get(path + "/subtitles").text
        assert owner.get(path + "/download").status_code == 409
        assert owner.get(path + "/preview").status_code == 200
        review = {"caption_text": "pass", "av_sync": "pass", "caption_dwell": "pass", "claims": "pass",
                  "reviewer": "技术测试", "notes": "合成素材，已核对基础输出"}
        assert owner.post(path + "/review", json=review).status_code == 200
        assert owner.get(path + "/download").status_code == 200
        assert other.get(path + "/subtitles").status_code == 404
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
        assert owner.get("/usage").json()["by_tool"] == {"caption": 1}
        assert other.get("/usage").json()["tasks"] == 0
        print("PASS: public tool pages, protected caption job, review, MP4 and edited SRT")


if __name__ == "__main__":
    main()
