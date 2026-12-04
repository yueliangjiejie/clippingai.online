#!/usr/bin/env python3
"""Verify clip workbench history and both input paths at mobile width."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from media_tools import FFMPEG


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-link-page-") as temporary:
        data = Path(temporary) / "data"
        job_id = "e" * 32
        folder = data / job_id
        folder.mkdir(parents=True)
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc=size=160x96:rate=12:duration=2", "-f", "lavfi", "-i",
                        "sine=frequency=440:duration=2", "-map", "0:v", "-map", "1:a",
                        "-c:v", "libx264", "-c:a", "aac", str(folder / "source.mp4")], check=True)
        (folder / "job.json").write_text(json.dumps({
            "id": job_id, "owner_id": "local", "workflow": "short_clips", "filename": "source.mp4",
            "status": "review", "progress": 100, "created_at": "2026-12-04T00:00:00+00:00",
            "updated_at": "2026-12-04T00:00:00+00:00", "source_info": {"duration": 2},
            "candidates": [{"id": "seed1", "start": 0, "end": 1.5, "excerpt": "测试片段",
                            "hook": "other", "rationale": "测试恢复", "source": "sentence_windows"}],
            "selected_clip_ids": ["seed1"], "clip_outputs": [], "message": "候选已就绪"},
            ensure_ascii=False))
        (folder / "source_transcript.json").write_text(json.dumps({
            "precision": "word", "segments": [{"start": 0, "end": 1.5, "text": "测试片段",
                                             "words": [{"start": 0, "end": 1.5, "text": "测试片段"}]}]},
            ensure_ascii=False))
        caption_id = "d" * 32
        caption_folder = data / caption_id
        caption_folder.mkdir()
        (caption_folder / "source.mp4").write_bytes((folder / "source.mp4").read_bytes())
        (caption_folder / "source_transcript.json").write_bytes((folder / "source_transcript.json").read_bytes())
        (caption_folder / "job.json").write_text(json.dumps({
            "id": caption_id, "owner_id": "local", "filename": "source.mp4", "mode": "caption",
            "status": "review", "progress": 100, "created_at": "2026-12-04T00:00:00+00:00",
            "updated_at": "2026-12-04T00:00:00+00:00", "timing_precision": "word",
            "cuts": [], "history": [], "message": "字幕待核对"}, ensure_ascii=False))
        env = {**os.environ, "AI_CUT_DATA_DIR": str(Path(temporary) / "data"),
               "AI_CUT_AUTH_MODE": "local", "AI_CUT_STORAGE": "local"}
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host",
                                   "127.0.0.1", "--port", "8773"], cwd=ROOT, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True)
                page = browser.new_page(viewport={"width": 390, "height": 844})
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                submitted = []

                def fake_import(route):
                    submitted.append(route.request.post_data_json)
                    route.fulfill(status=202, content_type="application/json",
                                  body='{"id":"0123456789abcdef0123456789abcdef","status":"queued"}')

                page.route("**/clips/import-url", fake_import)
                page.route("**/clips/0123456789abcdef0123456789abcdef",
                           lambda route: route.fulfill(status=200, content_type="application/json",
                                                       body='{"status":"queued","progress":0,"message":"等待下载"}'))
                page.goto("http://127.0.0.1:8773/app", wait_until="domcontentloaded", timeout=20000)
                try:
                    page.locator("#clipHistoryList button").first.wait_for(state="visible", timeout=15000)
                except PlaywrightTimeoutError as error:
                    raise AssertionError((page.locator("#clipHistoryList").inner_text(), errors,
                                          page.locator("#message").inner_text())) from error
                page.locator("#clipHistoryList button").first.click()
                page.locator("#clipReview").wait_for(state="visible", timeout=15000)
                assert "测试片段" in page.locator("#clipCandidates").inner_text()
                page.reload(wait_until="domcontentloaded")
                page.locator("#clipReview").wait_for(state="visible", timeout=15000)
                assert "测试片段" in page.locator("#clipCandidates").inner_text()
                page.locator("#clipVideoUrl").fill("https://example.com/video.mp4")
                page.locator("#clipRights").check()
                page.locator("#clipRightsNote").fill("自制视频")
                page.locator("#clipStart").click()
                page.wait_for_function("document.querySelector('#clipStatus').hidden === false")
                assert submitted and submitted[0]["url"] == "https://example.com/video.mp4"
                assert submitted[0]["rights"]["evidence_note"] == "自制视频"
                page.locator("#clipVideoUrl").fill("")
                page.evaluate("""() => {window.uploadStates=[];new MutationObserver(() => window.uploadStates.push(document.querySelector('#clipStateText').textContent)).observe(document.querySelector('#clipStateText'),{childList:true,subtree:true,characterData:true})}""")
                page.locator("#clipVideoFile").set_input_files(str(folder / "source.mp4"))
                with page.expect_request(lambda request: request.url.endswith("/clips") and request.method == "POST",
                                         timeout=15000) as upload_request:
                    page.locator("#clipStart").click()
                page.wait_for_function("document.querySelector('#clipStart').disabled === false")
                assert upload_request.value.method == "POST"
                assert b'name="video"' in upload_request.value.post_data_buffer
                upload_states = page.evaluate("window.uploadStates")
                assert any(state.startswith("上传") for state in upload_states), upload_states
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                caption_page = browser.new_page(viewport={"width": 390, "height": 844})
                caption_page.goto("http://127.0.0.1:8773/app/captions", wait_until="domcontentloaded")
                caption_page.locator("#talkHistoryList button").first.wait_for(state="visible", timeout=15000)
                caption_page.locator("#talkHistoryList button").first.click()
                caption_page.locator("#workspace").wait_for(state="visible", timeout=15000)
                assert caption_page.locator("#words input").count() == 1
                caption_page.reload(wait_until="domcontentloaded")
                caption_page.locator("#workspace").wait_for(state="visible", timeout=15000)
                caption_page.close()
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("PASS: mobile clip/caption history and refresh restore, HTTPS URL/file submission, upload progress")


if __name__ == "__main__":
    main()
