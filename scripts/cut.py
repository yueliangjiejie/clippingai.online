#!/usr/bin/env python3
"""按删除片段剪切拼接视频（FFmpeg）。

输入: 源视频 + cuts.json（[{"start": 秒, "end": 秒}]）
输出: 成片 mp4 + 时长对比打印

用法: python3 cut.py input.mp4 cuts.json output.mp4 [subtitles.srt]
"""
import json
import os
import re
import shutil
import subprocess
import sys

FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = os.environ.get("FFPROBE_PATH") or shutil.which("ffprobe") or "ffprobe"


def duration_of(path: str) -> float:
    out = subprocess.check_output([
        FFPROBE, "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", path,
    ])
    return float(out.decode().strip())


def keep_segments(duration: float, cuts: list) -> list:
    """取删除片段的补集，得到需要保留的区间"""
    raw = sorted((max(0.0, float(c["start"])), min(duration, float(c["end"]))) for c in cuts)
    cuts = []
    for s, e in raw:
        if e <= s:
            continue
        if cuts and s <= cuts[-1][1]:
            cuts[-1] = (cuts[-1][0], max(cuts[-1][1], e))
        else:
            cuts.append((s, e))
    kept, pos = [], 0.0
    for s, e in cuts:
        if s > pos:
            kept.append((pos, s))
        pos = max(pos, e)
    if pos < duration:
        kept.append((pos, duration))
    return kept


def parse_srt(path: str) -> list:
    content = open(path, encoding="utf-8").read()
    rows = []
    for block in re.split(r"\n\s*\n", content.strip()):
        lines = block.splitlines()
        if len(lines) < 3 or "-->" not in lines[1]:
            continue
        start, end = lines[1].split("-->")
        def seconds(value):
            h, m, s = value.strip().replace(",", ".").split(":")
            return int(h) * 3600 + int(m) * 60 + float(s)
        rows.append((seconds(start), seconds(end), "".join(lines[2:])))
    return rows


def escape_drawtext(value: str) -> str:
    return value.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'").replace("%", "\\%")


def main():
    if len(sys.argv) not in (4, 5):
        sys.exit("用法: python3 cut.py <input.mp4> <cuts.json> <output.mp4> [subtitles.srt]")
    video, cuts_json, out = sys.argv[1], sys.argv[2], sys.argv[3]

    duration = duration_of(video)
    with open(cuts_json, encoding="utf-8") as f:
        cuts = json.load(f)
    kept = keep_segments(duration, cuts)
    if not kept:
        sys.exit("没有保留片段（删除区间覆盖了整个视频）")

    parts, ins = [], []
    for i, (s, e) in enumerate(kept):
        # 音频和画面始终由同一组源区间裁切，音频片段驱动拼接顺序。
        parts.append(f"[0:a]atrim=start={s}:end={e},asetpts=PTS-STARTPTS[a{i}]")
        parts.append(f"[0:v]trim=start={s}:end={e},setpts=PTS-STARTPTS[v{i}]")
        ins.append(f"[v{i}][a{i}]")
    parts.append("".join(ins) + f"concat=n={len(kept)}:v=1:a=1[v][a]")

    if len(sys.argv) == 5:
        filters = subprocess.check_output([FFMPEG, "-hide_banner", "-filters"], stderr=subprocess.DEVNULL, text=True)
        if re.search(r"\bsubtitles\s+V->V\b", filters):
            srt = os.path.abspath(sys.argv[4]).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
            fonts = os.environ.get("AI_CUT_FONTS_DIR", "/System/Library/Fonts" if sys.platform == "darwin" else "")
            fontname = os.environ.get("AI_CUT_FONT_NAME", "Heiti SC" if sys.platform == "darwin" else "Noto Sans CJK SC")
            fontopt = f":fontsdir='{fonts}'" if fonts else ""
            parts.append(f"[v]subtitles='{srt}'{fontopt}:force_style='FontName={fontname},FontSize=22,Outline=2,Alignment=2,MarginV=28'[vo]")
        elif re.search(r"\bdrawtext\s+V->V", filters):
            chain = "[v]"
            for i, (start, end, text) in enumerate(parse_srt(sys.argv[4])):
                label = f"sub{i}"
                parts.append(f"{chain}drawtext=text='{escape_drawtext(text)}':fontcolor=white:fontsize=32:borderw=2:bordercolor=black:x=(w-text_w)/2:y=h*0.78:enable='between(t,{start:.3f},{end:.3f})'[{label}]")
                chain = f"[{label}]"
            if chain == "[v]":
                parts.append("[v]null[vo]")
            else:
                parts.append(f"{chain}null[vo]")
        else:
            sys.exit("此 FFmpeg 未编译 subtitles 或 drawtext 滤镜，无法烧录字幕")
        video_map = "[vo]"
    else:
        video_map = "[v]"

    cmd = [
        FFMPEG, "-y", "-i", video,
        "-filter_complex", ";".join(parts),
        "-map", video_map, "-map", "[a]",
        "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", out,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode:
        sys.exit(result.stderr[-3000:])
    out_dur = duration_of(out)
    print(f"原时长 {duration:.1f}s → 成片 {out_dur:.1f}s，删减 {duration - out_dur:.1f}s")


if __name__ == "__main__":
    main()
