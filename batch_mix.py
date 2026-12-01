"""按人工确认的镜头方案渲染真实混剪；不包含视觉识别或自动策划。"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from product_metrics import summarize
from talk_composite import CandidateRequest, TalkDraft, candidates, render_talk, validate_draft
from access_control import authenticate, belongs_to, require_access, settings
from template_packaging import Packaging, Caption, apply_packaging, remapped_captions, validate_captions

FF = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "ffmpeg"
PROBE = os.environ.get("FFPROBE_PATH") or shutil.which("ffprobe") or "ffprobe"
VIDEO = {".mp4", ".mov", ".m4v", ".mkv", ".webm"}
IMAGE = {".png", ".jpg", ".jpeg", ".webp"}


class UploadSession(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    expected_files: int = Field(ge=1, le=50)
    topic: str = Field(default="", max_length=2000)
    selling_points: str = Field(default="", max_length=10000)
    full_copy: str = Field(default="", max_length=50000)
    metrics_opt_in: bool = False
    client_id: str = Field(default="", max_length=100)


class Clip(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    material_id: str
    start: float = Field(default=0, ge=0)
    duration: float = Field(gt=0, le=120)


class Claim(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    evidence: str = Field(min_length=1, max_length=500, description="用户核实的来源或材料引用")


class Plan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    hook: Literal["price", "scene", "pain", "review", "promo", "vlog", "talk"]
    clips: list[Clip] = Field(min_length=1, max_length=50)
    claims: list[Claim] = Field(default_factory=list)
    vlog_draft_id: str | None = None
    talk_draft_id: str | None = None
    composition: TalkDraft | None = None


class StoryShot(Clip):
    captured_at: AwareDatetime | None = None
    anchor_evidence: str = Field(min_length=1, max_length=500, description="时间依据；不明则写明未知")
    highlight: bool = False


class StoryNode(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    label: str = Field(min_length=1, max_length=100)
    evidence: str = Field(min_length=1, max_length=500, description="用户查看素材后确认节点内容的依据")
    shots: list[StoryShot] = Field(min_length=1, max_length=2)


class StoryDraft(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    kind: Literal["owner", "travel", "reflect", "process"]
    direction: str = Field(min_length=1, max_length=500)
    nodes: list[StoryNode] = Field(min_length=1, max_length=20)
    ratio: Literal["9:16", "16:9", "1:1"] = "9:16"
    duration_max_sec: int = Field(default=60, ge=1, le=600)
    # 当前不支持音乐混合，显式选择保留原声，避免假装已应用 BGM。
    music: Literal["original_sound"] = "original_sound"


class RightsConfirmation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    material_rights: Literal[True]
    portrait_rights: Literal["authorized", "not_applicable"]
    music_rights: Literal["authorized", "not_applicable"]
    evidence_note: str = Field(min_length=1, max_length=1000)


class Confirm(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plans: list[Plan] = Field(min_length=1, max_length=5)
    ratio: Literal["9:16", "16:9", "1:1"] = "9:16"
    duration_max_sec: int = Field(default=60, ge=1, le=600)
    confirmed: bool = False
    rights: RightsConfirmation
    packaging: Packaging | None = None
    packaging_captions: dict[str,list[Caption]] = Field(default_factory=dict,max_length=5)


class EditEvent(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    event_id: str = Field(min_length=1, max_length=100)
    hook: Literal["price", "scene", "pain", "review", "promo", "vlog", "talk"]
    action: Literal["caption_edit", "clip_delete", "template_change", "bgm_change"]


class ProductFeedback(BaseModel):
    model_config = ConfigDict(extra="forbid")
    usable: bool


class MaterialDiagnosis(BaseModel):
    """由人检查，不能把媒体尺寸探测当成视觉质量识别。"""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    clarity: Literal["A", "B", "C"]
    exposure: Literal["A", "B", "C"]
    subject: Literal["A", "B", "C"]
    stability: Literal["A", "B", "C"]
    noise: Literal["A", "B", "C"]
    reviewer: str = Field(min_length=1, max_length=100)
    notes: str = Field(min_length=1, max_length=1000)


class OutputReview(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    caption_text: Literal["pass", "fail", "not_applicable"]
    av_sync: Literal["pass", "fail", "not_applicable"]
    caption_dwell: Literal["pass", "fail", "not_applicable"]
    claims: Literal["pass", "fail"]
    reviewer: str = Field(min_length=1, max_length=100)
    notes: str = Field(min_length=1, max_length=2000, description="注明核对依据；不适用时必须解释原因")


def output_checks(path: Path, plan: dict, request: dict) -> dict:
    info = probe(path)
    expected_size = {"9:16": (720, 1280), "16:9": (1280, 720), "1:1": (720, 720)}[request["ratio"]]
    expected_duration = sum(c["duration"] for c in plan["clips"])
    # 检查整条成片是否可解码；这不代表自动通过口型或字幕内容检查。
    run([FF, "-v", "error", "-xerror", "-i", str(path), "-f", "null", "-"])
    checks = {
        "dimensions": (info["width"], info["height"]) == expected_size,
        "duration": abs(info["duration"] - expected_duration) <= .15,
        "duration_limit": info["duration"] <= request["duration_max_sec"] + .05,
        "audio_stream": info["has_audio"],
    }
    return {"passed": all(checks.values()), "checks": checks, "measured": info,
            "expected_duration": expected_duration, "tolerance_seconds": .15,
            "scope": "媒体尺寸/时长/音轨/解码；口型、字幕与卖点需要人工复核"}


def run(args: list[str]) -> str:
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=1800)
    except subprocess.TimeoutExpired as exc:
        raise ValueError("媒体处理超时") from exc
    if result.returncode:
        raise ValueError(result.stderr[-1500:])
    return result.stdout


def probe(path: Path) -> dict:
    info = json.loads(run([PROBE, "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)]))
    visual = next((s for s in info["streams"] if s["codec_type"] == "video"), None)
    if not visual or visual.get("width", 0) <= 0 or visual.get("height", 0) <= 0:
        raise ValueError("素材没有可解码的画面")
    duration = float(info.get("format", {}).get("duration", 0))
    duration_source = "container"
    if not duration and path.suffix.lower() not in IMAGE:
        # MediaRecorder 的 WebM 常没有容器 duration，按实际视频包结束时间核实。
        packets = json.loads(run([PROBE, "-v", "error", "-select_streams", "v:0", "-show_packets",
                                 "-show_entries", "packet=pts_time,duration_time", "-of", "json", str(path)]))
        duration = max((float(p.get("pts_time", 0)) + float(p.get("duration_time", 0))
                        for p in packets.get("packets", []) if p.get("pts_time", "N/A") != "N/A"), default=0)
        duration_source = "video_packet_end"
    return {"width": visual["width"], "height": visual["height"],
            "duration": duration, "duration_source": duration_source,
            "metadata_time_candidate": visual.get("tags", {}).get("creation_time") or info.get("format", {}).get("tags", {}).get("creation_time"),
            "has_audio": any(s["codec_type"] == "audio" for s in info["streams"])}


def render_plan(folder: Path, materials: list, plan: dict, ratio: str) -> Path:
    """图片定时展示；视频/图片和声音规范化后真正拼接成一个 MP4。"""
    if plan["hook"] == "talk":
        return render_talk(folder, materials, plan["composition"], ratio, FF, run)
    width, height = {"9:16": (720, 1280), "16:9": (1280, 720), "1:1": (720, 720)}[ratio]
    work = folder / plan["hook"]
    work.mkdir(exist_ok=True)
    by_id = {m["id"]: m for m in materials}
    for index, clip in enumerate(plan["clips"]):
        material = by_id[clip["material_id"]]
        args = [FF, "-v", "error", "-y"]
        if material["kind"] == "image":
            args += ["-loop", "1", "-framerate", "30"]
        else:
            args += ["-ss", str(clip["start"])]
        args += ["-i", str(folder / material["filename"])]
        if material["kind"] == "image" or not material["has_audio"]:
            args += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
            audio = "1:a:0"
        else:
            audio = "0:a:0"
        args += ["-t", str(clip["duration"]), "-map", "0:v:0", "-map", audio,
                 "-vf", f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p",
                 "-af", "aresample=48000,apad", "-ar", "48000", "-ac", "2",
                 "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac",
                 str(work / f"part{index}.mp4")]
        run(args)
    manifest = work / "concat.txt"
    manifest.write_text("".join(f"file 'part{i}.mp4'\n" for i in range(len(plan["clips"]))), encoding="utf-8")
    # 统一重编码，避免分段 AAC padding 在拼接点产生累积时间误差。
    pending = work / "pending.mp4"
    run([FF, "-v", "error", "-y", "-f", "concat", "-safe", "1", "-i", str(manifest),
         "-t", str(sum(c["duration"] for c in plan["clips"])),
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac",
         "-movflags", "+faststart", str(pending)])
    output = work / "edited.mp4"
    pending.replace(output)
    return output


def make_batch_router(data: Path, max_bytes: int) -> APIRouter:
    router = APIRouter(prefix="/batches", tags=["真实多素材混剪（人工方案）"],
                       dependencies=[Depends(require_access(data))])
    root = data / "batches"
    root.mkdir(parents=True, exist_ok=True)
    mutex = threading.RLock()
    executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="batch-render")
    active: set[str] = set()

    def folder_for(batch_id: str) -> Path:
        if len(batch_id) != 32 or any(c not in "0123456789abcdef" for c in batch_id):
            raise HTTPException(404, "批次不存在")
        return root / batch_id

    def save(folder: Path, batch: dict):
        temporary = folder / "batch.tmp"
        temporary.write_text(json.dumps(batch, ensure_ascii=False, indent=2), encoding="utf-8")
        temporary.replace(folder / "batch.json")

    def load(batch_id: str) -> dict:
        folder = folder_for(batch_id)
        try:
            batch = json.loads((folder / "batch.json").read_text(encoding="utf-8"))
        except FileNotFoundError:
            raise HTTPException(404, "批次不存在")
        if batch["status"] in {"queued", "rendering"} and batch_id not in active:
            batch["status"] = "interrupted"
            save(folder, batch)
        return batch

    def ready(batch_id):
        batch = load(batch_id)
        if batch["status"] == "uploading":
            raise HTTPException(409, "请先上传全部素材并完成上传会话")
        return batch

    def metrics_identity(request, opt_in, client_id):
        if not opt_in:
            return ""
        if settings()[0] == "token":
            return authenticate(request)
        if not 1 <= len(client_id.strip()) <= 100:
            raise HTTPException(422, "加入本地反馈统计需提供稳定的匿名 client_id（1–100 字符）")
        return client_id.strip()

    @router.post("/sessions", status_code=201)
    def create_session(payload: UploadSession, request: Request):
        client_id = metrics_identity(request, payload.metrics_opt_in, payload.client_id)
        batch_id = uuid.uuid4().hex
        folder = folder_for(batch_id)
        folder.mkdir()
        batch = {"id": batch_id, "owner_id": authenticate(request), "status": "uploading",
                 "expected_files": payload.expected_files, "materials": [], "upload_records": {},
                 "metrics_opt_in": payload.metrics_opt_in, "client_id": client_id,
                 "brief": {k: getattr(payload, k) for k in ("topic", "selling_points", "full_copy")},
                 "outputs": {}, "analysis": "仅媒体属性检查；尚未进行画面角色识别或自动策划"}
        save(folder, batch)
        return batch

    @router.post("/{batch_id}/materials", status_code=201)
    def upload_material(batch_id: str, file: UploadFile = File(...),
                        upload_id: str = Form(..., min_length=1, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")):
        folder = folder_for(batch_id)
        ext = Path(file.filename or "").suffix.lower()
        temporary = folder / (".upload-" + uuid.uuid4().hex)
        try:
            if ext not in VIDEO | IMAGE:
                raise HTTPException(415, "仅接受视频和 png/jpg/webp 图片")
            temporary = temporary.with_name(temporary.name + ext)
            with mutex:
                batch = load(batch_id)
                if batch["status"] != "uploading" and upload_id not in batch.get("upload_records", {}):
                    raise HTTPException(409, "上传会话已关闭")
            digest, size = hashlib.sha256(), 0
            with temporary.open("wb") as dest:
                while chunk := file.file.read(1024 * 1024):
                    size += len(chunk)
                    if size > max_bytes:
                        raise HTTPException(413, "素材超过批次大小限制")
                    digest.update(chunk)
                    dest.write(chunk)
            if not size:
                raise HTTPException(422, "文件为空")
            content_hash = digest.hexdigest()

            def existing(batch):
                record = batch.get("upload_records", {}).get(upload_id)
                if record:
                    if record["sha256"] != content_hash:
                        raise HTTPException(409, "同一 upload_id 不可替换为不同文件")
                    return next(m for m in batch["materials"] if m["id"] == record["material_id"])

            with mutex:
                batch = load(batch_id)
                material = existing(batch)
                if material:
                    return {"material": material, "reused": True}
                cached = next((m for m in batch["materials"] if m["sha256"] == content_hash), None)
            keys = ("width", "height", "duration", "duration_source", "metadata_time_candidate", "has_audio")
            info = {k: cached[k] for k in keys} if cached else probe(temporary)
            if not cached:
                run([FF, "-v", "error", "-xerror", "-i", str(temporary), "-frames:v", "1", "-f", "null", "-"])
            if ext in VIDEO and info["duration"] <= 0:
                raise ValueError("无法读取视频时长")
            with mutex:
                batch = load(batch_id)
                material = existing(batch)
                if material:
                    return {"material": material, "reused": True}
                if batch["status"] != "uploading" or len(batch["materials"]) >= batch["expected_files"]:
                    raise HTTPException(409, "上传已关闭或达到约定素材数量")
                if sum(m["size_bytes"] for m in batch["materials"]) + size > max_bytes:
                    raise HTTPException(413, "批次素材总大小超过限制")
                index = len(batch["materials"])
                filename = f"material{index}{ext}"
                material = {"id": f"m{index + 1}", "filename": filename, "size_bytes": size,
                            "kind": "image" if ext in IMAGE else "video", "sha256": content_hash,
                            "diagnosis": {"source": "manual", "grade": "pending"}, **info}
                temporary.replace(folder / filename)
                batch["materials"].append(material)
                batch["upload_records"][upload_id] = {"sha256": content_hash, "material_id": material["id"]}
                save(folder, batch)
                return {"material": material, "reused": False}
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(422, str(exc))
        finally:
            temporary.unlink(missing_ok=True)
            file.file.close()

    @router.post("/{batch_id}/complete")
    def complete_upload(batch_id: str):
        with mutex:
            batch = load(batch_id)
            if "expected_files" not in batch:
                raise HTTPException(409, "此批次不是逐文件上传会话")
            if len(batch["materials"]) != batch["expected_files"]:
                raise HTTPException(409, "素材数量不足，请继续上传")
            if batch["status"] == "uploading":
                batch["status"] = "review"
                save(folder_for(batch_id), batch)
            return batch

    def consume(batch_id: str):
        folder = folder_for(batch_id)
        try:
            with mutex:
                batch = load(batch_id)
                batch["status"] = "rendering"
                save(folder, batch)
                request = batch["confirmed_plan"]
            for plan in request["plans"]:
                hook = plan["hook"]
                with mutex:
                    batch = load(batch_id)
                    if batch["outputs"].get(hook, {}).get("status") == "done":
                        continue
                    batch["outputs"][hook] = {"status": "rendering"}
                    save(folder, batch)
                try:
                    started = time.monotonic()
                    output = render_plan(folder, batch["materials"], plan, request["ratio"])
                    packaging_report = None
                    if request.get('packaging'):
                        config = Packaging.model_validate(request['packaging'])
                        captions = request.get('packaging_captions',{}).get(hook,[])
                        info = probe(output)
                        if config.caption_mode != 'off' and not captions:
                            import asr_engine
                            transcript,_ = asr_engine.transcribe(output,data/'cache/asr','zh')
                            captions = remapped_captions(transcript,[],info['duration'])
                        if captions:
                            from timeline import write_srt
                            write_srt(output.parent/'subtitles.srt',[(c['start'],c['end'],c['text']) for c in captions])
                        boundaries,total = [],0
                        for clip in plan['clips'][:-1]:
                            total += clip['duration']; boundaries.append(total)
                        music = next((folder/m['filename'] for m in batch['materials'] if m['id']==config.music_material_id),None)
                        base = output.with_name('unpackaged.mp4'); output.replace(base)
                        packaging_report = apply_packaging(base,output,config,captions,boundaries,info,FF,run,music)
                    checks = output_checks(output, plan, request)
                    result = {"status": "done", "size": output.stat().st_size,
                              "quality": checks, "release_status": "pending_review" if checks["passed"] else "blocked",
                              "reviews": [], "preview_url": f"/batches/{batch_id}/outputs/{hook}/preview",
                              "download_url": f"/batches/{batch_id}/outputs/{hook}"}
                    if packaging_report: result['packaging_report'] = packaging_report
                except Exception as exc:
                    result = {"status": "failed", "error": str(exc)}
                with mutex:
                    batch = load(batch_id)
                    batch.setdefault("render_attempts", []).append({
                        "hook": hook, "seconds": round(time.monotonic() - started, 3),
                        "status": result["status"], "time": datetime.now(timezone.utc).isoformat()})
                    batch["outputs"][hook] = result
                    save(folder, batch)
            with mutex:
                batch = load(batch_id)
                batch["status"] = "done" if all(o["status"] == "done" for o in batch["outputs"].values()) else "failed"
                save(folder, batch)
                active.discard(batch_id)
        finally:
            with mutex:
                active.discard(batch_id)

    @router.post("", status_code=201)
    def upload(request: Request, files: list[UploadFile] = File(...), topic: str = Form(""),
               selling_points: str = Form(""), full_copy: str = Form(""),
               metrics_opt_in: bool = Form(False), client_id: str = Form("")):
        if not 1 <= len(files) <= 50:
            raise HTTPException(422, "每批支持 1–50 个素材")
        client_id = metrics_identity(request, metrics_opt_in, client_id)
        batch_id = uuid.uuid4().hex
        folder = folder_for(batch_id)
        folder.mkdir()
        materials, metadata_cache = [], {}
        size = 0
        try:
            for index, upload_file in enumerate(files):
                ext = Path(upload_file.filename or "").suffix.lower()
                if ext not in VIDEO | IMAGE:
                    raise HTTPException(415, "仅接受视频和 png/jpg/webp 图片")
                filename = f"material{index}{ext}"
                path = folder / filename
                digest = hashlib.sha256()
                with path.open("wb") as dest:
                    while chunk := upload_file.file.read(1024 * 1024):
                        size += len(chunk)
                        if size > max_bytes:
                            raise HTTPException(413, "批次素材总大小超过限制")
                        digest.update(chunk)
                        dest.write(chunk)
                content_hash = digest.hexdigest()
                if not path.stat().st_size:
                    raise HTTPException(422, "文件为空")
                if content_hash not in metadata_cache:
                    metadata_cache[content_hash] = probe(path)
                info = metadata_cache[content_hash]
                if ext in VIDEO and info["duration"] <= 0:
                    raise ValueError("无法读取视频时长")
                materials.append({"id": f"m{index + 1}", "filename": filename,
                                  "kind": "image" if ext in IMAGE else "video", "sha256": content_hash, "size_bytes": path.stat().st_size,
                                  "diagnosis": {"source": "manual", "grade": "pending"}, **info})
            batch = {"id": batch_id, "owner_id": authenticate(request), "status": "review", "materials": materials,
                     "metrics_opt_in": metrics_opt_in, "client_id": client_id.strip() if metrics_opt_in else "",
                     "brief": {"topic": topic, "selling_points": selling_points, "full_copy": full_copy},
                     "outputs": {}, "analysis": "仅媒体属性检查；尚未进行画面角色识别或自动策划"}
            save(folder, batch)
            return batch
        except Exception as exc:
            shutil.rmtree(folder)
            if isinstance(exc, HTTPException):
                raise
            raise HTTPException(422, str(exc))
        finally:
            for upload_file in files:
                upload_file.file.close()

    @router.get("/{batch_id}")
    def status(batch_id: str):
        with mutex:
            return load(batch_id)

    @router.post("/{batch_id}/materials/{material_id}/diagnosis")
    def diagnose(batch_id: str, material_id: str, request: MaterialDiagnosis):
        with mutex:
            batch = load(batch_id)
            if batch.get("plan_hash"):
                raise HTTPException(409, "已确认方案的素材诊断不可覆盖，新诊断请建立新批次")
            material = next((m for m in batch["materials"] if m["id"] == material_id), None)
            if material is None:
                raise HTTPException(404, "素材不存在")
            grade = max(request.clarity, request.exposure, request.subject, request.stability, request.noise)
            material["diagnosis"] = {**request.model_dump(), "grade": grade, "source": "manual",
                                     "time": datetime.now(timezone.utc).isoformat()}
            material.setdefault("diagnosis_history", []).append(material["diagnosis"])
            save(folder_for(batch_id), batch)
            return material["diagnosis"]

    @router.get("/{batch_id}/materials/{material_id}/preview")
    def material_preview(batch_id: str, material_id: str):
        with mutex:
            batch = load(batch_id)
            material = next((m for m in batch["materials"] if m["id"] == material_id), None)
            if material is None:
                raise HTTPException(404, "素材不存在")
        return FileResponse(folder_for(batch_id) / material["filename"], content_disposition_type="inline")

    @router.post("/{batch_id}/render", status_code=202)
    def confirm(batch_id: str, request: Confirm):
        if not request.confirmed:
            raise HTTPException(422, "请确认实际镜头方案后设置 confirmed=true")
        payload = request.model_dump()
        if request.packaging is None:
            payload.pop('packaging'); payload.pop('packaging_captions')
        fingerprint = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        with mutex:
            batch = ready(batch_id)
            if batch.get("plan_hash"):
                if batch["plan_hash"] != fingerprint:
                    raise HTTPException(409, "已确认方案不可覆盖；新方案请创建新批次")
                if batch_id in active or batch["status"] == "done":
                    return batch
            materials = {m["id"]: m for m in batch["materials"]}
            if request.packaging_captions and request.packaging is None:
                raise HTTPException(422,'字幕包装需同时选择模板')
            if set(request.packaging_captions)-{p.hook for p in request.plans}:
                raise HTTPException(422,'包装字幕引用了未知成片')
            if request.packaging:
                music = materials.get(request.packaging.music_material_id)
                if request.packaging.music_material_id and (not music or not music.get('has_audio') or request.rights.music_rights!='authorized'):
                    raise HTTPException(422,'配乐须引用当前批次含音轨的授权素材')
                for plan in request.plans:
                    try:
                        validate_captions([c.model_dump() for c in request.packaging_captions.get(plan.hook,[])],sum(c.duration for c in plan.clips))
                    except ValueError as exc: raise HTTPException(422,str(exc))
                if request.packaging.caption_mode!='off' and any(not request.packaging_captions.get(p.hook) for p in request.plans):
                    import asr_engine
                    if not asr_engine.available(): raise HTTPException(422,'自动字幕需先安装ASR模型，或为每条提供已核对的成片字幕')
            if any(p.hook == "talk" for p in request.plans):
                draft = batch.get("talk_draft")
                if (len(request.plans) != 1 or not draft
                        or request.plans[0].talk_draft_id != draft["id"]
                        or request.plans[0].model_dump() != draft["render_request"]["plans"][0]
                        or request.ratio != draft["render_request"]["ratio"]
                        or request.duration_max_sec != draft["render_request"]["duration_max_sec"]):
                    raise HTTPException(422, "口播合成须先生成并确认一致的布局/切入方案")
            if any(p.composition is not None and p.hook != "talk" for p in request.plans):
                raise HTTPException(422, "多轨布局只能用于独立的口播合成方案")
            if any(p.hook == "vlog" for p in request.plans):
                draft = batch.get("vlog_draft")
                if len(request.plans) != 1 or not draft or request.plans[0].vlog_draft_id != draft["id"]:
                    raise HTTPException(422, "Vlog 需先生成叙事方案，并单独确认该方案")
                if (request.plans[0].model_dump() != draft["render_request"]["plans"][0]
                        or request.ratio != draft["render_request"]["ratio"]
                        or request.duration_max_sec != draft["render_request"]["duration_max_sec"]):
                    raise HTTPException(422, "确认内容与叙事方案不一致，请重新生成方案")
            hooks, sequences = set(), set()
            for plan in request.plans:
                if plan.hook in hooks:
                    raise HTTPException(422, "每批钩子不可重复")
                hooks.add(plan.hook)
                if plan.hook in {"price", "review", "promo"} and not plan.claims:
                    raise HTTPException(422, "价格/口碑/促销方案必须提供已核实事实及 evidence 来源")
                sequence = tuple((c.material_id, c.start, c.duration) for c in plan.clips)
                if sequence in sequences:
                    raise HTTPException(422, "各打法镜头完全相同，请提供不同的实际镜头编排")
                sequences.add(sequence)
                if sum(c.duration for c in plan.clips) > request.duration_max_sec:
                    raise HTTPException(422, "方案超过目标时长")
                for clip in plan.clips:
                    material = materials.get(clip.material_id)
                    if not material:
                        raise HTTPException(422, "方案引用未知素材")
                    if material.get("diagnosis", {}).get("grade") not in {"A", "B"}:
                        raise HTTPException(422, f"素材 {clip.material_id} 未完成人工诊断或被评为 C 级，请替换或补拍")
                    if material["kind"] == "video" and clip.start + clip.duration > material["duration"] + 0.001:
                        raise HTTPException(422, "镜头区间超出源视频")
                    if material["kind"] == "image" and clip.start != 0:
                        raise HTTPException(422, "图片展示从 0 秒开始")
            batch.update(plan_hash=fingerprint, confirmed_plan=payload, status="queued")
            batch.setdefault("confirmed_at", datetime.now(timezone.utc).isoformat())
            for plan in request.plans:
                batch["outputs"].setdefault(plan.hook, {"status": "queued"})
            save(folder_for(batch_id), batch)
            active.add(batch_id)
            executor.submit(consume, batch_id)
            return batch

    @router.post("/{batch_id}/vlog-draft")
    def vlog_draft(batch_id: str, request: StoryDraft):
        with mutex:
            batch = ready(batch_id)
            if batch.get("plan_hash"):
                raise HTTPException(409, "已确认的叙事方案不可覆盖")
            materials = {m["id"]: m for m in batch["materials"]}
            scenes = []
            used = set()
            for node in request.nodes:
                for shot in node.shots:
                    material = materials.get(shot.material_id)
                    if not material or material.get("diagnosis", {}).get("grade") not in {"A", "B"}:
                        raise HTTPException(422, "节点引用了未知、未诊断或 C 级素材")
                    if material["kind"] == "video" and shot.start + shot.duration > material["duration"] + .001:
                        raise HTTPException(422, "镜头超出源视频时长")
                    if material["kind"] == "image" and shot.start != 0:
                        raise HTTPException(422, "图片展示从 0 秒开始")
                    key = (shot.material_id, shot.start, shot.duration)
                    if key in used:
                        raise HTTPException(422, "同一镜头不要重复归入多个节点")
                    used.add(key)
                    scenes.append({"node": node.label, "node_evidence": node.evidence,
                                   **shot.model_dump(mode="json")})
            if sum(s["duration"] for s in scenes) > request.duration_max_sec:
                raise HTTPException(422, "叙事方案超过目标时长，请减少镜头或调整停留时间")
            warnings = ["节点、高光、时间均为用户提供；尚未自动识别内容或情绪",
                        "当前草案保留原声/硬切；确认时可选模板包装、授权配乐及成片时间信息字幕"]
            order_basis = "user_order"
            if request.kind in {"owner", "travel"}:
                if all(s["captured_at"] for s in scenes):
                    # 高光只作取舍标记，不能让镜头越过真实时间节点。
                    scenes.sort(key=lambda s: datetime.fromisoformat(s["captured_at"].replace("Z", "+00:00")).timestamp() + s["start"])
                    order_basis = "user_confirmed_capture_time"
                else:
                    warnings.append("存在未知拍摄时间，保留用户给定顺序；确认前需人工核对，未用文件 mtime/入库时间推断")
            clips = [{k: s[k] for k in ("material_id", "start", "duration")} for s in scenes]
            draft_id = hashlib.sha256(request.model_dump_json().encode()).hexdigest()
            plan = Plan(hook="vlog", clips=clips, vlog_draft_id=draft_id).model_dump()
            draft = {"id": draft_id, "kind": request.kind, "direction": request.direction,
                     "source": "manual", "order_basis": order_basis, "scenes": scenes,
                     "music": request.music, "warnings": warnings,
                     "render_request": {"confirmed": False, "ratio": request.ratio,
                                        "duration_max_sec": request.duration_max_sec, "plans": [plan], "rights": None}}
            batch["vlog_draft"] = draft
            save(folder_for(batch_id), batch)
            return draft

    @router.post("/{batch_id}/talk-candidates")
    def talk_candidates(batch_id: str, request: CandidateRequest):
        with mutex:
            batch = ready(batch_id)
            try:
                return candidates(request, batch["materials"])
            except ValueError as exc:
                raise HTTPException(422, str(exc))

    @router.post("/{batch_id}/talk-draft")
    def talk_draft(batch_id: str, request: TalkDraft):
        with mutex:
            batch = ready(batch_id)
            if batch.get("plan_hash"):
                raise HTTPException(409, "已确认方案不可覆盖，请建立新批次")
            try:
                validate_draft(request, batch["materials"])
            except ValueError as exc:
                raise HTTPException(422, str(exc))
            draft_id = hashlib.sha256(request.model_dump_json().encode()).hexdigest()
            plan = Plan(hook="talk", clips=[request.main.model_dump()],
                        talk_draft_id=draft_id, composition=request).model_dump()
            draft = {"id": draft_id, "source": "人工确认的素材/时点/布局", "composition": request.model_dump(),
                     "warnings": ["自动转写/视觉匹配尚未接入；素材音轨静音，口播音轨持续",
                                  "布局按展示区间切换；基础合成提供SRT，烧录需确认时选择字幕包装；不支持逐帧控制"],
                     "render_request": {"confirmed": False, "rights": None, "ratio": request.ratio,
                                        "duration_max_sec": max(1, int(request.main.duration + .999)), "plans": [plan]}}
            batch["talk_draft"] = draft
            save(folder_for(batch_id), batch)
            return draft

    @router.get("/{batch_id}/outputs/{hook}")
    def download(batch_id: str, hook: str):
        with mutex:
            batch = load(batch_id)
            if batch["outputs"].get(hook, {}).get("status") != "done":
                raise HTTPException(409, "该成片未完成")
            if batch["outputs"][hook].get("release_status") != "approved":
                raise HTTPException(409, "成片尚未通过质量验收，请先预览并提交复核")
        return FileResponse(folder_for(batch_id) / hook / "edited.mp4", media_type="video/mp4", filename=f"{batch_id}-{hook}.mp4")

    @router.get("/{batch_id}/outputs/{hook}/preview")
    def preview(batch_id: str, hook: str):
        with mutex:
            batch = load(batch_id)
            if batch["outputs"].get(hook, {}).get("status") != "done":
                raise HTTPException(409, "成片尚未生成")
        return FileResponse(folder_for(batch_id) / hook / "edited.mp4", media_type="video/mp4", content_disposition_type="inline")

    @router.get("/{batch_id}/outputs/{hook}/subtitles")
    def composition_subtitles(batch_id: str, hook: str):
        with mutex:
            batch = load(batch_id)
            if batch["outputs"].get(hook, {}).get("status") != "done":
                raise HTTPException(409, "成片尚未生成")
            path = folder_for(batch_id) / hook / "subtitles.srt"
            if not path.exists():
                raise HTTPException(404, "此成片未生成独立字幕")
        return FileResponse(path, media_type="application/x-subrip", filename=f"{batch_id}-{hook}.srt")

    @router.post("/{batch_id}/outputs/{hook}/review")
    def review(batch_id: str, hook: str, request: OutputReview):
        with mutex:
            batch = load(batch_id)
            output = batch["outputs"].get(hook)
            if not output or output["status"] != "done":
                raise HTTPException(409, "只能验收已生成的成片")
            checks = (request.caption_text, request.av_sync, request.caption_dwell, request.claims)
            approved = output.get("quality", {}).get("passed", False) and "fail" not in checks
            record = {**request.model_dump(), "time": datetime.now(timezone.utc).isoformat(),
                      "result": "approved" if approved else "blocked"}
            output.setdefault("reviews", []).append(record)
            output["release_status"] = record["result"]
            save(folder_for(batch_id), batch)
            return output

    @router.post("/{batch_id}/edit-events")
    def record_edit(batch_id: str, request: EditEvent):
        with mutex:
            batch = load(batch_id)
            if not batch.get("metrics_opt_in"):
                raise HTTPException(403, "该批次未加入本地反馈统计")
            if batch["outputs"].get(request.hook, {}).get("status") != "done":
                raise HTTPException(409, "请关联已生成成片")
            events = batch.setdefault("edit_events", {})
            payload = request.model_dump()
            if request.event_id in events:
                old = events[request.event_id]
                if any(old[key] != value for key, value in payload.items()):
                    raise HTTPException(409, "同一 event_id 不可对应不同修改")
                return old
            events[request.event_id] = {**payload, "time": datetime.now(timezone.utc).isoformat()}
            save(folder_for(batch_id), batch)
            return events[request.event_id]

    @router.post("/{batch_id}/outputs/{hook}/feedback")
    def feedback(batch_id: str, hook: str, request: ProductFeedback):
        with mutex:
            batch = load(batch_id)
            if not batch.get("metrics_opt_in"):
                raise HTTPException(403, "该批次未加入本地反馈统计")
            output = batch["outputs"].get(hook)
            if not output or output["status"] != "done":
                raise HTTPException(409, "请先查看真实成片")
            output["product_feedback"] = {**request.model_dump(), "time": datetime.now(timezone.utc).isoformat()}
            save(folder_for(batch_id), batch)
            return output["product_feedback"]

    @router.get("/reports/product")
    def product_report(request: Request):
        with mutex:
            batches = [json.loads(path.read_text(encoding="utf-8")) for path in root.glob("*/batch.json")]
            report = summarize([batch for batch in batches if belongs_to(batch, authenticate(request))])
            if settings()[0] == "token":
                report["scope"] = report["scope"].replace("client_id 未认证", "仅当前用户，client_id 由可信登录身份确定")
            return report

    return router
