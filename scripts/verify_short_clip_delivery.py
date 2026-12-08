#!/usr/bin/env python3
"""Real FFmpeg output checks with synthetic media and fixture word timestamps, not ASR quality."""
import io
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    with tempfile.TemporaryDirectory(prefix="clip-delivery-") as temporary:
        directory = Path(temporary)
        os.environ.update(AI_CUT_DATA_DIR=str(directory / "data"), AI_CUT_AUTH_MODE="token",
                          AI_CUT_TOKEN_SECRET=secrets.token_hex(32), AI_CUT_STORAGE="local")
        import app
        from access_control import issue_token
        from clipper_service import ClipPresentation, clip_captions, render_clip, write_clip_ass
        from fastapi.testclient import TestClient

        source = directory / "source.mp4"
        subprocess.run([app.FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "color=c=0x343434:size=640x360:rate=24:duration=4,"
                        "drawbox=x=0:y=0:w=55:h=360:color=red:t=fill,"
                        "drawbox=x=585:y=0:w=55:h=360:color=green:t=fill",
                        "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
                        "-c:v", "libx264", "-c:a", "aac", str(source)], check=True)
        transcript = {"precision": "word", "segments": [{"start": .3, "end": 3,
            "text": "这是逐词字幕示例", "words": [
                {"start": .3, "end": 1, "text": "这是"},
                {"start": 1, "end": 1.6, "text": "逐词"},
                {"start": 1.6, "end": 2.2, "text": "字幕"},
                {"start": 2.2, "end": 3, "text": "示例"}]}]}
        cues = clip_captions(transcript, .5, 2.5)
        assert cues[0]["start"] == 0 and abs(cues[0]["end"] - 2) < 1e-6
        assert all(0 <= w["start"] < w["end"] <= 2 for row in cues for w in row["words"])
        unaligned = {"segments": [{"start": 0, "end": 2, "text": "只有整句时间"}]}
        report = write_clip_ass(directory / "fallback.ass", unaligned, 0, 2, ClipPresentation())
        assert report["unaligned_lines"] == 1
        assert not clip_captions(unaligned, 0, 2)[0]["words"]

        job_id = "c" * 32
        job_dir = app.folder(job_id)
        job_dir.mkdir()
        shutil.copyfile(source, job_dir / "source.mp4")
        (job_dir / "source_transcript.json").write_text(json.dumps(transcript))
        app.save({"id": job_id, "workflow": "short_clips", "owner_id": "creator_a",
                  "filename": "source.mp4", "status": "review", "progress": 100,
                  "candidates": [{"id": "clip-01", "start": 0, "end": 3.5},
                                 {"id": "clip-02", "start": .5, "end": 4}],
                  "selected_clip_ids": []})
        owner = TestClient(app.app, headers={"Authorization": "Bearer " + issue_token("creator_a")})
        other = TestClient(app.app, headers={"Authorization": "Bearer " + issue_token("creator_b")})
        url = f"/clips/{job_id}"
        assert owner.get(url + "/bundle").status_code == 404
        for bad in ({"candidate_ids": ["clip-01", "clip-01"]},
                    {"candidate_ids": ["unknown"]},
                    {"candidate_ids": ["clip-01"], "presentation": {"framing": "automatic"}},
                    {"candidate_ids": ["clip-01"], "presentation": {"badge": "x" * 13}}):
            assert owner.post(url + "/render", json=bad).status_code == 422
        # 720p and auto_packaging off keep this run offline and keep the pixel
        # assertions below valid; 1080p and subject framing are checked separately.
        presentation = {"preset": "clear", "caption_mode": "word", "framing": "fit",
                        "badge": "技术样片", "resolution": "720p", "auto_packaging": False}
        expected_presentation = {**presentation, "title": "", "cta": "", "fade_seconds": 0.25}
        response = owner.post(url + "/render", json={"candidate_ids": ["clip-01", "clip-02"],
                                                       "presentation": presentation})
        assert response.status_code == 202, response.text
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            job = owner.get(url).json()
            if job["status"] in {"done", "failed"}:
                break
            time.sleep(.1)
        assert job["status"] == "done", job
        assert job["presentation"] == expected_presentation
        assert len(job["clip_outputs"]) == 2
        for output in job["clip_outputs"]:
            assert (output["width"], output["height"]) == (720, 1280)
            assert abs(output["duration"] - 3.5) < .12
            assert output["caption_report"]["unaligned_lines"] == 0
            assert output["packaging"]["source"] == "disabled"
            assert app.probe(job_dir / output["filename"])["has_audio"]
        bundle = owner.get(url + "/bundle")
        assert bundle.status_code == 200 and bundle.headers["content-type"] == "application/zip"
        with zipfile.ZipFile(io.BytesIO(bundle.content)) as archive:
            assert set(archive.namelist()) == {"short-01.mp4", "short-01.srt", "short-02.mp4", "short-02.srt", "manifest.json"}
            assert archive.testzip() is None
            manifest = json.loads(archive.read("manifest.json"))
            assert manifest["presentation"] == expected_presentation
            assert manifest["clips"][1]["source_start"] == .5
        assert other.get(url + "/bundle").status_code == 404

        result = job_dir / "short-01.mp4"
        capture = cv2.VideoCapture(str(result))
        centers, example = [], None
        for second in [.6, 1.3]:
            capture.set(cv2.CAP_PROP_POS_MSEC, second * 1000)
            ok, frame = capture.read()
            assert ok
            example = frame
            # Captions now sit inside the platform safe area (about 56-60% of the
            # height at 720p), not at the bottom edge.
            crop = frame[700:790].astype(float)
            mask = (crop[..., 0] > crop[..., 1] + 40) & (crop[..., 0] > crop[..., 2] + 40)
            assert np.count_nonzero(mask) > 10, "No rendered highlight pixels"
            centers.append(float(np.where(mask)[1].mean()))
            assert frame[640, 20, 2] > 180 and frame[640, 700, 1] > 70, "Fit framing lost source edges"
        capture.release()
        assert centers[1] - centers[0] > 10, "Highlight did not move with word timestamps"

        # A separate real render verifies that center framing is an actual export setting.
        center = directory / "center.mp4"
        empty = directory / "empty.ass"
        empty.write_text("")
        render_clip(source, center, empty, 0, 1, "center")
        cap = cv2.VideoCapture(str(center))
        ok, frame = cap.read()
        cap.release()
        assert ok and abs(float(frame[640, 20, 2]) - float(frame[640, 20, 1])) < 20

        # 1080p with subject framing and a fade: a real export at the new default size.
        tall = directory / "tall.mp4"
        empty_tall = directory / "empty-tall.ass"
        empty_tall.write_text("")
        tall_report = render_clip(source, tall, empty_tall, 0, 1, "subject",
                                  width=1080, height=1920, fade=0.2)
        cap = cv2.VideoCapture(str(tall))
        ok, tall_frame = cap.read()
        cap.release()
        assert ok and tall_frame.shape[1] == 1080 and tall_frame.shape[0] == 1920
        # The fixture has no face, so the report must say so instead of claiming tracking.
        assert tall_report["subject_tracked"] is False
        assert tall_report["framing"] == "center_crop_fallback"
        assert tall_report["transition"]["fade_seconds"] == 0.2
        assert ClipPresentation().output_size == (1080, 1920)

        evidence = ROOT / "out/dev-evidence"
        evidence.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(result, evidence / "short-clip-word-highlight.mp4")
        cv2.imwrite(str(evidence / "short-clip-word-highlight.png"), example)
        (evidence / "short-clip-delivery-report.json").write_text(json.dumps({
            "fixture": "synthetic color video/audio, manual fixture word timestamps; no ASR or LLM quality evaluation",
            "outputs": job["clip_outputs"], "highlight_centers": centers,
            "bundle_entries": 5, "ownership_check": "passed", "center_and_fit": "passed"
        }, ensure_ascii=False, indent=2))
    print("PASS: actual vertical MP4/word highlights, fit/center framing, timing rebase, "
          "line fallback, presentation validation, ZIP/SRT manifest and cross-user isolation")


if __name__ == "__main__":
    main()
