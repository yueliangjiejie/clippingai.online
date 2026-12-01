#!/usr/bin/env python3
"""验证实际像素布局、持续主音轨、字幕时间与确认拦截；仅用合成素材。"""
import array
import math
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def main():
    with tempfile.TemporaryDirectory(prefix="talk-composite-") as temporary:
        root = Path(temporary)
        os.environ["AI_CUT_DATA_DIR"] = str(root / "data")
        import batch_mix as engine
        import app
        from fastapi.testclient import TestClient
        for name, color, frequency in [("speaker", "red", 440), ("aux", "green", 880)]:
            engine.run([engine.FF, "-v", "error", "-y", "-f", "lavfi", "-i",
                        f"color={color}:size=320x240:rate=30:duration=4", "-f", "lavfi", "-i",
                        f"sine=frequency={frequency}:duration=4", "-c:v", "libx264", "-c:a", "aac", str(root / f"{name}.mp4")])
        engine.run([engine.FF, "-v", "error", "-y", "-f", "lavfi", "-i", "color=blue:size=320x240", "-frames:v", "1", str(root / "blue.png")])
        client = TestClient(app.app)
        with (root / "speaker.mp4").open("rb") as main_video, (root / "blue.png").open("rb") as image, (root / "aux.mp4").open("rb") as aux:
            response = client.post("/batches", files=[("files", ("speaker.mp4", main_video)), ("files", ("blue.png", image)), ("files", ("aux.mp4", aux))])
        assert response.status_code == 201, response.text
        batch = response.json()["id"]
        assessment = {"clarity": "A", "exposure": "A", "subject": "A", "stability": "A", "noise": "A", "reviewer": "测试", "notes": "自制色卡测试技术行为"}
        for material in ["m1", "m2", "m3"]:
            client.post(f"/batches/{batch}/materials/{material}/diagnosis", json=assessment).raise_for_status()
        cues = [{"start": .8, "end": 1.2, "text": "比如这个材质"}, {"start": 2, "end": 2.4, "text": "大家看这个未匹配例子"}]
        main_slice = {"material_id": "m1", "duration": 4}
        request = {"main": main_slice, "cues": cues, "tagged_materials": [{"material_id": "m2", "tags": ["材质"], "role": "product"}]}
        suggested = client.post(f"/batches/{batch}/talk-candidates", json=request).json()
        assert suggested["candidates"][0]["suggested_at"] == .4, suggested
        assert suggested["candidates"][0]["matches"][0]["layout"] == "pip"
        assert suggested["candidates"][1]["status"] == "needs_material"
        assert client.post(f"/batches/{batch}/talk-candidates", json={**request, "lead_seconds": .2}).status_code == 422
        composition = {"main": main_slice, "cues": cues, "insertions": [
            {"material_id": "m2", "at": .5, "duration": .5, "role": "product"},
            {"material_id": "m3", "at": 1.5, "duration": .5, "role": "usage"},
            {"material_id": "m2", "at": 2.5, "duration": .5, "role": "chart"}]}
        invalid = {**composition, "insertions": [composition["insertions"][0], {**composition["insertions"][1], "at": .6}]}
        assert client.post(f"/batches/{batch}/talk-draft", json=invalid).status_code == 422
        response = client.post(f"/batches/{batch}/talk-draft", json=composition)
        assert response.status_code == 200, response.text
        render = response.json()["render_request"]
        endpoint = f"/batches/{batch}/render"
        assert client.post(endpoint, json=render).status_code == 422
        render["confirmed"] = True
        render["rights"] = {"material_rights": True, "portrait_rights": "not_applicable", "music_rights": "authorized", "evidence_note": "合成色卡与音调，自有素材"}
        render["plans"][0]["composition"]["insertions"][0]["at"] = .6
        assert client.post(endpoint, json=render).status_code == 422
        render["plans"][0]["composition"]["insertions"][0]["at"] = .5
        assert client.post(endpoint, json=render).status_code == 202
        for _ in range(600):
            state = client.get(f"/batches/{batch}").json()
            if state["status"] in {"done", "failed"}:
                break
            time.sleep(.1)
        assert state["status"] == "done", state
        assert state["outputs"]["talk"]["quality"]["passed"], state
        assert client.get(f"/batches/{batch}/outputs/talk").status_code == 409
        output = root / "output.mp4"
        output.write_bytes(client.get(f"/batches/{batch}/outputs/talk/preview").content)

        def pixel(at, x, y):
            return list(subprocess.check_output([engine.FF, "-v", "error", "-ss", str(at), "-i", str(output),
                "-vf", f"format=rgb24,crop=1:1:{x}:{y}", "-frames:v", "1", "-f", "rawvideo", "-"]))
        def red(color): return color[0] > 180 and color[1] < 60 and color[2] < 60
        def blue(color): return color[2] > 180 and color[0] < 60
        assert red(pixel(.25, 360, 640)), "未插素材时应为口播"
        assert red(pixel(.75, 360, 640)) and blue(pixel(.75, 561, 249)), "画中画必须保留人物并展示素材"
        green = pixel(1.75, 360, 960)
        assert red(pixel(1.75, 360, 320)) and green[1] > 80 and green[0] < 60, "分屏应同时展示两轨"
        assert blue(pixel(2.75, 360, 640)) and red(pixel(2.75, 561, 249)), "全屏素材时人物小窗不能消失"
        assert red(pixel(3.5, 360, 640)), "展示结束应回口播"
        sound = array.array("h", subprocess.check_output([engine.FF, "-v", "error", "-i", str(output), "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"]))
        def amplitude(frequency):
            return abs(sum(v * complex(math.cos(2*math.pi*frequency*i/16000), math.sin(2*math.pi*frequency*i/16000)) for i, v in enumerate(sound)))
        assert amplitude(440) > 8 * amplitude(880), "辅助素材音轨不得盖过或替换口播"
        for at in [.25, .75, 1.75, 2.75, 3.5]:
            section = sound[int(at*16000):int((at+.1)*16000)]
            assert math.sqrt(sum(v*v for v in section)/len(section)) > 500, "所有布局期间口播音频应持续"
        subtitles = client.get(f"/batches/{batch}/outputs/talk/subtitles").text
        assert "00:00:00,800 --> 00:00:01,200" in subtitles and "材质" in subtitles
        client.post(f"/batches/{batch}/outputs/talk/review", json={"caption_text": "not_applicable", "av_sync": "pass", "caption_dwell": "not_applicable", "claims": "pass", "reviewer": "测试", "notes": "未烧录字幕；独立SRT已检查；合成素材无商业卖点"}).raise_for_status()
        assert client.get(f"/batches/{batch}/outputs/talk").status_code == 200
        assert client.post(endpoint, json=render).json()["status"] == "done"
        assert len(client.get(f"/batches/{batch}").json()["render_attempts"]) == 1
        print("通过：候选提前0.4秒/未匹配不乱配、重叠/未确认/篡改拦截、三种布局实际像素与动态切回、口播持续且素材静音、口播SRT、质量验收与确认复用")


if __name__ == "__main__":
    main()
