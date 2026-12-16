"""Offline visual fallback for the reviewed and queued WorkBuddy clip paths."""
import re
import subprocess

import numpy as np

import asr_engine
from media_tools import FFMPEG


def clip_transcript(source, info, cache, language):
    if info.get("has_audio"):
        try:
            result, cached = asr_engine.transcribe(source, cache, language)
        except asr_engine.NoSpeech:
            pass
        else:
            text = " ".join(s["text"] for s in result["segments"])
            if re.search(r"\w", re.sub(r"[\[(（【]\s*(music|instrumental|applause|silence|background music|音乐|音樂|伴奏|掌声)\s*[\])）】]", "", text, flags=re.I)):
                return result, cached
    return {"precision": "none", "segments": [], "source": "visual"}, False


def _decode(source, *args):
    return subprocess.check_output([FFMPEG, "-v", "error", "-nostdin", "-i", str(source), *args, "pipe:1"])


def _beat_grid(source):
    # 10 ms windows. A regular train of strong attacks must support both phase and tempo.
    samples = np.frombuffer(_decode(source, "-vn", "-ac", "1", "-ar", "2000",
                                     "-f", "s16le"), dtype="<i2")
    if len(samples) < 4800:
        return None
    wave = samples[:len(samples)//20*20].reshape(-1, 20).astype(np.float32) / 32768
    energy = np.linalg.norm(wave, axis=1)
    bass = np.linalg.norm(wave.reshape(-1, 4, 5).mean(axis=2), axis=1)
    onset = np.maximum(0, np.diff(energy, prepend=0)) + 6*np.maximum(0, np.diff(bass, prepend=0))
    power = np.sum(onset**2)
    if power / len(onset) < 1e-5:
        return None
    peaks = np.maximum.reduce([onset, np.r_[0, onset[:-1]], np.r_[onset[1:], 0]])
    best, grid = 0, None
    for bpm in range(75, 179):
        step = 6000 / bpm
        lag = round(step)
        corr = np.sum(onset[:-lag] * peaks[lag:]) / power
        if corr < .15:
            continue
        for phase in range(round(step)):
            ticks = np.rint(np.arange(phase, len(peaks)-.5, step)).astype(int)
            strength = peaks[ticks]
            if np.count_nonzero(strength**2 > power/len(onset)) < max(4, len(ticks)*.45):
                continue
            score = strength.mean()*corr**.5
            if score > best:
                best, grid = score, (bpm, phase/100)
    return grid


def motion_candidates(source, info, limit=24):
    duration = float(info["duration"])
    if duration <= 0:
        raise ValueError("Video duration is unavailable")
    rate = min(8, 2400/duration)
    raw = _decode(source, "-an", "-vf", f"fps={rate},scale=64:64", "-frames:v", "2400",
                  "-pix_fmt", "gray", "-f", "rawvideo")
    frames = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 64, 64)
    if len(frames) < 1:
        raise ValueError("No video frames decoded")
    delta = np.diff(frames.astype(np.int16), axis=0)
    delta -= np.rint(delta.mean(axis=(1, 2), keepdims=True)).astype(np.int16)
    motion = np.clip(np.abs(delta)-5, 0, 64).mean(axis=(1, 2))
    texture = np.abs(np.diff(frames[1:].astype(np.int16), axis=2)).mean(axis=(1, 2))
    cumulative = np.r_[0, 0, (motion*np.minimum(1, texture/8)).cumsum()]
    grid = _beat_grid(source) if info["has_audio"] else None
    bpm, first = grid or (None, 0)
    step = 60/bpm if bpm else 1/rate
    length = min(limit, duration*(.8 if duration < 25 else .45))
    if bpm:
        length = max(1, round(length/step))*step
    windows = []
    if duration >= 2 and cumulative[-1] > 0:
        for t in np.arange(first, duration-length+1e-6, step):
            a, b = int(t*rate), min(len(frames), round((t+length)*rate))
            windows.append(((cumulative[b]-cumulative[a])/max(1, b-a), float(t), min(float(t+length), duration)))
    if not windows:
        windows = [(0, 0, duration)]
        bpm = None
    result = []
    for strength, start, end in sorted(windows, reverse=True):
        if any(item["start"] < end and item["end"] > start for item in result):
            continue
        result.append({"id": f"clip-{len(result)+1:02}", "start": round(start, 3), "end": round(end, 3),
                       "hook": "other", "source": "visual", "bpm": bpm, "activity": float(strength),
                       "excerpt": "", "rationale": f"Motion cut at {bpm} BPM" if bpm else
                       ("Motion highlight" if strength else "Full video, little motion")})
        if len(result) >= 5:
            break
    return result
