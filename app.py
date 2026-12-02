#!/usr/bin/env python3
"""本地创作工作台：实际识别、可撤销决策、FFmpeg导出和人工出库。"""
from __future__ import annotations
import copy
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field
from media_tools import FFMPEG
from batch_mix import make_batch_router, probe, RightsConfirmation, OutputReview
from processing_api import make_processing_router
from scripts.cut import keep_segments
from scripts.subtitle import parse_transcript
from timeline import validate_cuts, local_suggestions, remap_cues, write_srt
import asr_engine
from template_packaging import Packaging, apply_packaging, remapped_captions, template_catalog
from access_control import COOKIE, authenticate, require_access, settings
from clipper_service import ClipPresentation, render_clip, suggest as suggest_short_clips, write_clip_srt, write_clip_ass
from object_storage import get_storage
from web_login import make_login_router

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("AI_CUT_DATA_DIR", ROOT / "data")).resolve()
DATA.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = int(os.environ.get("AI_CUT_MAX_UPLOAD_BYTES", 1024**3))
ALLOWED_EXTENSIONS = {".mp4", ".mov", ".m4v", ".mkv", ".webm"}
settings()  # 配置错误时拒绝启动，不能静默退回匿名模式。
get_storage()  # 显式启用 R2 时配置不完整必须拒绝启动。
access_guard = require_access(DATA, recover_clip=lambda owner, job_id: recover_short_clip(owner, job_id))
app = FastAPI(title="AI剪辑工作台（本地验证）", version="0.4.0", dependencies=[Depends(access_guard)])


@app.middleware("http")
async def access_before_upload(request: Request, call_next):
    try:
        access_guard(request)  # 在 multipart 解析/落盘之前验证身份。
    except HTTPException as exc:
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code,
                            headers={**(exc.headers or {}), "Cache-Control": "no-store"})
    response = await call_next(request)
    if request.url.path not in {"/", "/docs", "/redoc", "/openapi.json"}:
        response.headers["Cache-Control"] = "no-store"
    return response


@app.post("/auth/session")
def web_session(request: Request):
    principal = authenticate(request)
    response = JSONResponse({"user_id": principal})
    if settings()[0] == "token":
        if not request.headers.get("authorization", "").startswith("Bearer "):
            raise HTTPException(401, "建立 Web 会话需由可信服务提供 Bearer 凭证")
        response.set_cookie(COOKIE, request.headers["authorization"][7:], httponly=True,
                            secure=os.environ.get("AI_CUT_COOKIE_SECURE", "true").lower() != "false",
                            samesite="strict", max_age=max(0, int(request.state.token_expires - time.time())))
    return response


@app.delete("/auth/session")
def clear_web_session():
    response = JSONResponse({"ok": True})
    response.delete_cookie(COOKIE)
    return response


app.include_router(make_login_router())
app.include_router(make_batch_router(DATA, MAX_UPLOAD_BYTES))
app.include_router(make_processing_router(DATA, MAX_UPLOAD_BYTES))
_lock = threading.RLock()
_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="quick-cut")
_active = set()


def now(): return datetime.now(timezone.utc).isoformat()


def folder(job_id):
    if not re.fullmatch(r"[a-f0-9]{32}", job_id):
        raise HTTPException(404, "任务不存在")
    return DATA / job_id


def read(job_id):
    try:
        job = json.loads((folder(job_id) / "job.json").read_text())
    except FileNotFoundError:
        raise HTTPException(404, "任务不存在")
    if job["status"] in {"queued", "analyzing", "rendering"} and job_id not in _active:
        job["status"] = "interrupted"
    return job


def save(job):
    job["updated_at"] = now()
    path = folder(job["id"]) / "job.json"
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(job, ensure_ascii=False, indent=2))
    pending.replace(path)
    if job.get("workflow") == "short_clips" and job.get("object_storage"):
        storage = short_clip_storage(job)
        storage.save_job(job)


def recover_short_clip(owner, job_id):
    storage = get_storage()
    if not storage:
        return None
    with _lock:
        path = folder(job_id) / "job.json"
        if path.exists():
            return json.loads(path.read_text())
        job = storage.load_job(owner, job_id)
        if job is None:
            return None
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(job, ensure_ascii=False))
        return job


