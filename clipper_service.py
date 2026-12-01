"""Long-form video to human-reviewed short clip suggestions."""
from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from media_tools import FFMPEG
from scripts.subtitle import to_srt_time
from template_packaging import Packaging, validate_captions, write_ass


class ClipPresentation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    preset: Literal["clear", "bright", "vlog"] = "clear"
    caption_mode: Literal["word", "line", "off"] = "word"
    framing: Literal["fit", "center"] = "fit"
    badge: str = Field(default="", max_length=12)


class SuggestedSpan(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    first_id: int = Field(ge=0, strict=True)
    last_id: int = Field(ge=0, strict=True)
    hook: Literal["question", "tip", "story", "opinion", "result", "other"]
    rationale: str = Field(min_length=1, max_length=300)


class SuggestedSpans(BaseModel):
    model_config = ConfigDict(extra="forbid")
    clips: list[SuggestedSpan] = Field(default_factory=list, max_length=12)


PROMPT = """你是短视频切片助理。请从转写句子中挑选最多3段可独立理解的短视频内容。
目标时长15–60秒；优先选开头有问题/观点/故事钩子、内容完整、有明确收束的连续句子。
必须只用给定句子编号，区间连续；不能改写事实，不能虚构商品信息、人物、事件或效果；拿不准就不选。
输出JSON对象，clips数组的每项只含 first_id、last_id、hook、rationale。
hook只能为question、tip、story、opinion、result、other；rationale只简述为何这段值得用户预览，不评价或保证流量。
无合适内容时返回 {\"clips\":[]}。
素材：\n"""


def transcript_sentences(transcript: dict) -> list[dict]:
    units = [w for segment in transcript.get("segments", [])
             for w in (segment.get("words") or [segment])]
    sentences, current = [], []
    for unit in units:
        if not isinstance(unit.get("start"), (int, float)) or not isinstance(unit.get("end"), (int, float)):
            continue
        if unit["end"] <= unit["start"]:
            continue
        current.append(unit)
        text = str(unit.get("text", ""))
        if re.search(r"[。！？!?；;]$", text.strip()) or len(current) >= 80:
            sentences.append(current)
            current = []
    if current:
        sentences.append(current)
    result = []
    for sentence in sentences:
        text = "".join(str(unit.get("text", "")) for unit in sentence).strip()
        if text:
            result.append({"id": len(result), "start": float(sentence[0]["start"]),
                           "end": float(sentence[-1]["end"]), "text": text})
    return result


def _fallback(sentences: list[dict]) -> list[dict]:
    """Sentence-aligned local candidates; explicitly not semantic AI scoring."""
    candidates, first = [], 0
    while first < len(sentences) and len(candidates) < 12:
        last = first
        while last + 1 < len(sentences) and sentences[last]["end"] - sentences[first]["start"] < 38:
            if sentences[last + 1]["end"] - sentences[first]["start"] > 60:
                break
            last += 1
        start, end = sentences[first]["start"], sentences[last]["end"]
        if end - start >= 12:
            candidates.append({"id": f"clip-{len(candidates)+1:02d}", "start": round(start, 3),
                               "end": round(end, 3), "hook": "other",
                               "rationale": "按完整句边界生成的本地时间候选，尚未做语义优选。",
                               "excerpt": "".join(s["text"] for s in sentences[first:last+1])[:360],
                               "source": "sentence_windows"})
        if last == first and last + 1 >= len(sentences):
            break
        first = max(first + 1, last)
    return candidates


def _chunks(sentences: list[dict], max_chars: int = 7000):
    chunk, size = [], 0
    for sentence in sentences:
        if chunk and size + len(sentence["text"]) > max_chars:
            yield chunk
            chunk, size = [], 0
        chunk.append(sentence)
        size += len(sentence["text"])
    if chunk:
        yield chunk


def suggest(transcript: dict) -> tuple[list[dict], str]:
    sentences = transcript_sentences(transcript)
    if not sentences:
        raise ValueError("没有可用的带时间戳转写，无法生成短片候选")
    if not os.environ.get("DEEPSEEK_API_KEY", "").strip():
        return _fallback(sentences), "sentence_windows"

    from scripts.mark import call_deepseek_units
    found = []
    for chunk in _chunks(sentences):
        parsed = SuggestedSpans.model_validate(call_deepseek_units(
            PROMPT + json.dumps(chunk, ensure_ascii=False)))
        by_id = {item["id"]: item for item in chunk}
        for span in parsed.clips:
            if span.first_id not in by_id or span.last_id not in by_id or span.last_id < span.first_id:
                continue
            start, end = by_id[span.first_id]["start"], by_id[span.last_id]["end"]
            if not 12 <= end - start <= 75:
                continue
            excerpt = "".join(by_id[i]["text"] for i in range(span.first_id, span.last_id + 1))
            if len(excerpt) < 24:
                continue
            found.append({"id": f"clip-{len(found)+1:02d}", "start": round(start, 3),
                          "end": round(end, 3), "hook": span.hook,
                          "rationale": span.rationale, "excerpt": excerpt[:360],
                          "source": "deepseek"})
    if not found:
        return _fallback(sentences), "sentence_windows"
    # Suppress near-identical proposals while retaining genuinely different moments.
    unique = []
    for candidate in sorted(found, key=lambda c: (c["start"], c["end"])):
        if any(abs(candidate["start"] - old["start"]) < 2
               and abs(candidate["end"] - old["end"]) < 4 for old in unique):
            continue
        candidate["id"] = f"clip-{len(unique)+1:02d}"
        unique.append(candidate)
    return unique[:12], "deepseek"


def _filter_path(path: Path) -> str:
    return str(path.resolve()).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")


def render_clip(source: Path, output: Path, subtitle_path: Path, start: float, end: float,
                framing: Literal["fit", "center"] = "center"):
    if framing == "fit":
        vf = ("scale=720:1280:force_original_aspect_ratio=decrease:force_divisible_by=2,"
              "pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1")
    elif framing == "center":
        vf = "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1"
    else:
        raise ValueError("不支持的画面适配方式")
    if subtitle_path.exists() and subtitle_path.stat().st_size:
        fonts = os.environ.get("AI_CUT_FONTS_DIR", "/System/Library/Fonts" if os.sys.platform == "darwin" else "")
        fontname = os.environ.get("AI_CUT_FONT_NAME", "Heiti SC" if os.sys.platform == "darwin" else "Noto Sans CJK SC")
        fontopt = f":fontsdir='{_filter_path(Path(fonts))}'" if fonts else ""
        vf += f",subtitles='{_filter_path(subtitle_path)}'{fontopt}"
        if subtitle_path.suffix.lower() != ".ass":
            vf += f":force_style='FontName={fontname},FontSize=24,Outline=2,Alignment=2,MarginV=58'"
    command = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{start:.3f}",
               "-i", str(source), "-t", f"{end-start:.3f}", "-vf", vf,
               "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast",
               "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(output)]
    subprocess.run(command, check=True, capture_output=True, text=True)


def clip_captions(transcript: dict, start: float, end: float) -> list[dict]:
    """Rebase real word intervals onto one clip; unaligned segments remain whole lines."""
    rows, row, previous_end = [], None, 0.0
    for segment in transcript.get("segments", []):
        aligned = bool(segment.get("words"))
        for unit in segment.get("words") or [segment]:
            s = max(0.0, float(unit["start"]) - start, previous_end)
            e = min(end - start, float(unit["end"]) - start)
            text = str(unit.get("text", ""))
            if e <= s or not text.strip():
                continue
            word = {"start": s, "end": e, "text": text}
            if (row and aligned and row["words"] and len(row["text"] + text) <= 18
                    and s - row["end"] < .6 and not row["text"].endswith(tuple("。！？!?"))):
                row["text"] += text
                row["end"] = e
                row["words"].append(word)
            else:
                if row:
                    rows.append(row)
                row = {**word, "words": [word] if aligned else []}
            previous_end = e
    if row:
        rows.append(row)
    validate_captions(rows, end - start)
    return rows


def write_clip_ass(path: Path, transcript: dict, start: float, end: float,
                   presentation: ClipPresentation) -> dict:
    cues = clip_captions(transcript, start, end)
    config = Packaging(preset=presentation.preset, caption_mode=presentation.caption_mode,
                       badge=presentation.badge)
    if config.caption_mode != "off" and not cues:
        raise ValueError("此候选没有可对齐的字幕，不能生成字幕成片")
    fallback = write_ass(path, config, cues, 720, 1280, end - start)
    return {"caption_mode": config.caption_mode, "caption_lines": len(cues),
            "unaligned_lines": fallback, "presentation": presentation.model_dump()}


def write_clip_srt(path: Path, transcript: dict, start: float, end: float):
    rows = clip_captions(transcript, start, end)
    path.write_text("".join(f"{i}\n{to_srt_time(cue['start'])} --> {to_srt_time(cue['end'])}\n{cue['text'].strip()}\n\n"
                            for i, cue in enumerate(rows, 1)), encoding="utf-8")
