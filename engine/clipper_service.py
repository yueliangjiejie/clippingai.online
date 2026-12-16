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
from template_packaging import Packaging, em_len, line_budget, validate_captions, write_ass


class ClipPresentation(BaseModel):
    """How a clip is framed, captioned and packaged. Shared by /clips and the cloud engine."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    preset: Literal["clear", "bright", "vlog"] = "clear"
    caption_mode: Literal["word", "line", "off"] = "word"
    # subject = follow the detected face/person; fit = letterbox the full frame;
    # center = crop the middle of the frame.
    framing: Literal["fit", "center", "subject"] = "fit"
    badge: str = Field(default="", max_length=12)
    resolution: Literal["720p", "1080p"] = "1080p"
    # An empty title/cta with auto_packaging on lets the model write them from the
    # clip's own words; a non-empty value is always used verbatim.
    title: str = Field(default="", max_length=40)
    cta: str = Field(default="", max_length=30)
    auto_packaging: bool = True
    fade_seconds: float = Field(default=0.25, ge=0, le=1.0)

    @property
    def output_size(self) -> tuple[int, int]:
        return (1080, 1920) if self.resolution == "1080p" else (720, 1280)



class SuggestedSpan(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    first_id: int = Field(ge=0, strict=True)
    last_id: int = Field(ge=0, strict=True)
    hook: Literal["question", "tip", "story", "opinion", "result", "other"]
    rationale: str = Field(min_length=1, max_length=300)


class SuggestedSpans(BaseModel):
    model_config = ConfigDict(extra="forbid")
    clips: list[SuggestedSpan] = Field(default_factory=list, max_length=12)


PROMPT = """You are a short-video clip assistant. Select up to 3 self-contained segments from the transcribed sentences.
Target length: 15–60 seconds. Prefer consecutive sentences that open with a question, opinion or story hook, form a complete thought and reach a clear conclusion.
Use only the given sentence IDs and keep each range continuous. Never rewrite facts or invent product details, people, events or results. If unsure, skip it.
Return a JSON object; each item in "clips" has only first_id, last_id, hook and rationale.
hook must be one of question, tip, story, opinion, result, other. rationale should briefly say why the segment is worth previewing, without predicting or promising performance.
Return {"clips":[]} when nothing is suitable.
Source:\n"""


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
                               "rationale": "Local time-window candidate from full-sentence boundaries; no semantic ranking applied.",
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


def suggest(transcript: dict, api_key: str | None = None) -> tuple[list[dict], str]:
    sentences = transcript_sentences(transcript)
    if not sentences:
        raise ValueError("No timestamped transcript is available; clip candidates cannot be generated")
    key = (api_key or os.environ.get("DEEPSEEK_API_KEY", "")).strip()
    if not key:
        return _fallback(sentences), "sentence_windows"

    from scripts.mark import call_deepseek_units
    found = []
    for chunk in _chunks(sentences):
        parsed = SuggestedSpans.model_validate(call_deepseek_units(
            PROMPT + json.dumps(chunk, ensure_ascii=False), api_key=key))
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
                framing: Literal["fit", "center", "subject"] = "center", *,
                width: int = 720, height: int = 1280, fade: float = 0.0) -> dict:
    """Render [start,end] as a vertical clip and report what actually happened."""
    if framing == "subject":
        # Imported lazily: subject tracking needs OpenCV, which not every caller has.
        from subject_tracking import render_tracked
        return render_tracked(source, output, subtitle_path, start, end,
                              width=width, height=height, fade=fade)
    if framing == "fit":
        vf = (f"scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,"
              f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1")
    elif framing == "center":
        vf = f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1"
    else:
        raise ValueError("Unsupported framing mode")
    duration = max(0.001, end - start)
    if fade > 0:
        vf += (f",fade=t=in:st=0:d={fade:.3f},"
               f"fade=t=out:st={max(0.0, duration - fade):.3f}:d={fade:.3f}")
    if subtitle_path.exists() and subtitle_path.stat().st_size:
        fonts = os.environ.get("AI_CUT_FONTS_DIR", "/System/Library/Fonts" if os.sys.platform == "darwin" else "")
        fontname = os.environ.get("AI_CUT_FONT_NAME", "Heiti SC" if os.sys.platform == "darwin" else "Noto Sans CJK SC")
        fontopt = f":fontsdir='{_filter_path(Path(fonts))}'" if fonts else ""
        vf += f",subtitles='{_filter_path(subtitle_path)}'{fontopt}"
        if subtitle_path.suffix.lower() != ".ass":
            # A bare SRT carries no style, so scale the fallback to the real output.
            scale = min(width, height) / 720
            vf += (f":force_style='FontName={fontname},FontSize={round(24 * scale)},"
                   f"Outline={round(2 * scale)},Alignment=2,MarginV={round(58 * scale)}'")
    command = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{start:.3f}",
               "-i", str(source), "-t", f"{duration:.3f}", "-vf", vf,
               "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast",
               "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(output)]
    subprocess.run(command, check=True, capture_output=True, text=True)
    return {"width": width, "height": height, "framing": framing,
            "subject_tracked": False, "face_detections": 0, "transition": {"fade_seconds": fade}}



def clip_captions(transcript: dict, start: float, end: float, max_em: float | None = None) -> list[dict]:
    """Rebase real word intervals onto one clip; unaligned segments remain whole lines.

    `max_em` caps a line's rendered width in em units so Mandarin lines cannot
    run off the frame; the 18-character cap is kept as the readability limit.
    """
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
                    and (max_em is None or em_len(row["text"] + text) <= max_em)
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


PACKAGING_PROMPT = """You write on-screen packaging for one short video clip.
Given the clip's transcript, return JSON with exactly these fields:
"title": a hook headline of at most 40 characters, drawn only from what the speaker says.
"badge": a category label of at most 12 characters (for example "TIP", "STORY", "KEY POINT").
"cta": a closing call to action of at most 30 characters.
Write in the same language as the transcript. Never invent facts, numbers, names or results that are not in the transcript. If the transcript is too short or unclear to write a real hook, return empty strings.
Return only the JSON object.
Transcript:\n"""


class _PackagingText(BaseModel):
    # Mirrors the Packaging schema; fit_text() enforces the real em budget.
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(default="", max_length=40)
    badge: str = Field(default="", max_length=12)
    cta: str = Field(default="", max_length=30)


def fit_text(text, limit_em: float, max_chars: int | None = None) -> str:
    """Shorten to the line's em budget on a word boundary; never cut a word in half.

    The budget is in em, not characters: a Mandarin glyph is a full em, so a
    40-character title is 40em and would run off a 1080px frame three times
    over. Models also routinely overshoot a budget by a character or two, and
    dropping the whole packaging over that would lose a good hook, so we trim.
    A single token longer than the budget (CJK has no spaces) is cut by
    characters, which does not split a word either.

    `max_chars` keeps the result inside the shared Packaging schema, which is
    still the API-level contract for anyone else writing titles and CTAs.
    """
    value = " ".join(str(text or "").split())
    if em_len(value) <= limit_em and (max_chars is None or len(value) <= max_chars):
        return value
    out = ""
    for word in value.split(" "):
        candidate = f"{out} {word}".strip()
        if em_len(candidate) > limit_em or (max_chars is not None and len(candidate) > max_chars):
            break
        out = candidate
    if out:
        return out
    limit = int(limit_em) if max_chars is None else min(int(limit_em), max_chars)
    return value[:max(1, limit)].rstrip()


def generate_packaging(transcript: dict, start: float, end: float, *, width: int = 1080,
                       height: int = 1920, preset: str = "clear", api_key: str | None = None) -> dict:
    """Write a hook title, badge and CTA from the clip's own words.

    Returns empty strings when no key is configured or the model declines, so a
    render never carries invented on-screen claims.
    """
    text = " ".join(str(s.get("text", "")).strip() for s in transcript.get("segments", [])
                    if float(s.get("end", 0)) > start and float(s.get("start", 0)) < end).strip()
    if len(text) < 40:
        return {"title": "", "badge": "", "cta": "", "source": "skipped_short_transcript"}
    key = (api_key or os.environ.get("DEEPSEEK_API_KEY", "")).strip()
    if not key:
        return {"title": "", "badge": "", "cta": "", "source": "no_key"}
    try:
        from scripts.mark import call_deepseek_units
        raw = call_deepseek_units(PACKAGING_PROMPT + text[:6000], api_key=key)
    except Exception as exc:  # noqa: BLE001 - packaging is optional polish
        return {"title": "", "badge": "", "cta": "", "source": f"failed: {type(exc).__name__}"}
    if not isinstance(raw, dict):
        return {"title": "", "badge": "", "cta": "", "source": "failed: non_object"}
    # Title and CTA wrap onto a second line by themselves (ASS WrapStyle 0), so
    # budget two lines and let the renderer break them; trimming to one line would
    # cut a hook mid-thought ("Why most people fail at").
    fields = {"title": fit_text(raw.get("title"), 2 * line_budget(width, height, preset, scale=1.25), 40),
              # A badge is a category tag, not a sentence: cap it well under a full line.
              "badge": fit_text(raw.get("badge"), 6.0, 12),
              "cta": fit_text(raw.get("cta"), 2 * line_budget(width, height, preset), 30)}
    trimmed = [name for name, value in fields.items()
               if value != " ".join(str(raw.get(name) or "").split())]
    parsed = _PackagingText.model_validate(fields)
    return {"title": parsed.title, "badge": parsed.badge, "cta": parsed.cta,
            "source": "deepseek", "trimmed": trimmed}


def write_clip_ass(path: Path, transcript: dict, start: float, end: float,
                   presentation: ClipPresentation, *, width: int = 720, height: int = 1280,
                   keywords: list[str] | None = None, title: str = "",
                   cta: str = "") -> dict:
    cues = clip_captions(transcript, start, end,
                         max_em=line_budget(width, height, presentation.preset))
    config = Packaging(preset=presentation.preset, caption_mode=presentation.caption_mode,
                       badge=presentation.badge, keywords=list(keywords or []),
                       title=title, cta=cta)
    if config.caption_mode != "off" and not cues:
        raise ValueError("This candidate has no alignable captions; a captioned export cannot be generated")
    fallback = write_ass(path, config, cues, width, height, end - start)
    return {"caption_mode": config.caption_mode, "caption_lines": len(cues),
            "unaligned_lines": fallback, "presentation": presentation.model_dump(),
            "width": width, "height": height}


def write_clip_srt(path: Path, transcript: dict, start: float, end: float):
    rows = clip_captions(transcript, start, end)
    path.write_text("".join(f"{i}\n{to_srt_time(cue['start'])} --> {to_srt_time(cue['end'])}\n{cue['text'].strip()}\n\n"
                            for i, cue in enumerate(rows, 1)), encoding="utf-8")