def restore_short_clip_inputs(job):
    storage = short_clip_storage(job)
    for name in (job["filename"], "source_transcript.json"):
        path = folder(job["id"]) / name
        if path.exists():
            continue
        if not storage:
            raise ValueError("缺少处理素材，请重新上传")
        storage.restore_file(job["owner_id"], job["id"], name, path)


def update(job_id, **values):
    with _lock:
        job = read(job_id)
        job.update(values)
        save(job)


def execute(job_id, operation):
    try:
        operation(job_id)
    except Exception as exc:
        detail = getattr(exc, "stderr", "") or ""
        if isinstance(detail, bytes): detail = detail.decode(errors="replace")
        update(job_id, status="failed", error=str(exc)[:1000], detail=detail[-3000:])
    finally:
        with _lock: _active.discard(job_id)


def enqueue(job_id, operation):
    _active.add(job_id)
    _pool.submit(execute, job_id, operation)


def analyze(job_id):
    job = read(job_id)
    directory = folder(job_id)
    source = directory / job["filename"]
    update(job_id, status="analyzing", progress=10, message="检查素材并本地识别语音")
    info = probe(source)
    if not info["has_audio"]: raise ValueError("视频没有音轨，不能识别口播")
    if job["transcript"].strip():
        text_path = directory / "provided.txt"
        text_path.write_text(job["transcript"])
        lines = parse_transcript(str(text_path))
        if not lines or any(s < 0 or s >= info["duration"] for s, _ in lines) or any(a[0] >= b[0] for a, b in zip(lines, lines[1:])):
            raise ValueError("手工转写时间必须递增并位于视频内")
        transcript = {"source": "manual", "precision": "segment_estimate", "segments": [
            {"start": s, "end": lines[i+1][0] if i+1 < len(lines) else info["duration"], "text": text, "words": []}
            for i, (s, text) in enumerate(lines)]}
        cached = False
    else:
        transcript, cached = asr_engine.transcribe(source, DATA / "cache/asr", job["language"])
    (directory / "source_transcript.json").write_text(json.dumps(transcript, ensure_ascii=False, indent=2))
    update(job_id, progress=40, message="生成候选（需人工确认）", asr_source=transcript["source"],
           timing_precision=transcript["precision"], asr_cache_hit=cached, source_info=info)
    if job["dry_run"] or job["mode"] == "caption":
        cuts, provider = [], "none"
    elif job["suggestion_provider"] in {"deepseek","local_semantic"}:
        from semantic_edit import analyze as semantic_analyze
        result = semantic_analyze(transcript,info["duration"],DATA/"cache/semantic",job["suggestion_provider"])
        cuts, provider = result["cuts"], job["suggestion_provider"]
        update(job_id,semantic_report=result)
    else:
        cuts, provider = local_suggestions(transcript, info["duration"]), "local_rules"
    (directory / "subtitles.srt").write_text("")
    write_srt(directory / "subtitles.srt", remap_cues(transcript, [], info["duration"]))
    update(job_id, status="review", progress=50, message="识别完成，请试听、纠字并确认删除建议", cuts=cuts, suggestion_source=provider,
           prompt_version=result["version"] if provider in {"deepseek","local_semantic"} else "conservative-local-rules-v1")
    if job["dry_run"]:
        update(job_id, decision={"cuts": [], "word_edits": {}}, decision_hash="dry-run")
        render(job_id)


