#!/usr/bin/env python3
"""字幕重排 + SRT 生成。

ASR 返回的 chunk 不等于上屏字幕行：要按语义 + 标点断句，
每行控制在 15~18 字以内。词级时间戳到位前，行内用线性插值估算字级时间
（口播语速均匀时误差可接受；接入讯飞后替换成真实词级时间戳即可精确高亮）。

输入:  transcript.txt —— 每行 [mm:ss.mmm] 文本
输出:  subtitles.srt

用法: python3 subtitle.py transcript.txt subtitles.srt
"""
import re
import sys
import json

MAX_CHARS = 18  # 每行最多字数
MIN_CHARS = 8   # 太短的行尝试与下一行合并


def parse_transcript(path: str) -> list:
    """每行: (开始秒, 文本)"""
    lines = []
    for raw in open(path, encoding="utf-8"):
        raw = raw.strip()
        if not raw:
            continue
        m = re.match(r"\[(\d+:\d+(?:\.\d+)?)\]\s*(.+)", raw)
        if m:
            mm, ss = m.group(1).split(":")
            lines.append((int(mm) * 60 + float(ss), m.group(2)))
    return lines


def reflow(lines: list, cuts: list = None) -> list:
    """把 ASR chunk 重排成上屏字幕行，返回 [(开始秒, 结束秒, 文本)]"""
    # 先把每个 chunk 按标点切成小句，保证切分落在语义边界
    fragments = []
    for i, (start, text) in enumerate(lines):
        end = lines[i + 1][0] if i + 1 < len(lines) else start + 3.0
        parts = re.split(r"(?<=[，。！？；、])", text)
        parts = [p for p in (p.strip() for p in parts) if p]
        if not parts:
            continue
        # 按字数比例把时间摊到小句
        total_chars = sum(len(p) for p in parts)
        t = start
        for p in parts:
            dur = (end - start) * len(p) / max(total_chars, 1)
            if len(p) <= MAX_CHARS:
                fragments.append((t, t + dur, p))
            else:
                # 无标点但超长的句子：按字数上限硬切，时间均摊
                n = (len(p) + MAX_CHARS - 1) // MAX_CHARS
                for k in range(n):
                    seg = p[k * MAX_CHARS:(k + 1) * MAX_CHARS]
                    t0 = t + dur * k / n
                    fragments.append((t0, t0 + dur / n, seg))
            t += dur

    # 将源时间轴上的删除区间扣除，并压缩到成片时间轴。
    raw_cuts = sorted((max(0.0, float(c["start"])), float(c["end"])) for c in (cuts or []))
    cuts = []
    for start, end in raw_cuts:
        if end <= start:
            continue
        if cuts and start <= cuts[-1][1]:
            cuts[-1] = (cuts[-1][0], max(cuts[-1][1], end))
        else:
            cuts.append((start, end))
    kept = []
    for s, e, text in fragments:
        spans = [(s, e, 0, len(text))]
        for cs, ce in cuts:
            next_spans = []
            for a, b, char_a, char_b in spans:
                span_dur = b - a
                if ce <= a or cs >= b:
                    next_spans.append((a, b, char_a, char_b))
                else:
                    if a < cs:
                        left_end = min(cs, b)
                        left_chars = round((left_end - a) / span_dur * (char_b - char_a)) if span_dur else 0
                        next_spans.append((a, left_end, char_a, char_a + left_chars))
                    if ce < b:
                        right_start = max(ce, a)
                        right_chars = round((right_start - a) / span_dur * (char_b - char_a)) if span_dur else 0
                        next_spans.append((right_start, b, char_a + right_chars, char_b))
            spans = next_spans
        for a, b, char_a, char_b in spans:
            if b <= a:
                continue
            shift = sum(ce - cs for cs, ce in cuts if ce <= a)
            kept_text = text[char_a:char_b]
            if kept_text:
                kept.append((a - shift, b - shift, kept_text))

    # 贪心合并：累积到接近 MAX_CHARS 或语义边界就断行
    rows, cur = [], None
    for s, e, text in kept:
        if cur is None:
            cur = [s, e, text]
            continue
        if len(cur[2]) + len(text) <= MAX_CHARS:
            cur[1] = e
            cur[2] += text
        else:
            rows.append(tuple(cur))
            cur = [s, e, text]
    if cur:
        # 末尾太短就并回上一行
        if len(cur[2]) < MIN_CHARS and rows:
            prev = rows[-1]
            rows[-1] = (prev[0], cur[1], prev[2] + cur[2])
        else:
            rows.append(tuple(cur))
    return rows


def to_srt_time(sec: float) -> str:
    ms = round(sec * 1000)
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit("用法: python3 subtitle.py <transcript.txt> <subtitles.srt> [cuts.json]")
    cuts = json.load(open(sys.argv[3], encoding="utf-8")) if len(sys.argv) == 4 else []
    rows = reflow(parse_transcript(sys.argv[1]), cuts)
    with open(sys.argv[2], "w", encoding="utf-8") as f:
        for i, (s, e, text) in enumerate(rows, 1):
            f.write(f"{i}\n{to_srt_time(s)} --> {to_srt_time(e)}\n{text}\n\n")
    longest = max((len(r[2]) for r in rows), default=0)
    print(f"字幕重排完成：{len(rows)} 行，最长 {longest} 字（上限 {MAX_CHARS}）")
