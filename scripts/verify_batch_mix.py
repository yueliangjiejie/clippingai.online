#!/usr/bin/env python3
"""用合成素材验证五条成片、失败重试和确认幂等；不调用外部 AI。"""
import hashlib
import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def main():
    with tempfile.TemporaryDirectory(prefix="ai-mix-") as temporary:
        root = Path(temporary)
        os.environ["AI_CUT_DATA_DIR"] = str(root / "data")
        import batch_mix
        import app
        from fastapi.testclient import TestClient
        from fastapi import FastAPI
        from product_metrics import summarize
        from datetime import datetime, timezone

        rights = {"material_rights": True, "portrait_rights": "not_applicable", "music_rights": "authorized",
                  "evidence_note": "测试图像与正弦波均由脚本自生成，无真人出镜"}

        batch_mix.run([batch_mix.FF, "-v", "error", "-y", "-f", "lavfi", "-i",
                       "testsrc2=size=320x240:rate=30:duration=4", "-f", "lavfi", "-i",
                       "sine=frequency=440:duration=4", "-c:v", "libx264", "-c:a", "aac", str(root / "video.mp4")])
        batch_mix.run([batch_mix.FF, "-v", "error", "-y", "-f", "lavfi", "-i",
                       "color=red:size=320x240", "-frames:v", "1", str(root / "image.png")])
        client = TestClient(app.app)
        with (root / "video.mp4").open("rb") as video, (root / "image.png").open("rb") as image:
            response = client.post("/batches", files=[("files", ("v.mp4", video)), ("files", ("i.png", image))], data={"topic": "自有测试素材", "metrics_opt_in": "true", "client_id": "local-tester"})
        assert response.status_code == 201, response.text
        batch_id = response.json()["id"]
        assert response.json()["materials"][0]["has_audio"]
        plans = [{"hook": hook,
                  "clips": [{"material_id": "m2", "duration": .5},
                            {"material_id": "m1", "start": i * .25, "duration": 1.5}],
                  "claims": [{"text": "仅为自有测试素材", "evidence": "合成素材，不作广告发布"}]}
                 for i, hook in enumerate(["price", "scene", "pain", "review", "promo"])]
        payload = {"plans": plans, "ratio": "1:1", "duration_max_sec": 3, "confirmed": True, "rights": rights}
        endpoint = f"/batches/{batch_id}/render"
        assert client.post(endpoint, json={**payload, "rights": None}).status_code == 422, "无素材与肖像/音乐权利确认不可渲染"
        plans[0]["claims"] = []
        assert client.post(endpoint, json=payload).status_code == 422
        plans[0]["claims"] = [{"text": "测试价格", "evidence": "测试者提供"}]
        assert client.post(endpoint, json=payload).status_code == 422, "未诊断的素材不能渲染"
        assessment = {"clarity": "A", "exposure": "A", "subject": "A", "stability": "A", "noise": "A",
                      "reviewer": "测试验收者", "notes": "合成素材用于技术验收，不代表真实画质评估"}
        assert client.post(f"/batches/{batch_id}/materials/m1/diagnosis", json=assessment).status_code == 200
        assert client.post(f"/batches/{batch_id}/materials/m2/diagnosis", json={**assessment, "clarity": "C"}).json()["grade"] == "C"
        assert client.post(endpoint, json=payload).status_code == 422, "C 级素材不能渲染"
        assert client.post(f"/batches/{batch_id}/materials/m2/diagnosis", json=assessment).status_code == 200

        original = batch_mix.render_plan
        def fail_one(folder, materials, plan, ratio):
            if plan["hook"] == "pain":
                raise ValueError("模拟单条失败")
            return original(folder, materials, plan, ratio)
        batch_mix.render_plan = fail_one
        assert client.post(endpoint, json=payload).status_code == 202

        def finished():
            for _ in range(600):
                state = client.get(f"/batches/{batch_id}").json()
                if state["status"] in {"done", "failed"}:
                    return state
                time.sleep(.1)
            raise AssertionError("批次超时")

        state = finished()
        assert state["outputs"]["pain"]["status"] == "failed", state
        assert sum(o["status"] == "done" for o in state["outputs"].values()) == 4, state
        price_path = root / "data" / "batches" / batch_id / "price" / "edited.mp4"
        price_mtime = price_path.stat().st_mtime_ns
        batch_mix.render_plan = original
        assert client.post(endpoint, json=payload).status_code == 202
        state = finished()
        assert state["status"] == "done", state
        assert price_path.stat().st_mtime_ns == price_mtime, "重试不应重渲染已成功结果"
        digests = set()
        for hook in state["outputs"]:
            assert client.get(f"/batches/{batch_id}/outputs/{hook}").status_code == 409, "未复核的成片不可正式出库"
            assert client.get(f"/batches/{batch_id}/outputs/{hook}/preview").status_code == 200
            review = {"caption_text": "not_applicable", "av_sync": "pass", "caption_dwell": "not_applicable",
                      "claims": "fail", "reviewer": "测试验收者", "notes": "无字幕合成素材，字幕项不适用；模拟卖点不通过"}
            review_url = f"/batches/{batch_id}/outputs/{hook}/review"
            assert client.post(review_url, json=review).json()["release_status"] == "blocked"
            assert client.get(f"/batches/{batch_id}/outputs/{hook}").status_code == 409
            review.update(claims="pass", notes="无字幕合成素材；仅技术测试，非商业宣传；人工检查声音与镜头")
            assert client.post(review_url, json=review).json()["release_status"] == "approved"
            download = client.get(f"/batches/{batch_id}/outputs/{hook}")
            assert download.status_code == 200
            output = root / f"{hook}.mp4"
            output.write_bytes(download.content)
            info = batch_mix.probe(output)
            assert (info["width"], info["height"]) == (720, 720), info
            assert abs(info["duration"] - 2) < .15, info
            assert info["has_audio"]
            digests.add(hashlib.sha256(download.content).hexdigest())
        assert len(digests) == 5, "应生成五个真实不同的成片"
        assert client.post(endpoint, json=payload).json()["status"] == "done"
        assert price_path.stat().st_mtime_ns == price_mtime
        assert len(client.get(f"/batches/{batch_id}").json()["render_attempts"]) == 6
        event = {"event_id": "edit-1", "hook": "price", "action": "caption_edit"}
        assert client.post(f"/batches/{batch_id}/edit-events", json=event).status_code == 200
        assert client.post(f"/batches/{batch_id}/edit-events", json=event).status_code == 200
        assert client.post(f"/batches/{batch_id}/edit-events", json={**event, "action": "clip_delete"}).status_code == 409
        for hook in state["outputs"]:
            assert client.post(f"/batches/{batch_id}/outputs/{hook}/feedback", json={"usable": True}).status_code == 200
        report = client.get("/batches/reports/product").json()
        assert report["directly_usable_rate"] == .8 and report["average_edit_events_per_evaluated_output"] == .2, report
        assert report["observed_edit_events"]["caption_edit"] == 1
        assert report["seven_day"]["repeat_rate"] is None, "七日未满不可当成留存失败"
        empty = summarize([])
        assert empty["directly_usable_rate"] is None
        pending = summarize([{"metrics_opt_in": True, "outputs": {
            "scene": {"status": "done", "release_status": "pending_review", "product_feedback": {"usable": True}}}}])
        assert pending["directly_usable_rate"] == 0 and pending["rework_rate"] == 0
        assert pending["usable_feedback_but_pending_approval"] == 1
        cohort = [{"metrics_opt_in": True, "client_id": "u1", "confirmed_at": t, "outputs": {}}
                  for t in ["2026-11-01T00:00:00+00:00", "2026-11-03T00:00:00+00:00"]]
        assert summarize(cohort, datetime(2026, 12, 1, tzinfo=timezone.utc))["seven_day"]["average_additional_batches"] == 1
        restored = FastAPI()
        restored.include_router(batch_mix.make_batch_router(app.DATA, app.MAX_UPLOAD_BYTES))
        assert TestClient(restored).get(f"/batches/{batch_id}").json()["status"] == "done"
        assert len(TestClient(restored).get(f"/batches/{batch_id}").json()["outputs"]["scene"]["reviews"]) == 2
        assert not batch_mix.output_checks(root / "video.mp4", {"clips": [{"duration": 4}]}, {"ratio": "1:1", "duration_max_sec": 5})["passed"], "错误画幅必须拦截"
        # 纯图片也必须能出片，不依赖一段口播主视频。
        with (root / "image.png").open("rb") as image:
            response = client.post("/batches", files=[("files", ("i.png", image))])
        batch_id = response.json()["id"]
        endpoint = f"/batches/{batch_id}/render"
        assert client.post(f"/batches/{batch_id}/materials/m1/diagnosis", json=assessment).status_code == 200
        response = client.post(endpoint, json={"confirmed": True, "rights": rights, "plans": [
            {"hook": "scene", "clips": [{"material_id": "m1", "duration": 1}]}]})
        assert response.status_code == 202, response.text
        assert finished()["status"] == "done"
        assert client.post(f"/batches/{batch_id}/edit-events", json={"event_id": "e", "hook": "scene", "action": "clip_delete"}).status_code == 403
        # Vlog：先预览故事方向及顺序，确认后共用真实混剪与质量闸门。
        with (root / "video.mp4").open("rb") as video, (root / "image.png").open("rb") as image:
            response = client.post("/batches", files=[("files", ("v.mp4", video)), ("files", ("i.png", image))])
        batch_id = response.json()["id"]
        assert response.json()["materials"][0]["metadata_time_candidate"] is None
        for material_id in ("m1", "m2"):
            client.post(f"/batches/{batch_id}/materials/{material_id}/diagnosis", json=assessment).raise_for_status()
        story = {"kind": "owner", "direction": "用户标记的早晚片段，检验时间排序",
                 "nodes": [
                     {"label": "晚间片段", "evidence": "用户核对示例", "shots": [
                         {"material_id": "m1", "duration": 1, "highlight": True,
                          "captured_at": "2026-12-01T18:00:00+08:00", "anchor_evidence": "用户确认"}]},
                     {"label": "早间片段", "evidence": "用户核对示例", "shots": [
                         {"material_id": "m2", "duration": 1, "captured_at": "2026-12-01T08:00:00+08:00", "anchor_evidence": "用户确认"}]}]}
        draft_url = f"/batches/{batch_id}/vlog-draft"
        timeline = client.post(draft_url, json=story).json()
        assert timeline["scenes"][0]["material_id"] == "m2", timeline
        assert timeline["order_basis"] == "user_confirmed_capture_time"
        emotion = client.post(draft_url, json={**story, "kind": "reflect"}).json()
        assert emotion["scenes"][0]["material_id"] == "m1"
        story["nodes"][0]["shots"][0]["captured_at"] = None
        unknown = client.post(draft_url, json=story).json()
        assert unknown["order_basis"] == "user_order" and unknown["scenes"][0]["material_id"] == "m1"
        assert any("未知拍摄时间" in w for w in unknown["warnings"])
        endpoint = f"/batches/{batch_id}/render"
        assert client.post(endpoint, json=unknown["render_request"]).status_code == 422
        request = unknown["render_request"]
        request["confirmed"] = True
        request["rights"] = rights
        request["plans"][0]["clips"][0]["duration"] = .5
        assert client.post(endpoint, json=request).status_code == 422, "不可绕过叙事方案修改镜头"
        request["plans"][0]["clips"][0]["duration"] = 1
        assert client.post(endpoint, json=request).status_code == 202
        assert finished()["outputs"]["vlog"]["quality"]["passed"]
        assert client.get(f"/batches/{batch_id}/outputs/vlog/preview").status_code == 200
        assert client.post(endpoint, json=request).json()["status"] == "done"
        print("通过：未诊断/C级拦截、成片验收前禁出库、卖点未过禁出库、错误画幅检查、复核留痕恢复；五条成片/重试/幂等/纯图片回归通过")
        print("Vlog通过：已知时间排序/高光不越时、未知时间回退提示、情绪线自定义顺序、确认前拦截、方案一致性、真实渲染与确认复用")
        print("产品层通过：权利确认拦截、自愿反馈、事件去重/冲突、真实修改率分母、无样本/七日未满空值、重复使用口径、渲染尝试计数")


if __name__ == "__main__":
    main()
