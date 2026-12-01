#!/usr/bin/env python3
"""评测器：对比 AI 删除结果与人工标注的黄金集，输出 precision / recall / 误删清单。

precision 衡量删除建议中正确的比例；误删还须检查越界删除秒数与必留区间。
recall 低一点没关系（残留的让用户手动删），precision 必须高。

输入:  gold.json（人工标注的应删片段） AI 输出的 cuts.json
输出: 终端报告 + mismatch.txt（误删/漏删明细，用于人工过目）

用法: python3 eval.py gold.json cuts.json [prev]
"""
import json
import math
import sys


def iou(a: dict, b: dict) -> float:
    s = max(a["start"], b["start"])
    e = min(a["end"], b["end"])
    inter = max(0.0, e - s)
    union = max(a["end"], b["end"]) - min(a["start"], b["start"])
    return inter / max(union, 1e-6)


def evaluate(gold: list, pred: list, threshold: float = 0.5) -> dict:
    if not 0 < threshold <= 1:
        raise ValueError("IoU阈值须为0–1")
    for interval in gold+pred:
        if not all(math.isfinite(interval[k]) for k in ('start','end')) or not 0 <= interval['start'] < interval['end']:
            raise ValueError("评测区间须为有效源时间")
    matched_gold = set()
    false_pos, false_neg = [], []
    for p in pred:
        best, best_j = 0.0, -1
        for j, g in enumerate(gold):
            if j in matched_gold:
                continue
            v = iou(p, g) if p.get('category') == g.get('category') else 0
            if v > best:
                best, best_j = v, j
        if best >= threshold:
            matched_gold.add(best_j)
        else:
            false_pos.append(p)
    for j, g in enumerate(gold):
        if j not in matched_gold:
            false_neg.append(g)
    tp = len(matched_gold)
    def merged(intervals):
        result = []
        for start,end in sorted((c['start'],c['end']) for c in intervals):
            if result and start <= result[-1][1]:
                result[-1][1] = max(result[-1][1],end)
            else:
                result.append([start,end])
        return result
    gs,ps = merged(gold),merged(pred)
    overlap = sum(max(0,min(b,d)-max(a,c)) for a,b in gs for c,d in ps)
    gd,pd = sum(b-a for a,b in gs),sum(b-a for a,b in ps)
    return {
        "precision": tp / len(pred) if pred else None,
        "recall": tp / len(gold) if gold else None,
        "tp": tp, "fp": len(false_pos), "fn": len(false_neg),
        "false_pos": false_pos, "false_neg": false_neg,
        "predicted_seconds":pd,"gold_seconds":gd,"correctly_removed_seconds":overlap,
        "overdeleted_seconds":max(0,pd-overlap),
        "duration_precision":overlap/pd if pd else None,"duration_recall":overlap/gd if gd else None,
    }


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit("用法: python3 eval.py <gold.json> <cuts.json> [mismatch.txt]")
    gold = json.load(open(sys.argv[1], encoding="utf-8"))
    pred = json.load(open(sys.argv[2], encoding="utf-8"))
    r = evaluate(gold, pred)

    print(f"黄金片段 {len(gold)} 个，AI 建议 {len(pred)} 个")
    print(f"匹配 {r['tp']} 个 | 误删 {r['fp']} 个 | 漏删 {r['fn']} 个")
    print(f"precision {r['precision']} | recall {r['recall']}")

    out = sys.argv[3] if len(sys.argv) == 4 else "mismatch.txt"
    with open(out, "w", encoding="utf-8") as f:
        f.write("== 误删（AI 建议删、黄金没标，重点排查！）==\n")
        for c in r["false_pos"]:
            f.write(f"[{c['start']}-{c['end']}] {c.get('reason', '')}\n")
        f.write("\n== 漏删（黄金标了、AI 没建议）==\n")
        for c in r["false_neg"]:
            f.write(f"[{c['start']}-{c['end']}] {c.get('reason', '')}\n")
    print(f"明细已写入 {out}")
