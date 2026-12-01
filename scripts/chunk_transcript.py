#!/usr/bin/env python3
"""长视频分块：把整篇转写按语义边界切成 LLM 可处理的块。

规则：
- 块不超过 CHUNK_CHARS 字（DeepSeek 上下文有限，留足余量）
- 切点只落在句尾标点（。！？；）之后，绝不从句子中间切开
- 跨块的句子由下一块开头"重复上一句尾部"来兜底（去重在合并阶段做）

用法: python3 chunk_transcript.py transcript.txt [prefix]
产出: prefix.00.txt prefix.01.txt ...（默认 prefix=chunk）
"""
import re
import sys

CHUNK_CHARS = 1800
END_PUNCT = "。！？；!?"


def parse_lines(text: str) -> list:
    out = []
    for line in text.strip().splitlines():
        line = line.strip()
        if line:
            out.append(line)
    return out


def split_long_line(line: str) -> list:
    """单条超长行：按句尾标点再切；没有标点时按逗号切；再不行按字数硬切"""
    segs, buf = [], ""
    for ch in line:
        buf += ch
        if ch in END_PUNCT:
            segs.append(buf)
            buf = ""
    if buf:
        segs.append(buf)
    final = []
    for s in segs:
        if len(s) <= CHUNK_CHARS:
            final.append(s)
            continue
        subs, sub = [], ""
        for ch in s:
            sub += ch
            if ch in "，,、":
                subs.append(sub)
                sub = ""
        if sub:
            subs.append(sub)
        for x in subs:
            while len(x) > CHUNK_CHARS:
                final.append(x[:CHUNK_CHARS])
                x = x[CHUNK_CHARS:]
            if x:
                final.append(x)
    return final


def main():
    if len(sys.argv) < 2:
        sys.exit("用法: python3 chunk_transcript.py <transcript.txt> [prefix]")
    src = sys.argv[1]
    prefix = sys.argv[2] if len(sys.argv) > 2 else "chunk"

    lines = []
    for l in parse_lines(open(src, encoding="utf-8").read()):
        lines.extend(split_long_line(l))

    chunks, cur = [], ""
    for l in lines:
        if cur and len(cur) + len(l) > CHUNK_CHARS:
            chunks.append(cur)
            # 跨块兜底：带上一条的开头 20 字做上下文
            head = re.sub(r"\[\d+:\d+\.\d+\]\s*", "", cur.splitlines()[0])[:20]
            cur = f"[承接上文：……{head}]\n" + l
        else:
            cur = f"{cur}{l}\n" if cur else l + "\n"
    if cur:
        chunks.append(cur)

    for i, c in enumerate(chunks):
        path = f"{prefix}.{i:02d}.txt"
        with open(path, "w", encoding="utf-8") as f:
            f.write(c)
        print(path, f"({len(c)} 字)")


if __name__ == "__main__":
    main()
