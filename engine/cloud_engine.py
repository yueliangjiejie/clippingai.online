#!/usr/bin/env python3
"""WorkBuddy side of the Shipsite paid cloud-video lane.

Shipsite owns the storefront and the job queue. This module is the engine it
calls: it claims a queued job over HTTP, downloads the source video from the
presigned R2 URL, runs ClippingAI's real local pipeline (faster-whisper ASR ->
highlight selection -> 9:16 vertical render with burned-in captions), uploads
the finished MP4 to the presigned output URL, and reports the result back.

It deliberately does not import app.py or share its request path: it is a
standalone worker driven by ``python3 cloud_engine.py`` (one job) or with
``--loop`` (poll forever). Existing /clips and /jobs behaviour is untouched.

Contract (from Shipsite backend/cloud.mjs, 2026-12):
  POST {base}/api/cloud/engine/claim   Bearer CLOUD_ENGINE_TOKEN
      -> { ok, job: null | { id, language, duration_seconds, spec,
                             source:{key,url}, output:{key,put_url} } }
  PUT  output.put_url                  raw MP4 bytes (direct to R2, no Worker)
  POST {base}/api/cloud/engine/complete Bearer CLOUD_ENGINE_TOKEN
      -> { jobId, ok:true, outputSizeBytes } | { jobId, ok:false, error }

Billing is computed by Shipsite from the input duration; the engine never
invents a number and only reports the real byte size of the file it uploaded.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from media_tools import FFMPEG  # noqa: E402
from batch_mix import probe  # noqa: E402
from clipper_service import (ClipPresentation, generate_packaging,  # noqa: E402
                            write_clip_ass, write_clip_srt)
from subject_tracking import render_tracked, OUT_W, OUT_H  # noqa: E402
import asr_engine  # noqa: E402

DEFAULT_BASE = os.environ.get("SHIPSITE_CLOUD_BASE", "").rstrip("/")
DEFAULT_TOKEN = os.environ.get("CLOUD_ENGINE_TOKEN", "")
POLL_SECONDS = int(os.environ.get("CLOUD_ENGINE_POLL_SECONDS", "5"))
MAX_SOURCE_BYTES = int(os.environ.get("CLOUD_ENGINE_MAX_SOURCE_BYTES", str(8 * 1024**3)))
CLIP_SECONDS = int(os.environ.get("CLOUD_ENGINE_CLIP_SECONDS", "60"))
# clear / bright / vlog — the site's own caption presets.
PRESET = os.environ.get("CLOUD_ENGINE_PRESET", "clear")
# Fade in/out at the clip edges; 0 disables the transition.
TRANSITION_SECONDS = float(os.environ.get("CLOUD_ENGINE_FADE_SECONDS", "0.25"))
# Generate a hook title / badge / CTA from the clip's own words (needs a key).
AUTO_PACKAGING = os.environ.get("CLOUD_ENGINE_AUTO_PACKAGING", "1") not in {"0", "false", "no"}


class EngineError(RuntimeError):
    pass


def _api(base: str, token: str, path: str, payload: dict | None = None) -> dict:
    url = f"{base}{path}"
    data = json.dumps(payload).encode() if payload is not None else b"{}"
    req = urllib.request.Request(url, data=data, method="POST", headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "clippingai-cloud-engine/1.0",
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = resp.read(1_000_000)
    except urllib.error.HTTPError as exc:
        raise EngineError(f"{path} HTTP {exc.code}: {exc.read(2000).decode(errors='replace')}") from exc
    try:
        result = json.loads(body)
    except ValueError as exc:
        raise EngineError(f"{path} returned non-JSON") from exc
    if not result.get("ok"):
        raise EngineError(f"{path} rejected: {result.get('error', result)}")
    return result


def claim(base: str, token: str) -> dict | None:
    result = _api(base, token, "/api/cloud/engine/claim")
    return result.get("job")


def download(url: str, destination: Path) -> int:
    """Stream a presigned R2 GET to disk; never buffer a multi-GB source in RAM."""
    req = urllib.request.Request(url, method="GET", headers={"User-Agent": "clippingai-cloud-engine/1.0"})
    total = 0
    with urllib.request.urlopen(req, timeout=120) as resp, destination.open("wb") as out:
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_SOURCE_BYTES:
                raise EngineError("source exceeds engine size limit")
            out.write(chunk)
    if total == 0:
        raise EngineError("source download was empty")
    return total


def upload(url: str, path: Path) -> int:
    """PUT the finished MP4 straight to R2; the Worker body limit never applies."""
    size = path.stat().st_size
    req = urllib.request.Request(url, data=path.read_bytes(), method="PUT", headers={
        "Content-Type": "video/mp4", "User-Agent": "clippingai-cloud-engine/1.0",
    })
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            if resp.status not in (200, 201, 204):
                raise EngineError(f"output upload HTTP {resp.status}")
    except urllib.error.HTTPError as exc:
        raise EngineError(f"output upload HTTP {exc.code}: {exc.read(2000).decode(errors='replace')}") from exc
    return size


def complete(base: str, token: str, job_id: str, *, ok: bool,
             output_size_bytes: int = 0, error: str = "") -> dict:
    payload = {"jobId": job_id, "ok": bool(ok)}
    if ok:
        payload["outputSizeBytes"] = int(output_size_bytes)
    else:
        payload["error"] = str(error)[:500]
    return _api(base, token, "/api/cloud/engine/complete", payload)


_HOOK_MARKERS = ("?", "？", "why", "how", "what if", "here is", "here's", "the secret",
                 "most people", "nobody", "stop", "never", "always", "为什么", "如何", "怎么",
                 "很多人", "其实", "记住", "千万")
_CLOSE_MARKERS = ("so ", "that's why", "in short", "the point", "bottom line", "所以", "因此",
                  "总之", "一句话", "最后")


def _semantic_candidate(transcript: dict, duration: float) -> tuple[tuple[float, float], dict] | None:
    """Ask DeepSeek for the strongest self-contained moment; None when unavailable.

    Uses the site's own suggest() so hook/rationale stay consistent with /clips.
    Never fabricates a selection: a missing key, a network error or an empty
    result returns None and the caller falls back to rule-based picking.
    """
    try:
        from clipper_service import suggest
        candidates, provider = suggest(transcript)
    except Exception:  # noqa: BLE001 - a paid lane must not die on an LLM hiccup
        return None
    if provider != "deepseek" or not candidates:
        return None
    usable = []
    for candidate in candidates:
        start, end = float(candidate.get("start", -1)), float(candidate.get("end", -1))
        if not (0 <= start < end <= duration) or end - start < 10:
            continue
        usable.append((candidate, start, end))
    if not usable:
        return None
    # Prefer the model's own hook classification, then the longest complete thought.
    rank = {"question": 4, "opinion": 4, "story": 3, "tip": 3, "result": 3, "other": 1}
    best, start, end = max(usable, key=lambda item: (rank.get(item[0].get("hook", "other"), 1),
                                                     item[2] - item[1]))
    info = {"provider": "deepseek", "hook": best.get("hook", "other"),
            "rationale": best.get("rationale", ""), "id": best.get("id", "")}
    return (start, end), info


def _pick_clip(transcript: dict, duration: float, target: int) -> tuple[float, float]:
    """Choose the strongest self-contained window: hook opening, complete sentences, a landing.

    Rule-based and explainable — no claim of model-based semantic ranking. Scores
    candidate windows that start and end on sentence boundaries, rewarding a hook
    in the first sentence, a closing statement near the end, and speech density,
    while penalising windows that cut a sentence in half.
    """
    segments = [s for s in transcript.get("segments", []) if s.get("end", 0) > s.get("start", 0)]
    if not segments:
        raise EngineError("no speech segments to clip")
    target = min(target, max(10, duration))

    def text_of(seg: dict) -> str:
        return str(seg.get("text", "")).strip()

    best, best_score = None, float("-inf")
    for i, first in enumerate(segments):
        start = max(0.0, float(first["start"]))
        if duration - start < 10:
            break
        # Extend over whole segments so no sentence is cut mid-way.
        j, end = i, start
        while j < len(segments):
            candidate_end = min(duration, float(segments[j]["end"]))
            if candidate_end - start > target and j > i:
                break
            end = candidate_end
            j += 1
        if end - start < 10:
            continue
        window = segments[i:j]
        words = [w for s in window for w in (s.get("words") or [s])]
        density = len(words) / max(1.0, end - start)

        opening = text_of(window[0]).lower()
        closing = text_of(window[-1]).lower()
        score = density
        if any(m in opening for m in _HOOK_MARKERS):
            score += 1.5
        if any(m in closing for m in _CLOSE_MARKERS):
            score += 1.0
        # A window that ends on terminal punctuation reads as complete.
        if closing.endswith((".", "!", "?", "。", "！", "？")):
            score += 0.75
        # Mid-sentence starts sound abrupt.
        if not opening and not text_of(window[0]):
            score -= 0.5
        # Mild preference for earlier material, where a hook usually sits.
        score -= i * 0.01
        if score > best_score:
            best, best_score = (start, end), score

    if not best:
        start = max(0.0, float(segments[0]["start"]))
        best = (start, min(duration, start + target))
    return best


def process(source: Path, workdir: Path, language: str, target: int, reserved_seconds: float | None = None) -> tuple[Path, dict]:
    """Real pipeline: transcribe -> pick a window -> tracked 9:16 render at 1080p."""
    info = probe(source)
    from motion_clips import clip_transcript, motion_candidates
    duration = float(info.get("duration", 0))
    if duration <= 0:
        raise EngineError("source video has no duration")

    if reserved_seconds is not None and math.ceil(duration / 60) != math.ceil(reserved_seconds / 60):
        raise EngineError("source duration differs from reserved minutes")

    transcript, _ = clip_transcript(source, info, workdir / "asr-cache", language or None)
    visual = not transcript["segments"]

    semantic = None if visual else _semantic_candidate(transcript, duration)
    if visual:
        candidate = motion_candidates(source, info, target)[0]
        start, end = candidate["start"], candidate["end"]
        selection = {"provider":"visual", "method":"motion", "bpm":candidate["bpm"]}
    elif semantic is not None:
        (start, end), selection = semantic
        selection["method"] = "deepseek_semantic"
    else:
        start, end = _pick_clip(transcript, duration, target)
        selection = {"provider": "rules", "method": "rule_based",
                     "hook": "", "rationale": ""}

    packaging = (generate_packaging(transcript, start, end, width=OUT_W, height=OUT_H,
                                    preset=PRESET) if AUTO_PACKAGING and not visual else
                 {"title": "", "badge": "", "cta": "", "source": "disabled"})

    # Word-level highlighted ASS at the real output resolution: this is what makes
    # the clip read as a finished short rather than a raw cut with plain text.
    ass = workdir / "clip.ass"
    presentation = ClipPresentation(preset=PRESET, caption_mode="off" if visual else "word", framing="center",
                                    badge=packaging["badge"][:12])
    caption_report = write_clip_ass(ass, transcript, start, end, presentation,
                                    width=OUT_W, height=OUT_H,
                                    title=packaging["title"], cta=packaging["cta"])
    output = workdir / "clip-01-9x16.mp4"
    speech = sorted((float(w["start"]), float(w["end"])) for segment in transcript["segments"]
                    for w in (segment.get("words") or [segment]) if w["end"] >= start and w["start"] <= end)
    report = render_tracked(source, output, ass, start, end, speech=speech,
                            width=OUT_W, height=OUT_H, fade=TRANSITION_SECONDS)
    report["captions"] = caption_report
    report["selection"] = {"start": round(start, 3), "end": round(end, 3),
                           "preset": PRESET, **selection}
    report["packaging"] = packaging
    report["transition"] = {"fade_seconds": TRANSITION_SECONDS}

    if not output.exists() or output.stat().st_size == 0:
        raise EngineError("renderer produced no file")
    check = subprocess.run([FFMPEG, "-v", "error", "-xerror", "-i", str(output), "-f", "null", "-"],
                           capture_output=True, text=True)
    if check.returncode != 0:
        raise EngineError(f"rendered MP4 failed decode check: {check.stderr[-500:]}")
    measured = probe(output)
    if info["has_audio"] != measured["has_audio"]:
        raise EngineError("rendered audio track does not match the source")
    if measured.get("width", 0) > measured.get("height", 1):
        raise EngineError("rendered clip is not vertical")
    return output, report


def run_one(base: str, token: str) -> bool:
    """Claim and process at most one job. Returns True if a job was handled."""
    job = claim(base, token)
    if not job:
        return False
    job_id = str(job["id"])
    workdir = Path(tempfile.mkdtemp(prefix="clippingai-engine-"))
    stop = threading.Event()

    def heartbeat():
        while not stop.wait(40):
            try:
                _api(base, token, "/api/cloud/engine/heartbeat", {"jobId": job_id})
            except (OSError, EngineError):
                print("[engine] heartbeat failed", flush=True)

    threading.Thread(target=heartbeat, daemon=True).start()
    try:
        source = workdir / "source.mp4"
        download(job["source"]["url"], source)
        result, report = process(source, workdir, str(job.get("language") or ""), CLIP_SECONDS, float(job["duration_seconds"]))
        size = upload(job["output"]["put_url"], result)
        complete(base, token, job_id, ok=True, output_size_bytes=size)
        print(f"[engine] job {job_id} done: {size} bytes "
              f"{report['width']}x{report['height']} {report['framing']} "
              f"group={report.get('group_frames',0)} solo={report.get('speaker_frames',0)}", flush=True)
    except Exception as exc:  # noqa: BLE001 - the queue needs a terminal report
        message = type(exc).__name__
        complete(base, token, job_id, ok=False, error=message)
        print(f"[engine] job {job_id} failed: {message}", flush=True)
    finally:
        stop.set()
        shutil.rmtree(workdir, ignore_errors=True)
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="WorkBuddy engine for the Shipsite paid cloud-video lane")
    parser.add_argument("--base", default=DEFAULT_BASE, help="Shipsite origin, e.g. https://site.workers.dev")
    parser.add_argument("--token", default=DEFAULT_TOKEN, help="CLOUD_ENGINE_TOKEN value")
    parser.add_argument("--loop", action="store_true", help="poll continuously")
    parser.add_argument("--once", action="store_true", help="handle at most one job then exit")
    args = parser.parse_args()
    if not args.base or not args.token:
        print("Set SHIPSITE_CLOUD_BASE and CLOUD_ENGINE_TOKEN (or pass --base/--token).", file=sys.stderr)
        return 2
    while True:
        handled = run_one(args.base, args.token)
        if not args.loop:
            if args.once and not handled:
                print("[engine] no queued job", flush=True)
            return 0
        time.sleep(0 if handled else POLL_SECONDS)


if __name__ == "__main__":
    raise SystemExit(main())
