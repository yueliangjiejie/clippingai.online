#!/usr/bin/env python3
"""Verify clip workbench submits direct video URL without requiring a file."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def main():
    with tempfile.TemporaryDirectory(prefix="clippingai-link-page-") as temporary:
        env = {**os.environ, "AI_CUT_DATA_DIR": str(Path(temporary) / "data"),
               "AI_CUT_AUTH_MODE": "local", "AI_CUT_STORAGE": "local"}
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host",
                                   "127.0.0.1", "--port", "8773"], cwd=ROOT, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True)
                page = browser.new_page(viewport={"width": 390, "height": 844})
                submitted = []

                def fake_import(route):
                    submitted.append(route.request.post_data_json)
                    route.fulfill(status=202, content_type="application/json",
                                  body='{"id":"0123456789abcdef0123456789abcdef","status":"queued"}')

                page.route("**/clips/import-url", fake_import)
                page.route("**/clips/0123456789abcdef0123456789abcdef",
                           lambda route: route.fulfill(status=200, content_type="application/json",
                                                       body='{"status":"queued","progress":0,"message":"等待下载"}'))
                page.goto("http://127.0.0.1:8773/app", timeout=20000)
                page.locator("#clipVideoUrl").fill("https://example.com/video.mp4")
                page.locator("#clipRights").check()
                page.locator("#clipRightsNote").fill("自制视频")
                page.locator("#clipStart").click()
                page.wait_for_function("document.querySelector('#clipStatus').hidden === false")
                assert submitted and submitted[0]["url"] == "https://example.com/video.mp4"
                assert submitted[0]["rights"]["evidence_note"] == "自制视频"
                file_requests = []

                def fake_upload(route):
                    file_requests.append(route.request)
                    route.fulfill(status=202, content_type="application/json",
                                  body='{"id":"0123456789abcdef0123456789abcdef","status":"queued"}')

                page.route("**/clips", fake_upload)
                page.locator("#clipVideoUrl").fill("")
                page.locator("#clipVideoFile").set_input_files({"name": "local.mp4",
                                                                 "mimeType": "video/mp4", "buffer": b"test"})
                page.locator("#clipStart").click()
                page.wait_for_function("document.querySelector('#clipStart').disabled === false")
                assert file_requests and "multipart/form-data" in file_requests[0].headers["content-type"]
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("PASS: mobile clip workbench submits direct HTTPS URL or file with rights")


if __name__ == "__main__":
    main()
