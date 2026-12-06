#!/usr/bin/env python3
"""只测工程护栏和指标，不用模拟模型结果冒充真实语义准确率。"""
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import semantic_edit as engine
from scripts.eval import evaluate


def main():
    case = json.loads((ROOT/'evaluation/semantic-cases.json').read_text())['cases'][0]
    calls = []
    suggestion = {'first_id':0,'last_id':0,'category':'filler','confidence':.95,'reason':'测试护栏','quote':'嗯。'}
    def infer(_):
        calls.append(1)
        return json.dumps({'cuts':[suggestion]},ensure_ascii=False)
    original = engine.infer_local
    engine.infer_local = infer
    try:
        with tempfile.TemporaryDirectory(prefix='semantic-guard-') as temp:
            result = engine.analyze(case['transcript'],case['duration'],Path(temp)/'first')
            assert len(result['cuts'])==1 and result['cuts'][0]['start']==.1
            again = engine.analyze(case['transcript'],case['duration'],Path(temp)/'first')
            assert again['cache_hit'] and len(calls)==1
            protected = engine.analyze(case['transcript'],case['duration'],Path(temp)/'protected',protected=[{'start':0,'end':case['duration']}])
            assert not protected['cuts'] and protected['rejected'][0]['guard']=='Protected range requested by the user'
            suggestion['last_id']=10**10
            result = engine.analyze(case['transcript'],case['duration'],Path(temp)/'out-of-range')
            assert not result['cuts'] and result['rejected']
            suggestion['last_id']=0;suggestion['quote']='伪造原文'
            result = engine.analyze(case['transcript'],case['duration'],Path(temp)/'quote')
            assert not result['cuts']
            suggestion.update(first_id=1,last_id=1,quote='今天介绍这款杯子的材质。')
            result = engine.analyze(case['transcript'],case['duration'],Path(temp)/'misclassified')
            assert not result['cuts'] and 'meaningful words' in result['rejected'][0]['guard']
        units = [{'id':i,'start':i,'end':i+.8,'text':'一条完整句子。'} for i in range(20)]
        pieces = engine.chunks(units,30)
        assert len(pieces)>1 and set(u['id'] for part in pieces for u in part)==set(range(20))
        assert all(part[-1]['text'].endswith('。') for part in pieces)
        broad = evaluate([{'start':2,'end':4,'category':'restart'}],[{'start':1,'end':4,'category':'restart'}])
        assert broad['tp']==1 and broad['overdeleted_seconds']==1 and broad['duration_precision']<1
        duplicate = evaluate([{'start':1,'end':2}],[{'start':1,'end':2},{'start':1,'end':2}])
        assert duplicate['tp']==1 and duplicate['fp']==1 and duplicate['predicted_seconds']==1
        assert evaluate([],[])['precision'] is None
        print('PASS: source IDs, quotation/category guards, must-keep, cached analysis, sentence chunks, overdeletion and duplicate denominators')
    finally:
        engine.infer_local = original


if __name__=='__main__':main()
