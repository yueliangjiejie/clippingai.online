#!/usr/bin/env python3
"""Open each local media tool page and finish its actual browser workflow."""
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from media_tools import FFMPEG


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-pages-") as temporary:
        temp = Path(temporary)
        source = temp / "silent.mp4"
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc=size=640x360:rate=24:duration=4", "-f", "lavfi", "-i",
                        "sine=frequency=440:duration=4", "-filter_complex",
                        "[1:a]volume=0:enable='between(t,1,2)'[a]", "-map", "0:v", "-map", "[a]",
                        "-c:v", "libx264", "-c:a", "aac", str(source)], check=True)
        env = {**os.environ, "AI_CUT_DATA_DIR": str(temp / "data"), "AI_CUT_AUTH_MODE": "local",
               "AI_CUT_STORAGE": "local"}
        port = "8769"
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host",
                                   "127.0.0.1", "--port", port], cwd=ROOT, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True)
                for route in ("video-trim", "remove-silence", "video-converter", "video-compressor"):
                    page = browser.new_page(viewport={"width": 390, "height": 844}, accept_downloads=True)
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.goto(f"http://127.0.0.1:{port}/tools/{route}/", wait_until="domcontentloaded",
                              timeout=20000)
                    assert page.locator("h1").is_visible(), route
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), route
                    page.locator("#videoFile").set_input_files(str(source))
                    page.locator("#portrait").select_option("not_applicable")
                    page.locator("#music").select_option("not_applicable")
                    page.locator("#rightsNote").fill("合成测试素材")
                    page.locator("#rightsCheck").check()
                    if route == "video-trim":
                        page.locator("#endSeconds").fill("2.5")
                    page.locator("#startButton").click()
                    if route == "remove-silence":
                        page.locator("#silenceReview").wait_for(state="visible", timeout=30000)
                        page.locator("#candidates input[type=checkbox]").first.check()
                        page.locator("#renderButton").click()
                    page.locator("#outputPanel").wait_for(state="visible", timeout=45000)
                    assert page.locator("#downloadLink").is_visible()
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), route
                    with page.expect_download(timeout=15000) as download:
                        page.locator("#downloadLink").click()
                    assert download.value.suggested_filename.endswith(".mp4")
                    page.reload(wait_until="domcontentloaded")
                    page.locator("#outputPanel").wait_for(state="visible", timeout=15000)
                    assert not errors, (route, errors)
                    page.close()
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("PASS: four local tool pages, upload, silence review, preview, download, restore, mobile width")


if __name__ == "__main__":
    main()
