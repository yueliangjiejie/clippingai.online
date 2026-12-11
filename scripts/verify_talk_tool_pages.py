#!/usr/bin/env python3
"""Check local filler-word and template pages through real browser exports."""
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
    with tempfile.TemporaryDirectory(prefix="clippingai-talk-pages-") as temporary:
        temp = Path(temporary)
        source = temp / "speech.mp4"
        subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "color=c=0x454545:size=640x360:rate=24:duration=4", "-f", "lavfi", "-i",
                        "sine=frequency=440:duration=4", "-c:v", "libx264", "-c:a", "aac",
                        str(source)], check=True)
        env = {**os.environ, "AI_CUT_DATA_DIR": str(temp / "data"), "AI_CUT_AUTH_MODE": "local",
               "AI_CUT_STORAGE": "local"}
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host",
                                   "127.0.0.1", "--port", "8770"], cwd=ROOT, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True)
                for route, app_route, mode, preset in (("filler-word-cut", "quick-cut", "quick_cut", ""),
                                                       ("video-templates", "templates", "caption", "bright")):
                    page = browser.new_page(viewport={"width": 390, "height": 844})
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.goto("http://127.0.0.1:8770/tools/" + route + "/", timeout=20000)
                    assert page.locator("h1").is_visible()
                    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), route
                    page.locator("#entry").click()
                    assert page.url.endswith("/app/" + app_route)
                    assert page.locator("#upload select[name=mode]").input_value() == mode
                    if preset:
                        assert page.locator("#templatePreset").input_value() == preset
                    page.locator("#videoFile").set_input_files(str(source))
                    page.locator("#upload details summary").click()
                    page.locator("#upload textarea[name=transcript]").fill("[00:00.000] 合成视频字幕测试")
                    page.locator("#portrait").select_option("not_applicable")
                    page.locator("#music").select_option("not_applicable")
                    page.locator("#rightsNote").fill("合成测试素材")
                    page.locator("#upload input[type=checkbox][required]").check()
                    page.locator("#start").click()
                    page.locator("#workspace").wait_for(state="visible", timeout=20000)
                    page.locator("#render").click()
                    page.locator("#output").wait_for(state="visible", timeout=45000)
                    page.locator("#reviewFields select").evaluate_all(
                        "els => els.forEach(el => {el.value='pass'; el.dispatchEvent(new Event('change',{bubbles:true}))})")
                    page.locator("#reviewNotes").fill("合成媒体技术验收")
                    page.locator("#review button").click()
                    page.locator("#download").wait_for(state="visible", timeout=20000)
                    assert not errors, (route, errors)
                    page.close()
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=5)
    print("PASS: local filler-word and template pages, upload, review, export and mobile width")


if __name__ == "__main__":
    main()
