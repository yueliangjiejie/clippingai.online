"""口播原声持续的辅助画面合成；候选来自规则和人工标签，不冒充视觉理解。"""
import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class MediaSlice(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    material_id: str
    start: float = Field(default=0, ge=0)
    duration: float = Field(gt=0, le=120)


class Cue(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    text: str = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def ordered(self):
        if self.end <= self.start:
            raise ValueError("转写必须满足 start < end")
        return self


class Window(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    x: float = Field(default=.62, ge=0, le=1)
    y: float = Field(default=.06, ge=0, le=1)
    width: float = Field(default=.32, ge=.15, le=.5)
    height: float = Field(default=.27, ge=.15, le=.5)

    @model_validator(mode="after")
    def inside(self):
        if self.x + self.width > 1 or self.y + self.height > .85:
            raise ValueError("小窗不得越界，底部 15% 留给口播字幕")
        return self


class Insertion(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    material_id: str
    at: float = Field(ge=0, description="相对截取后的口播成片起点，秒")
    duration: float = Field(gt=0, le=120)
    source_start: float = Field(default=0, ge=0)
    role: Literal["product", "usage", "chart", "other"]
    layout: Literal["auto", "pip", "split", "full_window"] = "auto"
    window: Window = Field(default_factory=Window)


class TalkDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    main: MediaSlice
    insertions: list[Insertion] = Field(min_length=1, max_length=20)
    # 转写时间使用原口播源时间；素材插入不改变口播时间轴。
    cues: list[Cue] = Field(default_factory=list, max_length=1000)
    ratio: Literal["9:16", "16:9", "1:1"] = "9:16"


class TaggedMaterial(BaseModel):
    model_config = ConfigDict(extra="forbid")
    material_id: str
    tags: list[str] = Field(min_length=1, max_length=30)
    role: Literal["product", "usage", "chart", "other"]


class CandidateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    main: MediaSlice
    cues: list[Cue] = Field(min_length=1, max_length=1000)
    tagged_materials: list[TaggedMaterial] = Field(min_length=1, max_length=50)
    lead_seconds: float = Field(default=.4, ge=.3, le=.5)


def resolve_layout(insertion):
    return insertion.layout if insertion.layout != "auto" else {
        "product": "pip", "usage": "split", "chart": "full_window", "other": "pip"
    }[insertion.role]


def check_source(materials, clip, *, main=False):
    item = next((m for m in materials if m["id"] == clip.material_id), None)
    if not item or item.get("diagnosis", {}).get("grade") not in {"A", "B"}:
        raise ValueError("口播和辅助素材都须存在并通过 A/B 级人工诊断")
    if main and (item["kind"] != "video" or not item["has_audio"]):
        raise ValueError("主口播必须是带声音的视频")
    if item["kind"] == "video" and clip.start + clip.duration > item["duration"] + .001:
        raise ValueError("指定的源区间超出素材时长")
    if item["kind"] == "image" and clip.start != 0:
        raise ValueError("图片 source_start 必须为 0")
    return item


def validate_draft(request, materials):
    check_source(materials, request.main, main=True)
    end = 0
    for insertion in sorted(request.insertions, key=lambda item: item.at):
        if insertion.material_id == request.main.material_id:
            raise ValueError("辅助素材不能引用主口播自身")
        check_source(materials, MediaSlice(material_id=insertion.material_id,
                     start=insertion.source_start, duration=insertion.duration))
        if insertion.at < end or insertion.at + insertion.duration > request.main.duration + .001:
            raise ValueError("素材展示不可重叠或超出口播时长，请逐条确认/微调")
        end = insertion.at + insertion.duration
    previous = 0
    for cue in request.cues:
        if cue.start < previous or cue.start < request.main.start or cue.end > request.main.start + request.main.duration:
            raise ValueError("字幕须按顺序、不重叠且位于原口播截取范围内")
        previous = cue.end


def candidates(request, materials):
    check_source(materials, request.main, main=True)
    by_id = {m["id"]: m for m in materials}
    for tagged in request.tagged_materials:
        if tagged.material_id not in by_id or tagged.material_id == request.main.material_id:
            raise ValueError("候选标签须引用已上传的辅助素材")
    results = []
    for cue in request.cues:
        if cue.start < request.main.start or cue.end > request.main.start + request.main.duration:
            raise ValueError("转写时间超出口播截取范围")
        hit = re.search(r"你看|大家看|看这里|比如|这款|这个材质|如图|这张", cue.text)
        if not hit:
            continue
        matches = []
        for tagged in request.tagged_materials:
            labels = [tag for tag in tagged.tags if len(tag.strip()) >= 2 and tag.strip().casefold() in cue.text.casefold()]
            if labels:
                matches.append({"material_id": tagged.material_id, "matched_tags": labels,
                                "layout": {"product": "pip", "usage": "split", "chart": "full_window", "other": "pip"}[tagged.role]})
        results.append({"text": cue.text, "hit": hit.group(),
                        "suggested_at": round(max(0, cue.start - request.main.start - request.lead_seconds), 3),
                        "suggested_end": cue.end - request.main.start, "matches": matches,
                        "status": "needs_confirmation" if matches else "needs_material",
                        "timing_precision": "句段时间估算；不是指代词字级位置"})
    return {"source": "关键词规则＋人工标签字符串匹配", "lead_seconds": request.lead_seconds,
            "candidates": results, "warnings": ["没有自动 ASR 或视觉理解；零匹配不自动绑定第一段素材", "候选可能重叠，确认前须调整；字幕需使用口播源时间"]}


def render_talk(folder, materials, composition, ratio, ffmpeg, run):
    request = TalkDraft.model_validate(composition)
    validate_draft(request, materials)
    width, height = {"9:16": (720, 1280), "16:9": (1280, 720), "1:1": (720, 720)}[ratio]
    by_id = {m["id"]: m for m in materials}
    main_file = folder / by_id[request.main.material_id]["filename"]
    work = folder / "talk"
    work.mkdir(exist_ok=True)
    spans, position = [], 0
    for insertion in sorted(request.insertions, key=lambda item: item.at):
        if insertion.at > position:
            spans.append((position, insertion.at - position, None))
        spans.append((insertion.at, insertion.duration, insertion))
        position = insertion.at + insertion.duration
    if position < request.main.duration:
        spans.append((position, request.main.duration - position, None))

    def fit(label, out, w, h):
        return f"{label}scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[{out}]"

    for index, (at, duration, insertion) in enumerate(spans):
        args = [ffmpeg, "-v", "error", "-y", "-ss", str(request.main.start + at), "-i", str(main_file)]
        if insertion is None:
            filters = fit("[0:v]", "out", width, height)
        else:
            item = by_id[insertion.material_id]
            if item["kind"] == "image":
                args += ["-loop", "1", "-framerate", "30"]
            else:
                args += ["-ss", str(insertion.source_start)]
            args += ["-i", str(folder / item["filename"])]
            layout = resolve_layout(insertion)
            if layout == "split":
                if height >= width:
                    filters = fit("[0:v]", "speaker", width, height // 2) + ";" + fit("[1:v]", "aux", width, height // 2) + ";[speaker][aux]vstack=inputs=2[out]"
                else:
                    filters = fit("[0:v]", "speaker", width // 2, height) + ";" + fit("[1:v]", "aux", width // 2, height) + ";[speaker][aux]hstack=inputs=2[out]"
            else:
                window = insertion.window
                w, h = int(width * window.width) // 2 * 2, int(height * window.height) // 2 * 2
                back, front = ("[0:v]", "[1:v]") if layout == "pip" else ("[1:v]", "[0:v]")
                filters = fit(back, "back", width, height) + ";" + fit(front, "front", w, h) + f";[back][front]overlay=x={int(width * window.x)}:y={int(height * window.y)}:shortest=1[out]"
        run(args + ["-filter_complex", filters, "-map", "[out]", "-an", "-t", str(duration),
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", str(work / f"part{index}.mp4")])
    manifest = work / "concat.txt"
    manifest.write_text("".join(f"file 'part{i}.mp4'\n" for i in range(len(spans))), encoding="utf-8")
    # 音频只读取一次主口播，完全不映射任何辅助素材音轨。
    pending = work / "pending.mp4"
    run([ffmpeg, "-v", "error", "-y", "-f", "concat", "-safe", "1", "-i", str(manifest),
         "-ss", str(request.main.start), "-i", str(main_file), "-map", "0:v:0", "-map", "1:a:0",
         "-t", str(request.main.duration), "-af", "asetpts=PTS-STARTPTS,apad", "-c:v", "libx264",
         "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", str(pending)])
    output = work / "edited.mp4"
    pending.replace(output)
    from scripts.subtitle import to_srt_time
    srt = "".join(f"{i}\n{to_srt_time(c.start-request.main.start)} --> {to_srt_time(c.end-request.main.start)}\n{c.text}\n\n" for i, c in enumerate(request.cues, 1))
    (work / "subtitles.srt").write_text(srt, encoding="utf-8")
    return output
