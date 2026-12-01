#!/usr/bin/env python3
"""下载固定官方版本：五帧去噪/本地语义模型。权重不随交接包分发。"""
import argparse
import hashlib
import json
import os
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DVD_REV = "c8fdf6182a0340e89dd18f5df25b47337cbede6f"
QWEN_REV = "21457c6f51ed54a7c16e988c0844db973815c137"
parser = argparse.ArgumentParser()
parser.add_argument("target", choices=["temporal", "semantic"])
args = parser.parse_args()
os.environ.setdefault("HF_HOME", str(ROOT/".cache/huggingface"))
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
if args.target == "temporal":
    folder = ROOT/"third_party/fastdvdnet"
    folder.mkdir(parents=True, exist_ok=True)
    weights = ROOT/"models/fastdvdnet/model_clipped_noise.pth"
    weights.parent.mkdir(parents=True, exist_ok=True)
    records = {}
    for name, dest in [("models.py", folder/"models.py"), ("LICENSE", folder/"LICENSE"),
                       ("model_clipped_noise.pth", weights)]:
        url = f"https://raw.githubusercontent.com/m-tassano/fastdvdnet/{DVD_REV}/{name}"
        with urllib.request.urlopen(url, timeout=120) as response:
            content = response.read()
        pending = dest.with_suffix(".tmp")
        pending.write_bytes(content); pending.replace(dest)
        records[name] = {"url": url, "sha256": hashlib.sha256(content).hexdigest(), "bytes": len(content)}
    (folder/"source.json").write_text(json.dumps(records, indent=2)+"\n")
    print(json.dumps(records, indent=2))
else:
    from huggingface_hub import snapshot_download
    path = snapshot_download("Qwen/Qwen3-1.7B-MLX-4bit", revision=QWEN_REV,
                             local_dir=ROOT/"models/qwen3-1.7b-4bit",
                             allow_patterns=["*.json", "*.safetensors", "*.txt", "LICENSE*"])
    print(path)
