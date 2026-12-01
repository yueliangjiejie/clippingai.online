#!/bin/bash
# 修补引擎可行性验证（零依赖版）：FFmpeg delogo 去水印
# 流程：生成无水印底片(ground truth) → 加模拟水印 → delogo 修补 → PSNR 对比
# 底片用的是高纹理测试图，故意选"难 case"：纹理越均匀修补越干净

FF=/opt/homebrew/bin/ffmpeg
DIR="$(cd "$(dirname "$0")/.." && pwd)/sample"
DUR=8
WM_X=440; WM_Y=1180; WM_W=230; WM_H=46   # 模拟水印的矩形区域

mkdir -p "$DIR/repair"
echo "== [1/4] 生成无水印底片 =="
"$FF" -y -f lavfi -i "testsrc2=size=720x1280:rate=30:duration=$DUR" \
  -f lavfi -i "sine=frequency=440:duration=$DUR" \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac \
  "$DIR/repair/clean.mp4" -loglevel error

echo "== [2/4] 加模拟水印 =="
"$FF" -y -i "$DIR/repair/clean.mp4" \
  -vf "drawbox=x=$WM_X:y=$WM_Y:w=$WM_W:h=$WM_H:color=white@0.7:t=fill" \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p \
  "$DIR/repair/watermarked.mp4" -loglevel error

echo "== [3/4] delogo 修补 =="
"$FF" -y -i "$DIR/repair/watermarked.mp4" \
  -vf "delogo=x=$((WM_X-5)):y=$((WM_Y-5)):w=$((WM_W+10)):h=$((WM_H+10))" \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p \
  "$DIR/repair/fixed.mp4" -loglevel error

echo "== [4/4] PSNR 对比（fixed vs 无水印底片）=="
"$FF" -i "$DIR/repair/fixed.mp4" -i "$DIR/repair/clean.mp4" \
  -lavfi psnr -f null - 2>&1 | grep -o "average:[0-9.]*" | tail -1

echo "产物：$DIR/repair/ 下 clean / watermarked / fixed 三段视频"
