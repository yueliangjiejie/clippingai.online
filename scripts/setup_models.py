#!/usr/bin/env python3
"""下载至项目目录；不收集或上传用户素材。"""
import os
import argparse
import urllib.request
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault("HF_HOME", str(ROOT / ".cache/huggingface"))
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
parser=argparse.ArgumentParser()
parser.add_argument('--super-resolution',action='store_true',help='只下载学习型图片超分模型')
args=parser.parse_args()
if args.super_resolution:
    path=ROOT/'models/super-resolution-10.onnx';path.parent.mkdir(exist_ok=True)
    with urllib.request.urlopen('https://media.githubusercontent.com/media/onnx/models/main/validated/vision/super_resolution/sub_pixel_cnn_2016/model/super-resolution-10.onnx',timeout=120) as response:
        pending=path.with_suffix('.tmp');pending.write_bytes(response.read());pending.replace(path)
    print(path)
else:
    from huggingface_hub import snapshot_download
    print(snapshot_download("Systran/faster-whisper-base", local_dir=ROOT / "models/faster-whisper-base",
          allow_patterns=["model.bin", "config.json", "tokenizer.json", "vocabulary.*", "preprocessor_config.json"]))
