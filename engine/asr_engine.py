"""离线 faster-whisper；输出真实词级时间，字级对齐仍不作承诺。"""
import hashlib
import json
import os
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent
_lock = threading.Lock()
_models = {}


def model_path():
    return Path(os.environ.get("AI_CUT_ASR_MODEL", ROOT / "models/faster-whisper-base"))


# Mandarin speech is where the base model is weakest, so prefer a larger local
# model for zh when one is present. English keeps base: it is already solid and
# fast. Both remain overridable through AI_CUT_ASR_MODEL / AI_CUT_ASR_MODEL_ZH.
def model_path_for(language):
    explicit = os.environ.get("AI_CUT_ASR_MODEL", "").strip()
    if explicit:
        return Path(explicit)
    if (language or "").lower().startswith("zh"):
        zh = os.environ.get("AI_CUT_ASR_MODEL_ZH", "").strip()
        if zh:
            return Path(zh)
        for name in ("faster-whisper-large-v3", "faster-whisper-medium"):
            candidate = ROOT / "models" / name
            if (candidate / "model.bin").is_file():
                return candidate
    return ROOT / "models/faster-whisper-base"


def model_name(path):
    return Path(path).name


def available(language=None):
    try:
        import faster_whisper
    except ImportError:
        return False
    return (model_path_for(language) / "model.bin").is_file()


class NoSpeech(ValueError):
    """Audio decoded without a usable spoken transcript."""


def transcribe(video: Path, cache_dir: Path, language="zh"):
    path = model_path_for(language)
    if not (path / "model.bin").is_file():
        raise ValueError("本地 ASR 权重或依赖未安装，请运行 scripts/setup_models.py")
    prompt = ""
    if (ROOT / "hotwords.txt").exists():
        prompt = "、".join(l.strip() for l in (ROOT / "hotwords.txt").read_text().splitlines() if l.strip() and not l.startswith("#"))
    digest = hashlib.sha256()
    with video.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024*1024), b""):
            digest.update(chunk)
    path = path.resolve()
    key = hashlib.sha256((digest.hexdigest() + str(path) + str((path / "model.bin").stat().st_mtime_ns) + language + prompt + "word-v1").encode()).hexdigest()
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / f"{key}.json"
    # 推理序列化，缓存写入也在同一锁内，避免重复烧资源。
    with _lock:
        if target.exists():
            return json.loads(target.read_text()), True
        from faster_whisper import WhisperModel
        import onnxruntime as ort
        ort.disable_telemetry_events()
        if str(path) not in _models:
            _models[str(path)] = WhisperModel(str(path), device="cpu", compute_type="int8", cpu_threads=4)
        segments, info = _models[str(path)].transcribe(str(video), language=language or None,
            word_timestamps=True, vad_filter=True, beam_size=3, initial_prompt=prompt or None)
        rows = [{"start": s.start, "end": s.end, "text": s.text.strip(),
                 "words": [{"start": w.start, "end": w.end, "text": w.word, "probability": w.probability}
                           for w in (s.words or []) if w.end > w.start]} for s in segments]
        result = {"source": f"{model_name(path)}-cpu-int8", "model": model_name(path),
                  "language": info.language, "precision": "word", "segments": rows}
        if not any(row["text"] for row in rows):
            raise NoSpeech("未识别到可用语音，请检查口播声音")
        pending = target.with_suffix(".tmp")
        pending.write_text(json.dumps(result, ensure_ascii=False, indent=2))
        pending.replace(target)
        return result, False
