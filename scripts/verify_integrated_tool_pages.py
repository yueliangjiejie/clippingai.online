#!/usr/bin/env python3
"""Verify that both public tool pages expose the real same-origin workbench."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from media_tools import FFMPEG


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-integrated-") as temporary:
        data = Path(temporary) / "data"
        clip_id, caption_id = "a" * 32, "b" * 32
        clip_dir, caption_dir = data / clip_id, data / caption_id
        clip_dir.mkdir(parents=True)
        caption_dir.mkdir()
        video = clip_dir / "source.mp4"
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc=size=160x96:rate=12:duration=2", "-f", "lavfi", "-i",
                        "sine=frequency=440:duration=2", "-c:v", "libx264", "-c:a", "aac",
                        str(video)], check=True)
        (caption_dir / "source.mp4").write_bytes(video.read_bytes())
        transcript = {"precision": "word", "segments": [{"start": 0, "end": 1.5,
                      "text": "测试片段", "words": [{"start": 0, "end": 1.5, "text": "测试片段"}]}]}
        for folder in (clip_dir, caption_dir):
            (folder / "source_transcript.json").write_text(json.dumps(transcript, ensure_ascii=False))
        common = {"owner_id": "local", "filename": "source.mp4", "status": "review",
                  "progress": 100, "created_at": "2026-12-05T00:00:00+00:00",
                  "updated_at": "2026-12-05T00:00:00+00:00", "message": "请审核"}
        (clip_dir / "job.json").write_text(json.dumps({**common, "id": clip_id,
            "workflow": "short_clips", "candidates": [{"id": "candidate1",
            "start": 0, "end": 1.5, "excerpt": "测试片段", "hook": "other",
            "rationale": "测试恢复", "source": "sentence_windows"}],
            "clip_outputs": [], "selected_clip_ids": ["candidate1"]}, ensure_ascii=False))
        (caption_dir / "job.json").write_text(json.dumps({**common, "id": caption_id,
            "mode": "caption", "timing_precision": "word", "cuts": [], "history": []},
            ensure_ascii=False))
        env = {**os.environ, "AI_CUT_DATA_DIR": str(data), "AI_CUT_AUTH_MODE": "local",
               "AI_CUT_STORAGE": "local"}
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host",
                                   "127.0.0.1", "--port", "8774"], cwd=ROOT, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True)
                for width, height in ((1440, 900), (390, 844), (320, 700)):
                    page = browser.new_page(viewport={"width": width, "height": height})
                    page.goto("http://127.0.0.1:8774/", wait_until="domcontentloaded", timeout=20000)
                    assert page.locator('a[href="/tools/ai-video-clipper/"]').count() > 0
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                    page.screenshot(path=f"/tmp/clippingai-home-{width}.png", full_page=False)
                    page.goto("http://127.0.0.1:8774/tools/ai-video-clipper/",
                              wait_until="domcontentloaded", timeout=20000)
                    frame = page.frame_locator(".tool-frame")
                    frame.locator("#clipHistoryList button").first.wait_for(timeout=15000)
                    assert frame.locator("#clipUpload").is_visible()
                    if width == 1440:
                        page.screenshot(path="/tmp/clippingai-integrated-desktop.png", full_page=False)
                    else:
                        page.screenshot(path="/tmp/clippingai-integrated-mobile.png", full_page=False)
                    frame.locator("#clipHistoryList button").first.click()
                    frame.locator("#clipReview").wait_for(state="visible", timeout=15000)
                    assert "测试片段" in frame.locator("#clipCandidates").inner_text()
                    page.wait_for_function("""() => {
                      const f=document.querySelector('.tool-frame');
                      return f.clientHeight >= f.contentDocument.body.scrollHeight;
                    }""", timeout=15000)
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                    page.goto("http://127.0.0.1:8774/tools/auto-captions/",
                              wait_until="domcontentloaded")
                    frame = page.frame_locator(".tool-frame")
                    frame.locator("#talkHistoryList button").first.wait_for(timeout=15000)
                    assert frame.locator("#upload").is_visible()
                    frame.locator("#talkHistoryList button").first.click()
                    frame.locator("#workspace").wait_for(state="visible", timeout=15000)
                    assert frame.locator("#words input").count() == 1
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                    page.close()
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("PASS: desktop/mobile tool pages show same-origin clip/caption processing and restore review")


if __name__ == "__main__":
    main()
