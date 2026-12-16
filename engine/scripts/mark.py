#!/usr/bin/env python3
"""LLM 语义打点 v2：DeepSeek 结构化输出删除建议，按类别 + 置信度过滤。

设计原则（对齐三层时间模型）：
- AI 只输出"源时间区间 + 动作类别 + 置信度"，绝不直接拼画面
- 宁可少删，不可错删：四类阈值不同，拿不准一律保留
- 删除区间两端各保留 handle（默认 0.1s ≈ 3 帧/30fps）

输入:  transcript.txt  —— 每行格式 [mm:ss.mmm] 文本
输出:  cuts.json       —— [{"start": 秒, "end": 秒, "category": 类别, "reason": 原因}]

用法: DEEPSEEK_API_KEY=sk-xxx python3 mark.py transcript.txt cuts.json [阈值前缀]
"""
import json
import os
import re
import sys
import urllib.request
import urllib.error
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

PROMPT_VERSION = "source-interval-review-v3"


class SuggestedCut(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    category: Literal["filler", "restart", "pause", "junk"]
    confidence: float = Field(ge=0, le=1)
    reason: str = Field(max_length=500)


class MarkResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    cuts: list[SuggestedCut] = Field(default_factory=list, max_length=300)

PROMPT = """你是视频剪辑师。下面是口播视频的语音识别文本（带时间戳）。
任务：找出需要删除的片段，分为四类：
- filler: 口水词（嗯、啊、那个、然后然后等无信息量音节）
- restart: 重复重启（同一句话说了两遍以上，或改口后原说法作废）
- pause: 超过 1 秒的停顿、空白
- junk: 与主题无关的跑题、长时间沉默中的杂音段

对每段给出置信度 confidence（0~1 的小数）。
输出严格 JSON：{"cuts": [{"start": 开始秒数, "end": 结束秒数, "category": "filler|restart|pause|junk", "confidence": 0.9, "reason": "一句话原因"}]}
规则：
1. 时间用秒为单位的小数
2. 拿不准的一律不输出，宁可少删
3. 只在完整语义单元边界切，不要把一句话从中间切开
4. 只输出 JSON，不要其他文字

文本：
%s"""

# 分类置信度阈值：filler 可以稍高才删；junk 主观最强，阈值最高
DEFAULT_THRESHOLDS = {"filler": 0.85, "restart": 0.85, "pause": 0.75, "junk": 0.9}


def load_transcript(path: str) -> str:
    with open(path, encoding="utf-8") as f:
        return f.read().strip()


DEFAULT_MODEL = "deepseek-flash"  # deepseek-chat / deepseek-reasoner were retired on 2026-07-24


def deepseek_model() -> str:
    return os.environ.get("DEEPSEEK_MODEL", "").strip() or DEFAULT_MODEL


def call_deepseek_units(prompt: str, api_key: str | None = None) -> dict:
    api_key = (api_key or os.environ.get("DEEPSEEK_API_KEY", "")).strip()
    if not api_key:
        raise ValueError("No DeepSeek API key is configured")
    body = json.dumps({
        "model": deepseek_model(),
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.1,
        "response_format": {"type": "json_object"},
        # deepseek-flash defaults to thinking mode; reasoning consumes the
        # output budget and leaves content empty, which breaks JSON parsing.
        "thinking": {"type": "disabled"},
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://api.deepseek.com/chat/completions",
        data=body,
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        content = (payload["choices"][0]["message"].get("content") or "").strip()
        if not content:
            raise ValueError("DeepSeek returned an empty answer; check the thinking-mode setting")
        return json.loads(content)
    except urllib.error.HTTPError as exc:
        try:
            detail = exc.read().decode("utf-8", "replace")[:300].strip()
        except Exception:
            detail = ""
        raise RuntimeError(f"DeepSeek request failed with {exc.code}: {detail or exc.reason}") from exc
    except (urllib.error.URLError, KeyError, ValueError) as exc:
        raise RuntimeError(f"DeepSeek request failed: {exc}") from exc


def call_deepseek(text: str) -> dict:
    result = MarkResult.model_validate(call_deepseek_units(PROMPT % text)).model_dump()
    if any(c["end"] <= c["start"] for c in result["cuts"]):
        raise ValueError("建议删除区间必须 start < end")
    return result


def filter_by_confidence(cuts: list, thresholds: dict) -> list:
    """宁可少删：按各类别阈值过滤，拿不准则保留原视频。"""
    kept = []
    for c in cuts:
        cat = c.get("category", "junk")
        conf = float(c.get("confidence", 0))
        if conf >= thresholds.get(cat, 0.9):
            kept.append(c)
        else:
            print(f"  低置信度丢弃 [{cat} {conf:.2f}] {c.get('reason', '')}")
    return kept


def pad(cuts: list, handle: float = 0.1) -> list:
    """缩短删除区间，在两端保留原片的声音和画面。"""
    result = []
    for c in cuts:
        start = round(float(c["start"]) + handle, 3)
        end = round(float(c["end"]) - handle, 3)
        if end > start:
            result.append({
                "start": start,
                "end": end,
                "category": c.get("category", "unknown"),
                "confidence": float(c["confidence"]),
                "reason": c.get("reason", ""),
            })
    return result


def analyze_transcript(transcript: str, thresholds: dict = None) -> list:
    """分析转写并返回经过置信度过滤、补齐 handle 的删除区间。"""
    result = call_deepseek(transcript)
    if not isinstance(result.get("cuts", []), list):
        raise ValueError("DeepSeek 返回格式错误：cuts 必须是数组")
    return pad(filter_by_confidence(result.get("cuts", []), thresholds or DEFAULT_THRESHOLDS))


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit("用法: python3 mark.py <transcript.txt> <cuts.json> [all]")
    transcript_path, out_path = sys.argv[1], sys.argv[2]
    thresholds = dict(DEFAULT_THRESHOLDS)
    if len(sys.argv) == 4:  # 调试用：不过滤，全保留
        thresholds = {k: 0.0 for k in thresholds}

    result = call_deepseek(load_transcript(transcript_path))
    raw_cuts = result.get("cuts", [])
    print(f"LLM 初筛 {len(raw_cuts)} 个删除片段，按阈值过滤：")
    cuts = pad(filter_by_confidence(raw_cuts, thresholds))
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(cuts, f, ensure_ascii=False, indent=2)
    total = sum(c["end"] - c["start"] for c in cuts)
    print(f"最终 {len(cuts)} 个片段，合计 {total:.1f} 秒（含 handle）")
