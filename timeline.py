"""统一源区间、成片区间与字幕映射。"""
import math
import re
from scripts.cut import keep_segments
from scripts.subtitle import to_srt_time


# Only hesitation sounds count as filler. Kept deliberately small so the rule
# never deletes something that carries meaning.
FILLER_WORDS = {"um", "umm", "uh", "uhh", "er", "erm", "ah", "ahh", "eh", "hmm", "hmmm",
                "mm", "mmm", "mhm", "mmhmm", "huh", "uhm", "like", "so", "well", "okay",
                "ok", "right", "you", "know", "i", "mean"}
_CJK_FILLER = re.compile(r"[嗯呃额啊唔哦唉…]+")


def is_filler_only(text):
    """True only when nothing but hesitation sounds remain (English or Chinese)."""
    stripped = text.strip().strip("，。！？、,.!?… ")
    if not stripped:
        return True
    if _CJK_FILLER.fullmatch(stripped):
        return True
    words = re.findall(r"[A-Za-z]+", stripped)
    if not words:
        return False
    leftover = re.sub(r"[A-Za-z\s，。！？、,.!?…']", "", stripped)
    return not leftover and all(word.lower() in FILLER_WORDS for word in words)


def validate_cuts(cuts, duration):
    if not isinstance(cuts, list) or len(cuts) > 300:
        raise ValueError("Cut suggestions must be an array of at most 300 items")
    checked = []
    for cut in cuts:
        start, end = float(cut["start"]), float(cut["end"])
        if not math.isfinite(start) or not math.isfinite(end) or not 0 <= start < end <= duration:
            raise ValueError("Cut ranges must be finite numbers with 0 ≤ start < end ≤ source duration")
        checked.append({**cut, "start": start, "end": end})
    if not keep_segments(duration, checked):
        raise ValueError("The whole recording cannot be cut away")
    return checked


def local_suggestions(transcript, duration):
    """保守规则建议，不冒充大模型语义判断；必须人工确认。"""
    words = [w for s in transcript["segments"] for w in s.get("words", [])]
    cuts = []
    for left, right in zip(words, words[1:]):
        if right["start"] - left["end"] > 1:
            cuts.append({"start": left["end"]+.1, "end": right["start"]-.1,
                         "category": "pause", "reason": "Silence between words over 1 second — may be a deliberate pause, so listen before you cut", "confidence": None})
    for word in words:
        text = re.sub(r"[\s，。！？、,.!?]", "", word["text"])
        if is_filler_only(text) and word["end"] - word["start"] > .2:
            cuts.append({"start": word["start"]+.1, "end": word["end"]-.1,
                         "category": "filler", "reason": "Standalone hesitation sound found by a rule — confirm by ear", "confidence": None})
    return validate_cuts(cuts, duration)


def remap_cues(transcript, cuts, duration):
    cues, target = [], 0.0
    for start, end in keep_segments(duration, cuts):
        row = None
        units = [w for s in transcript["segments"] for w in (s.get("words") or [s])]
        for word in units:
            # 不把一个词的文本复制到剪辑点两侧；只有完整保留的词才出字幕。
            if word["start"] < start or word["end"] > end:
                continue
            s, e, text = target + word["start"] - start, target + word["end"] - start, word["text"]
            if row and len(row[2] + text) <= 18 and s - row[1] < .6:
                row[1], row[2] = e, row[2] + text
            else:
                if row:
                    cues.append(tuple(row))
                row = [s, e, text]
        if row:
            cues.append(tuple(row))
        target += end - start
    return cues


def write_srt(path, cues):
    path.write_text("".join(f"{i}\n{to_srt_time(s)} --> {to_srt_time(e)}\n{text.strip()}\n\n"
                            for i, (s, e, text) in enumerate(cues, 1)), encoding="utf-8")