def render(job_id):
    job = read(job_id)
    directory = folder(job_id)
    transcript = json.loads((directory / "source_transcript.json").read_text())
    words = [w for s in transcript["segments"] for w in s.get("words", [])]
    for key, value in job["decision"].get("word_edits", {}).items(): words[int(key)]["text"] = value
    cuts = job["decision"]["cuts"]
    srt = directory / "subtitles.srt"
    write_srt(srt, remap_cues(transcript, cuts, job["source_info"]["duration"]))
    (directory / "cuts.json").write_text(json.dumps(cuts, ensure_ascii=False))
    update(job_id, status="rendering", progress=60, message="渲染真实视频与口播字幕", release_status="pending_review", quality_reviews=[])
    pending = directory / "pending.mp4"
    cmd = [sys.executable, str(ROOT / "scripts/cut.py"), str(directory / job["filename"]), str(directory / "cuts.json"), str(pending)]
    packaging = job['decision'].get('packaging')
    if not packaging and job["burn_subtitles"] and srt.stat().st_size: cmd.append(str(srt))
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    if packaging:
        from batch_mix import run
        config = Packaging.model_validate(packaging)
        kept = keep_segments(job['source_info']['duration'],cuts)
        boundaries,total = [],0
        for start,end in kept[:-1]:
            total += end-start; boundaries.append(total)
        packaged = directory/'packaged.mp4'
        manifest = apply_packaging(pending,packaged,config,remapped_captions(transcript,cuts,job['source_info']['duration']),
                                    boundaries,probe(pending),FFMPEG,run,
                                    directory/job['music']['filename'] if job.get('music') else None)
        packaged.replace(pending)
        update(job_id,packaging_report=manifest)
    measured = probe(pending)
    expected = sum(e-s for s,e in keep_segments(job["source_info"]["duration"], cuts))
    checks = {"duration": abs(measured["duration"]-expected) < .2, "audio": measured["has_audio"],
              "dimensions": (measured["width"], measured["height"]) == (job["source_info"]["width"], job["source_info"]["height"])}
    subprocess.run([FFMPEG, "-v", "error", "-xerror", "-i", str(pending), "-f", "null", "-"], check=True, capture_output=True)
    pending.replace(directory / "edited.mp4")
    update(job_id, status="done", progress=100, message="成片已生成，请完成出库检查", quality={"checks": checks, "passed": all(checks.values()), "measured": measured},
           release_status="pending_review" if all(checks.values()) else "blocked", output_size=(directory/"edited.mp4").stat().st_size)


class ReviewRequest(BaseModel):
    cuts: list[dict] = Field(max_length=300)
    word_edits: dict[int, str] = Field(default_factory=dict)
    packaging: Packaging | None = None


@app.get("/")
def index():
    if os.environ.get("AI_CUT_PUBLIC_ORIGIN"):
        return HTMLResponse((ROOT / "web/index.html").read_text().replace("本地验证版", "内测版"))
    return FileResponse(ROOT / "web/index.html")


@app.get("/health")
def health():
    from semantic_edit import available as semantic_available
    from temporal_video import available as temporal_available
    return {"ok": True, "deepseek_configured": bool(os.environ.get("DEEPSEEK_API_KEY")), "asr_available": asr_engine.available(),
            "ffmpeg_available": Path(FFMPEG).exists(), "local_only": not bool(os.environ.get("AI_CUT_PUBLIC_ORIGIN")),
            "active_jobs": len(_active),
            "local_semantic_available":semantic_available(),"temporal_denoise_available":temporal_available(),
            "short_clip_ai_available":bool(os.environ.get("DEEPSEEK_API_KEY"))}


@app.get('/templates')
def templates(): return template_catalog()


