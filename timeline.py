"""统一源区间、成片区间与字幕映射。"""
import math
import re
from scripts.cut import keep_segments
from scripts.subtitle import to_srt_time


def validate_cuts(cuts, duration):
    if not isinstance(cuts, list) or len(cuts) > 300:
        raise ValueError("删除建议必须是最多300项的数组")
    checked = []
    for cut in cuts:
        start, end = float(cut["start"]), float(cut["end"])
        if not math.isfinite(start) or not math.isfinite(end) or not 0 <= start < end <= duration:
            raise ValueError("删除区间须为有限数字，且 0≤start<end≤源片时长")
        checked.append({**cut, "start": start, "end": end})
    if not keep_segments(duration, checked):
        raise ValueError("不能删除整条素材")
    return checked


def local_suggestions(transcript, duration):
    """保守规则建议，不冒充大模型语义判断；必须人工确认。"""
    words = [w for s in transcript["segments"] for w in s.get("words", [])]
    cuts = []
    for left, right in zip(words, words[1:]):
        if right["start"] - left["end"] > 1:
            cuts.append({"start": left["end"]+.1, "end": right["start"]-.1,
                         "category": "pause", "reason": "词间空白超过1秒，可能是刻意停顿，请试听", "confidence": None})
    for word in words:
        text = re.sub(r"[\s，。！？、,.!?]", "", word["text"])
        if text in {"嗯", "呃", "额"} and word["end"] - word["start"] > .2:
            cuts.append({"start": word["start"]+.1, "end": word["end"]-.1,
                         "category": "filler", "reason": "独立口头音，规则识别，需人工确认", "confidence": None})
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
