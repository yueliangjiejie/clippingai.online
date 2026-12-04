#!/usr/bin/env python3
"""Check the local video enhancement page with an actual synthetic MP4."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from media_tools import FFMPEG


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-video-enhancer-") as temporary:
        temp = Path(temporary)
        source = temp / "test.mp4"
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc=size=160x96:rate=12:duration=2", "-f", "lavfi", "-i",
                        "sine=frequency=440:duration=2", "-map", "0:v", "-map", "1:a",
                        "-c:v", "libx264", "-c:a", "aac", str(source)], check=True)
        env = {**os.environ, "AI_CUT_DATA_DIR": str(temp / "data"), "AI_CUT_AUTH_MODE": "local",
               "AI_CUT_STORAGE": "local"}
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host",
                                   "127.0.0.1", "--port", "8772"], cwd=ROOT, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True)
                for route in ("video-enhancer", "video-temporal-denoise", "video-subtitle-repair", "video-mark-repair"):
                    page = browser.new_page(viewport={"width": 390, "height": 844}, accept_downloads=True)
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.goto("http://127.0.0.1:8772/tools/" + route + "/", timeout=20000)
                    assert page.locator("h1").is_visible()
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                    page.locator("#videoFile").set_input_files(str(source))
                    if route in ("video-subtitle-repair", "video-mark-repair"):
                        canvas = page.locator("#roiCanvas")
                        canvas.wait_for(state="visible", timeout=15000)
                        canvas.scroll_into_view_if_needed()
                        box = canvas.bounding_box()
                        assert box
                        page.mouse.move(box["x"] + box["width"] * .6, box["y"] + box["height"] * .5)
                        page.mouse.down()
                        page.mouse.move(box["x"] + box["width"] * .72, box["y"] + box["height"] * .7)
                        page.mouse.up()
                        assert page.locator("#roiText").inner_text().startswith("选区：")
                    page.locator("#rightsNote").fill("自制合成视频")
                    page.locator("#rightsCheck").check()
                    page.locator("#startButton").click()
                    try:
                        page.locator("#resultPanel").wait_for(state="visible", timeout=60000)
                    except PlaywrightTimeoutError as error:
                        raise AssertionError((route, page.locator("#stateText").inner_text(),
                                              page.locator("#message").inner_text())) from error
                    assert page.locator("#beforeVideo").evaluate("video => video.src.includes('/source')")
                    assert page.locator("#afterVideo").evaluate("video => video.src.includes('/preview')")
                    page.locator("#reviewNote").fill("已检查合成视频尺寸和音轨")
                    page.locator("#approveButton").click()
                    page.locator("#downloadLink").wait_for(state="visible")
                    with page.expect_download(timeout=15000) as download:
                        page.locator("#downloadLink").click()
                    assert download.value.suggested_filename.endswith(".mp4")
                    page.reload(wait_until="domcontentloaded")
                    page.locator("#resultPanel").wait_for(state="visible", timeout=15000)
                    assert not errors, (route, errors)
                    page.close()
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("PASS: four local video quality pages, actual MP4, ROI, review, download, restore, mobile width")


if __name__ == "__main__":
    main()
