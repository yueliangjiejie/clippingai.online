#!/usr/bin/env python3
"""验证 API 上传、任务状态和 FFmpeg 导出，不调用外部 AI 服务。"""
import json
import sys
import time
import os
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
_temporary = tempfile.TemporaryDirectory(prefix="legacy-quickcut-")
os.environ['AI_CUT_DATA_DIR'] = _temporary.name
import app
from scripts.subtitle import reflow
from scripts.cut import keep_segments
from scripts.mark import pad


def main() -> None:
    # 重叠删除区间只扣一次；删掉字幕中间时间段后文字也应按估算比例裁掉。
    assert keep_segments(10, [{"start": 2, "end": 5}, {"start": 4, "end": 7}]) == [(0.0, 2.0), (7.0, 10)]
    assert pad([{"start": 2, "end": 4, "category": "filler", "confidence": .9}])[0] == {
        "start": 2.1, "end": 3.9, "category": "filler", "confidence": .9, "reason": ""
    }
    rows = reflow([(0, "abcdefghij"), (10, "klmnopqrst")], [{"start": 4, "end": 6}])
    assert "abcd" in "".join(row[2] for row in rows)
    assert "ef" not in "".join(row[2] for row in rows)
    assert "ghij" in "".join(row[2] for row in rows)
    client = TestClient(app.app)
    transcript = (app.ROOT / "sample" / "transcript.txt").read_text(encoding="utf-8")
    with (app.ROOT / "sample" / "sample_raw.mp4").open("rb") as video:
        response = client.post(
            "/jobs",
            files={"video": ("smoke.mp4", video, "video/mp4")},
            data={"transcript": transcript, "dry_run": "true", "rights": json.dumps({
                "material_rights": True, "portrait_rights": "not_applicable", "music_rights": "authorized",
                "evidence_note": "合成样例测试"})},
        )
    response.raise_for_status()
    job_id = response.json()["id"]
    for _ in range(600):
        job = client.get(f"/jobs/{job_id}").json()
        if job["status"] in ("done", "failed"):
            break
        time.sleep(0.1)
    if job["status"] != "done":
        raise RuntimeError(json.dumps(job, ensure_ascii=False))
    srt = (app.DATA / job_id / "subtitles.srt").read_text(encoding="utf-8")
    if "00:00:00,000" not in srt or "大家好" not in srt:
        raise AssertionError("字幕 SRT 未生成")
    assert client.get(f"/jobs/{job_id}/subtitles").status_code == 200
    assert client.get(f"/jobs/{job_id}/download").status_code == 409
    client.post(f"/jobs/{job_id}/review", json={"caption_text":"not_applicable","av_sync":"pass",
        "caption_dwell":"not_applicable","claims":"pass","reviewer":"技术测试","notes":"无字幕烧录，合成样例技术验收"}).raise_for_status()
    result = client.get(f"/jobs/{job_id}/download")
    result.raise_for_status()
    print(f"通过：任务 {job_id} 完成，下载 {len(result.content)} 字节")


if __name__ == "__main__":
    try:
        main()
    finally:
        _temporary.cleanup()
