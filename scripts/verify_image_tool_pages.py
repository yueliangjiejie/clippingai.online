#!/usr/bin/env python3
"""Check three local image tool pages with a synthetic image and actual processing."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-image-pages-") as temporary:
        temp = Path(temporary)
        pixels = np.zeros((96, 128, 3), dtype=np.uint8)
        pixels[:, :, 0] = np.linspace(40, 210, 128, dtype=np.uint8)[None, :]
        pixels[:, :, 1] = np.linspace(50, 180, 96, dtype=np.uint8)[:, None]
        pixels[:, :, 2] = 120
        pixels[60:75, 82:98] = [240, 240, 240]
        source = temp / "image.png"
        Image.fromarray(pixels).save(source)
        env = {**os.environ, "AI_CUT_DATA_DIR": str(temp / "data"), "AI_CUT_AUTH_MODE": "local",
               "AI_CUT_STORAGE": "local"}
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host",
                                   "127.0.0.1", "--port", "8771"], cwd=ROOT, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True)
                for route in ("image-upscaler", "image-enhancer", "image-repair"):
                    page = browser.new_page(viewport={"width": 390, "height": 844}, accept_downloads=True)
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.goto("http://127.0.0.1:8771/tools/" + route + "/", timeout=20000)
                    assert page.locator("h1").is_visible()
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), route
                    page.locator("#imageFile").set_input_files(str(source))
                    page.locator("#localPreview").wait_for(state="visible")
                    if route == "image-repair":
                        canvas = page.locator("#roiCanvas")
                        canvas.wait_for(state="visible")
                        canvas.scroll_into_view_if_needed()
                        box = canvas.bounding_box()
                        assert box
                        page.mouse.move(box["x"] + box["width"] * .62, box["y"] + box["height"] * .55)
                        page.mouse.down()
                        page.mouse.move(box["x"] + box["width"] * .78, box["y"] + box["height"] * .8)
                        page.mouse.up()
                        assert page.locator("#roiText").inner_text().startswith("选区：")
                    page.locator("#rightsNote").fill("自制合成图片")
                    page.locator("#rightsCheck").check()
                    page.locator("#startButton").click()
                    try:
                        page.locator("#resultPanel").wait_for(state="visible", timeout=60000)
                    except PlaywrightTimeoutError as error:
                        raise AssertionError((route, page.locator("#stateText").inner_text(),
                                              page.locator("#message").inner_text(),
                                              page.locator("#roiText").inner_text())) from error
                    assert page.locator("#beforeImage").evaluate("img => img.naturalWidth > 0")
                    assert page.locator("#afterImage").evaluate("img => img.naturalWidth > 0")
                    page.locator("#reviewNote").fill("已检查合成图像的尺寸和处理结果")
                    page.locator("#approveButton").click()
                    page.locator("#downloadLink").wait_for(state="visible")
                    with page.expect_download(timeout=15000) as download:
                        page.locator("#downloadLink").click()
                    assert download.value.suggested_filename.endswith(".png")
                    page.reload(wait_until="domcontentloaded")
                    page.locator("#resultPanel").wait_for(state="visible", timeout=15000)
                    assert not errors, (route, errors)
                    page.close()
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("PASS: three local image pages, selected repair ROI, before/after, review, download and restore")


if __name__ == "__main__":
    main()
