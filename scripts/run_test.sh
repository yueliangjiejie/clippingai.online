#!/bin/bash
# AI 快剪验证 · 一键跑测试
# 用法：
#   export DEEPSEEK_API_KEY=sk-xxx
#   export XFYUN_APPID=... XFYUN_API_KEY=... XFYUN_API_SECRET=...
#   ./run_test.sh tests/T1.mp4 tests/T1_transcript.txt
#
# T2~T5 同样：./run_test.sh tests/T2.mp4 tests/T2_transcript.txt

set -e
FF=/opt/homebrew/bin/ffmpeg
HERE="$(cd "$(dirname "$0")/.." && pwd)"

VIDEO=$1
TRANSCRIPT=$2
NAME=$(basename "$VIDEO" .mp4)

if [ -z "$VIDEO" ] || [ -z "$TRANSCRIPT" ]; then
  echo "用法: ./run_test.sh <视频mp4> <转写文本txt>"
  exit 1
fi

echo "== [1/4] 抽音频 =="
"$FF" -y -i "$VIDEO" -vn -ac 1 -ar 16000 "$HERE/out/$NAME.wav" -loglevel error

echo "== [2/4] ASR 转写 =="
# TODO: 讯飞凭证就绪后，在这里调用讯飞听写并把结果写成 transcript 格式
# python3 "$HERE/scripts/asr.py" "$HERE/out/$NAME.wav" > "$TRANSCRIPT"
echo "（跳过，请手动提供 transcript）"

echo "== [3/4] LLM 打点 =="
python3 "$HERE/scripts/mark.py" "$TRANSCRIPT" "$HERE/out/$NAME.cuts.json"

echo "== [4/4] FFmpeg 剪切出片 =="
python3 "$HERE/scripts/cut.py" "$VIDEO" "$HERE/out/$NAME.cuts.json" "$HERE/out/$NAME_done.mp4"

echo "完成：成片在 out/$NAME_done.mp4，删除清单在 out/$NAME.cuts.json"