@app.post("/jobs", status_code=202)
async def create_job(request: Request, video: UploadFile = File(...), transcript: str = Form(""), dry_run: bool = Form(False),
                     burn_subtitles: bool = Form(False), mode: Literal["quick_cut", "caption"] = Form("quick_cut"),
                     suggestion_provider: Literal["local_rules", "deepseek", "local_semantic"] = Form("local_rules"),
                     language: Literal["zh", "en"] = Form("zh"), rights: str = Form(...),
                     allow_experimental_semantic: bool = Form(False)):
    try: rights_data = RightsConfirmation.model_validate_json(rights).model_dump()
    except ValueError: raise HTTPException(422, "请确认素材、肖像和音乐权利，并注明依据")
    ext = Path(video.filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS: raise HTTPException(415, "请选择 mp4/mov/m4v/mkv/webm")
    if suggestion_provider == "deepseek" and not os.environ.get("DEEPSEEK_API_KEY"):
        raise HTTPException(422, "尚未配置 DeepSeek，可使用本地规则（无语义判断）")
    if suggestion_provider == "local_semantic":
        if not allow_experimental_semantic:
            raise HTTPException(422,'本地语义模型评测未过，仅实验联调可显式设置 allow_experimental_semantic=true；正式路径请用规则+人工审核')
        from semantic_edit import available
        if not available(): raise HTTPException(422,"请先安装高级依赖和本地Qwen语义模型")
    job_id = uuid.uuid4().hex
    directory = folder(job_id)
    directory.mkdir()
    try:
        size = 0
        with (directory / f"source{ext}").open("wb") as dest:
            while chunk := await video.read(1024*1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES: raise HTTPException(413, "素材超过上传限制")
                dest.write(chunk)
        if not size: raise HTTPException(422, "文件为空")
        job = {"id": job_id, "owner_id": authenticate(request), "filename": f"source{ext}", "status": "queued", "progress": 0, "created_at": now(),
               "transcript": transcript, "dry_run": dry_run, "burn_subtitles": burn_subtitles, "rights": rights_data,
               "mode": mode, "suggestion_provider": suggestion_provider, "language": language, "history": []}
        with _lock:
            save(job)
            enqueue(job_id, analyze)
    except Exception:
        import shutil
        shutil.rmtree(directory, ignore_errors=True)
        raise
    finally: await video.close()
    return {"id": job_id, "status": "queued", "status_url": f"/jobs/{job_id}"}


def analyze_short_clips(job_id):
    directory = folder(job_id)
    job = read(job_id)
    source = directory / job["filename"]
    if not source.exists():
        storage = short_clip_storage(job)
        if not storage:
            raise ValueError("源视频缺失，请重新上传")
        storage.restore_file(job["owner_id"], job_id, job["filename"], source)
    update(job_id, status="analyzing", progress=10, message="检查视频并识别语音")
    info = probe(source)
    if not info["has_audio"]:
        raise ValueError("视频没有音轨，暂时无法生成语音切片")
    storage = get_storage()
    if storage and not job.get("object_storage"):
        update(job_id, progress=15, message="正在保存源视频到私有存储")
        storage.upload(job["owner_id"], job_id, source)
        update(job_id, object_storage={"backend": "r2", "bucket": storage.bucket})
    transcript, cached = asr_engine.transcribe(source, DATA / "cache/asr", job["language"])
    (directory / "source_transcript.json").write_text(json.dumps(transcript, ensure_ascii=False, indent=2))
    if storage:
        storage.upload(job["owner_id"], job_id, directory / "source_transcript.json")
    update(job_id, progress=55, message="按语义边界挑选短片候选")
    candidates, provider = suggest_short_clips(transcript)
    update(job_id, status="review", progress=100, message="候选已就绪，请预览并选择要导出的短片",
           source_info=info, asr_cache_hit=cached, timing_precision=transcript["precision"],
           candidates=candidates, candidate_provider=provider, selected_clip_ids=[])


def render_short_clips(job_id):
    directory = folder(job_id)
    job = read(job_id)
    storage = short_clip_storage(job)
    restore_short_clip_inputs(job)
    presentation = ClipPresentation.model_validate(job.get("presentation", {}))
    update(job_id, status="rendering", progress=60, message="正在生成竖屏字幕短片")
    transcript = json.loads((directory / "source_transcript.json").read_text())
    candidates = {item["id"]: item for item in job["candidates"]}
    results = []
    for index, clip_id in enumerate(job["selected_clip_ids"], 1):
        item = candidates[clip_id]
        stem = f"short-{index:02d}"
        srt = directory / f"{stem}.srt"
        ass = directory / f"{stem}.ass"
        output = directory / f"{stem}.mp4"
        write_clip_srt(srt, transcript, item["start"], item["end"])
        report = write_clip_ass(ass, transcript, item["start"], item["end"], presentation)
        render_clip(directory / job["filename"], output, ass, item["start"], item["end"], presentation.framing)
        measured = probe(output)
        if not measured["has_audio"] or (measured["width"], measured["height"]) != (720, 1280):
            raise ValueError(f"第 {index} 条短片未通过音轨或 9:16 画幅检查")
        if storage:
            storage.upload(job["owner_id"], job_id, output)
            storage.upload(job["owner_id"], job_id, srt)
        results.append({"id": clip_id, "filename": output.name, "duration": measured["duration"],
                        "width": measured["width"], "height": measured["height"],
                        "source_start": item["start"], "source_end": item["end"],
                        "caption_report": report})
        update(job_id, progress=60 + int(35 * index / len(job["selected_clip_ids"])),
               message=f"已生成 {index}/{len(job['selected_clip_ids'])} 条短片")
    bundle = directory / "clippingai-bundle.zip"
    with zipfile.ZipFile(bundle, "w", compression=zipfile.ZIP_STORED) as archive:
        for result in results:
            path = directory / result["filename"]
            archive.write(path, path.name)
            archive.write(path.with_suffix(".srt"), path.with_suffix(".srt").name)
        archive.writestr("manifest.json", json.dumps({"clips": results,
                            "presentation": presentation.model_dump()}, ensure_ascii=False, indent=2))
    if storage:
        storage.upload(job["owner_id"], job_id, bundle)
    update(job_id, status="done", progress=100, message="短片已生成，请逐条预览检查",
           clip_outputs=results, bundle_filename=bundle.name)


class ShortClipRenderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidate_ids: list[str] = Field(min_length=1, max_length=5)
    presentation: ClipPresentation = Field(default_factory=ClipPresentation)


def short_clip_storage(job):
    record = job.get("object_storage")
    if not record:
        return None
    storage = get_storage()
    if not storage or record != {"backend": "r2", "bucket": storage.bucket}:
        raise HTTPException(503, "此任务使用的私有存储尚未配置")
    return storage


def short_clip_response(job, filename, *, attachment=False):
    storage = short_clip_storage(job)
    if storage:
        # The existing access guard checks ownership before a signed URL is issued.
        url = storage.download_url(job["owner_id"], job["id"], filename, attachment=attachment)
        return RedirectResponse(url, status_code=307, headers={"Referrer-Policy": "no-referrer"})
    media_type = "application/zip" if filename.endswith(".zip") else "video/mp4"
    return FileResponse(folder(job["id"]) / filename, media_type=media_type,
                        filename=f"clippingai-{filename}" if attachment else None)


@app.post("/clips", status_code=202)
async def create_short_clip_job(request: Request, video: UploadFile = File(...),
                                language: Literal["zh", "en"] = Form("zh"), rights: str = Form(...)):
    try:
        rights_data = RightsConfirmation.model_validate_json(rights).model_dump()
    except ValueError:
        raise HTTPException(422, "请确认视频、肖像及音轨的处理权利")
    ext = Path(video.filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(415, "请选择 mp4/mov/m4v/mkv/webm")
    job_id = uuid.uuid4().hex
    directory = folder(job_id)
    directory.mkdir()
    try:
        size = 0
        with (directory / f"source{ext}").open("wb") as destination:
            while chunk := await video.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(413, "素材超过上传限制")
                destination.write(chunk)
        if not size:
            raise HTTPException(422, "文件为空")
        job = {"id": job_id, "workflow": "short_clips", "owner_id": authenticate(request),
               "filename": f"source{ext}", "status": "queued", "progress": 0, "created_at": now(),
               "language": language, "rights": rights_data, "selected_clip_ids": [], "operation": "analyze"}
        storage = get_storage()
        if storage:
            await run_in_threadpool(storage.upload, job["owner_id"], job_id, directory / job["filename"])
            job["object_storage"] = {"backend": "r2", "bucket": storage.bucket}
        with _lock:
            save(job)
            enqueue(job_id, analyze_short_clips)
    except Exception:
        import shutil
        shutil.rmtree(directory, ignore_errors=True)
        raise
    finally:
        await video.close()
    return {"id": job_id, "status": "queued", "status_url": f"/clips/{job_id}"}


@app.get("/clips/{job_id}")
def get_short_clip_job(job_id: str):
    with _lock:
        job = read(job_id)
        if job.get("workflow") != "short_clips":
            raise HTTPException(404, "任务不存在")
        return {k: v for k, v in job.items() if k not in {"rights"}}


@app.post("/clips/{job_id}/render", status_code=202)
def render_selected_short_clips(job_id: str, request: ShortClipRenderRequest):
    with _lock:
        job = read(job_id)
        if job.get("workflow") != "short_clips" or job["status"] not in {"review", "done", "failed"} or not job.get("candidates"):
            raise HTTPException(409, "请等候选生成完成后再导出")
        available = {item["id"] for item in job.get("candidates", [])}
        if len(set(request.candidate_ids)) != len(request.candidate_ids) or not set(request.candidate_ids) <= available:
            raise HTTPException(422, "只能选择候选清单中的不同短片")
        if job_id in _active:
            raise HTTPException(409, "任务处理中，请稍后再操作")
        job["selected_clip_ids"] = request.candidate_ids
        job["presentation"] = request.presentation.model_dump()
        job["clip_outputs"] = []
        job.pop("bundle_filename", None)
        job["status"] = "queued"
        job["operation"] = "render"
        job["progress"] = 55
        job["message"] = "准备生成所选短片"
        save(job)
        enqueue(job_id, render_short_clips)
        return get_short_clip_job(job_id)


@app.get("/clips/{job_id}/source")
def short_clip_source(job_id: str):
    job = read(job_id)
    if job.get("workflow") != "short_clips":
        raise HTTPException(404, "任务不存在")
    return short_clip_response(job, job["filename"])


@app.post("/clips/{job_id}/retry", status_code=202)
def retry_short_clip(job_id: str):
    with _lock:
        job = read(job_id)
        if job.get("workflow") != "short_clips" or job["status"] not in {"failed", "interrupted"} or job_id in _active:
            raise HTTPException(409, "只能重试失败或中断的切片任务")
        operation = render_short_clips if job.get("operation") == "render" else analyze_short_clips
        job.update(status="queued", progress=0, error="", detail="", message="准备恢复任务")
        save(job)
        enqueue(job_id, operation)
        return {"id": job_id, "status": "queued"}


@app.get("/clips/{job_id}/bundle")
def download_short_clip_bundle(job_id: str):
    job = read(job_id)
    if job.get("workflow") != "short_clips" or job["status"] != "done" or not job.get("bundle_filename"):
        raise HTTPException(404, "批量成片尚未就绪")
    return short_clip_response(job, job["bundle_filename"], attachment=True)


@app.get("/clips/{job_id}/media/{clip_id}")
def short_clip_media(job_id: str, clip_id: str):
    job = read(job_id)
    output = next((item for item in job.get("clip_outputs", []) if item["id"] == clip_id), None)
    if job.get("workflow") != "short_clips" or job["status"] != "done" or not output:
        raise HTTPException(404, "短片不存在")
    return short_clip_response(job, output["filename"])


@app.get("/clips/{job_id}/download/{clip_id}")
def download_short_clip(job_id: str, clip_id: str):
    job = read(job_id)
    output = next((item for item in job.get("clip_outputs", []) if item["id"] == clip_id), None)
    if job.get("workflow") != "short_clips" or job["status"] != "done" or not output:
        raise HTTPException(404, "短片不存在")
    return short_clip_response(job, output["filename"], attachment=True)


@app.get("/jobs/{job_id}")
def get_job(job_id: str):
    with _lock:
        job = read(job_id)
        return {k:v for k,v in job.items() if k not in {"transcript", "rights"}}


@app.get("/jobs/{job_id}/transcript")
def transcript_file(job_id: str):
    path = folder(job_id) / "source_transcript.json"
    if not path.exists(): raise HTTPException(409, "识别尚未完成")
    return json.loads(path.read_text())


@app.post("/jobs/{job_id}/render", status_code=202)
def confirm(job_id: str, request: ReviewRequest):
    with _lock:
        job = read(job_id)
        if not (folder(job_id)/"source_transcript.json").exists(): raise HTTPException(409, "尚未识别完成")
        try:
            cuts = validate_cuts(request.cuts, job["source_info"]["duration"])
            transcript = json.loads((folder(job_id)/"source_transcript.json").read_text())
            count = sum(len(s.get("words", [])) for s in transcript["segments"])
            if any(i < 0 or i >= count or not text.strip() or len(text) > 80 for i,text in request.word_edits.items()):
                raise ValueError("字词修改索引或内容无效")
        except (ValueError, KeyError, TypeError) as exc: raise HTTPException(422, str(exc))
        if request.packaging and request.packaging.music_material_id:
            raise HTTPException(422,'单视频配乐请使用本任务的独立配乐上传接口')
        decision = {"cuts": cuts, "word_edits": request.word_edits}
        if request.packaging:
            decision['packaging'] = request.packaging.model_dump()
        fingerprint = hashlib.sha256(json.dumps(decision, sort_keys=True).encode()).hexdigest()
        if job.get("decision_hash") == fingerprint and job["status"] in {"queued", "rendering", "done"}: return get_job(job_id)
        if job_id in _active: raise HTTPException(409, "任务处理中，请稍后再修改")
        job["history"].append({"decision": copy.deepcopy(decision), "time": now()})
        job.update(decision=decision, decision_hash=fingerprint, status="queued", release_status="pending_review")
        save(job)
        enqueue(job_id, render)
        return get_job(job_id)


@app.post('/jobs/{job_id}/music',status_code=201)
def upload_music(job_id:str,file:UploadFile=File(...),rights_confirmed:bool=Form(False),rights_note:str=Form(...,min_length=1,max_length=1000)):
    if not rights_confirmed or not rights_note.strip(): raise HTTPException(422,'请确认配乐处理授权并说明依据')
    ext = Path(file.filename or '').suffix.lower()
    if ext not in {'.mp3','.wav','.m4a','.aac','.flac','.ogg','.mp4','.mov'}: raise HTTPException(415,'请选择授权的音频或含音轨视频')
    directory = folder(job_id); temporary = directory/('music-upload-'+uuid.uuid4().hex+ext)
    try:
        with _lock:
            job = read(job_id)
            if job_id in _active or job['status']!='review' or job.get('decision'):
                raise HTTPException(409,'配乐须在首次确认渲染前上传；更换素材组合请创建新任务')
        size,digest = 0,hashlib.sha256()
        with temporary.open('wb') as destination:
            while chunk:=file.file.read(1024*1024):
                size += len(chunk)
                if size+(directory/job['filename']).stat().st_size > MAX_UPLOAD_BYTES: raise HTTPException(413,'素材与配乐总大小超过限制')
                digest.update(chunk); destination.write(chunk)
        if not size: raise HTTPException(422,'配乐为空')
        from batch_mix import PROBE,run
        info = json.loads(run([PROBE,'-v','error','-show_streams','-of','json',str(temporary)]))
        if not any(s['codec_type']=='audio' for s in info['streams']): raise HTTPException(422,'配乐文件没有音轨')
        with _lock:
            job = read(job_id)
            if job_id in _active or job.get('decision'): raise HTTPException(409,'任务已经开始渲染')
            if job.get('music'):
                if job['music']['sha256'] == digest.hexdigest(): return job['music']
                raise HTTPException(409,'配乐已绑定，请创建新任务更换')
            filename = 'music'+ext
            temporary.replace(directory/filename)
            job['music'] = {'filename':filename,'sha256':digest.hexdigest(),'rights_note':rights_note,'size_bytes':size}
            save(job)
            return job['music']
    except (ValueError,KeyError) as exc:
        raise HTTPException(422,'配乐无法解码：'+str(exc))
    finally:
        temporary.unlink(missing_ok=True);file.file.close()


@app.post("/jobs/{job_id}/retry", status_code=202)
def retry(job_id: str):
    with _lock:
        job = read(job_id)
        if job_id in _active: return get_job(job_id)
        if job["status"] not in {"failed", "interrupted"}: raise HTTPException(409, "只有失败或中断任务可重试")
        operation = render if job.get("decision") and (folder(job_id)/"source_transcript.json").exists() else analyze
        job.update(status="queued", error="", detail="")
        save(job)
        enqueue(job_id, operation)
        return get_job(job_id)


@app.post("/jobs/{job_id}/review")
def review(job_id: str, request: OutputReview):
    with _lock:
        job = read(job_id)
        if job["status"] != "done": raise HTTPException(409, "请先生成真实成片")
        approved = job["quality"]["passed"] and "fail" not in [request.caption_text, request.av_sync, request.caption_dwell, request.claims]
        job["release_status"] = "approved" if approved else "blocked"
        job.setdefault("quality_reviews", []).append({**request.model_dump(), "time": now(), "result": job["release_status"]})
        save(job)
        return get_job(job_id)


@app.get("/jobs/{job_id}/source")
def source(job_id: str):
    job = read(job_id)
    return FileResponse(folder(job_id)/job["filename"], media_type="video/mp4")


@app.get("/jobs/{job_id}/preview")
def preview(job_id: str):
    job = read(job_id)
    if job["status"] != "done": raise HTTPException(409, "成片尚未完成")
    return FileResponse(folder(job_id)/"edited.mp4", media_type="video/mp4")


@app.get("/jobs/{job_id}/download")
def download(job_id: str):
    job = read(job_id)
    if job["status"] != "done" or job.get("release_status") != "approved": raise HTTPException(409, "请先预览并通过出库检查")
    return FileResponse(folder(job_id)/"edited.mp4", media_type="video/mp4", filename=f"{job_id}.mp4")


@app.get("/jobs/{job_id}/subtitles")
def subtitles(job_id: str):
    path = folder(job_id)/"subtitles.srt"
    if not path.exists(): raise HTTPException(409, "字幕尚未生成")
    return FileResponse(path, media_type="application/x-subrip", filename=f"{job_id}.srt")
