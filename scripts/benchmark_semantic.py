#!/usr/bin/env python3
"""冻结构造语料上的真实模型评测；不等于真实用户黄金集或自动删除放行。"""
import argparse
import hashlib
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from semantic_edit import analyze, VERSION
from scripts.eval import evaluate
from timeline import local_suggestions


def main():
    from dotenv import load_dotenv
    load_dotenv(ROOT/'.env')  # 只读服务端配置，不打印凭证。
    parser = argparse.ArgumentParser()
    parser.add_argument('--provider',choices=['local_semantic','deepseek','local_rules'],default='local_semantic')
    args = parser.parse_args()
    path = ROOT/'evaluation/semantic-cases.json'
    dataset = json.loads(path.read_text())
    cases = []
    for case in dataset['cases']:
        started = time.monotonic()
        try:
            if args.provider == 'local_rules':
                cuts = local_suggestions(case['transcript'],case['duration'])
                rejected,cache_hit = [],False
            else:
                result = analyze(case['transcript'],case['duration'],ROOT/'data/cache/semantic',args.provider)
                cuts,rejected,cache_hit = result['cuts'],result['rejected'],result['cache_hit']
            metrics = evaluate(case['gold'],cuts)
            protected_overlap = sum(max(0,min(p['end'],c['end'])-max(p['start'],c['start'])) for p in case['must_preserve'] for c in cuts)
            cases.append({'id':case['id'],'split':case['split'],'metrics':metrics,'protected_overlap_seconds':protected_overlap,
                          'cuts':cuts,'gold':case['gold'],'rejected':rejected,'cache_hit':cache_hit,
                          'seconds':round(time.monotonic()-started,3)})
        except Exception as exc:
            cases.append({'id':case['id'],'split':case['split'],'error':str(exc),'gold':case['gold'],
                          'seconds':round(time.monotonic()-started,3)})
        print(f"{args.provider} {case['id']}: "+('ERROR '+cases[-1]['error'][:200] if 'error' in cases[-1] else str({k:metrics[k] for k in ['tp','fp','fn']})),flush=True)
    summaries = {}
    for split in ['dev','holdout','all']:
        selected = [c for c in cases if split=='all' or c['split']==split]
        valid = [c for c in selected if 'metrics' in c]
        totals = {key:sum(c['metrics'][key] for c in valid) for key in ['tp','fp','fn','predicted_seconds','gold_seconds','correctly_removed_seconds','overdeleted_seconds']}
        # 失败样本不能从分母中消失：其黄金删除计入漏删。
        totals['fn'] += sum(len(c['gold']) for c in selected if 'error' in c)
        totals['gold_seconds'] += sum(sum(g['end']-g['start'] for g in c['gold']) for c in selected if 'error' in c)
        totals.update(cases=len(selected),errors=len(selected)-len(valid),
                      protected_overlap_seconds=sum(c['protected_overlap_seconds'] for c in valid))
        totals['precision'] = totals['tp']/(totals['tp']+totals['fp']) if totals['tp']+totals['fp'] else None
        totals['recall'] = totals['tp']/(totals['tp']+totals['fn']) if totals['tp']+totals['fn'] else None
        totals['duration_precision'] = totals['correctly_removed_seconds']/totals['predicted_seconds'] if totals['predicted_seconds'] else None
        totals['duration_recall'] = totals['correctly_removed_seconds']/totals['gold_seconds'] if totals['gold_seconds'] else None
        totals['development_gate_passed'] = (totals['errors']==0 and totals['protected_overlap_seconds']==0
            and (totals['precision'] or 0)>=.98 and (totals['duration_precision'] or 0)>=.995 and (totals['recall'] or 0)>=.6)
        summaries[split] = totals
    report = {'provider':args.provider,'prompt_version':VERSION,'dataset_sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
              'dataset_scope':dataset['scope'],'summaries':summaries,'cases':cases,'automatic_deletion_approved':False,
              'limitations':['构造中文文本及人工设定时间，不是真实录音/ASR端到端黄金集','标注尚未由独立剪辑师双人复核','用户手动修改率和真实口型/呼吸切点仍待采集']}
    folder = ROOT/'out/dev-evidence'; folder.mkdir(exist_ok=True,parents=True)
    (folder/f'semantic-{args.provider}-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps(summaries,ensure_ascii=False,indent=2))


if __name__=='__main__':
    main()
