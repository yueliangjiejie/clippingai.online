#!/usr/bin/env python3
"""实际离线ASR，使用项目虚拟环境：python scripts/asr.py input.mp4 output.json。
若输出路径以.txt结尾，生成带句段时间的兼容文本；词级结果同时保存.json。
"""
import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from asr_engine import transcribe
if __name__=='__main__':
 if len(sys.argv)!=3:raise SystemExit('用法: .venv/bin/python scripts/asr.py <audio/video> <output.json|output.txt>')
 source,out=Path(sys.argv[1]),Path(sys.argv[2]);out.parent.mkdir(parents=True,exist_ok=True)
 result,cached=transcribe(source,Path(__file__).resolve().parents[1]/'data/cache/asr')
 canonical=out.with_suffix('.json');canonical.write_text(json.dumps(result,ensure_ascii=False,indent=2))
 if out.suffix=='.txt':
  out.write_text('\n'.join(f'[{int(s["start"])//60:02d}:{s["start"]%60:06.3f}] {s["text"]}' for s in result['segments'])+'\n')
 print(f'已保存 {canonical}；复用缓存={cached}')
