import json,os,subprocess,sys,tempfile,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
source=Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix='asr-acceptance-') as tmp:
 os.environ['AI_CUT_DATA_DIR']=tmp
 import app
 from fastapi.testclient import TestClient
 client=TestClient(app.app)
 assert client.get('/health').json()['asr_available']
 rights={'material_rights':True,'portrait_rights':'not_applicable','music_rights':'not_applicable','evidence_note':'系统合成语音与纯色色卡'}
 def create():
  with source.open('rb') as f:r=client.post('/jobs',files={'video':('speech.mp4',f,'video/mp4')},data={'rights':json.dumps(rights),'burn_subtitles':'true'})
  assert r.status_code==202,r.text
  return r.json()['id']
 def wait(jid,target):
  for _ in range(600):
   j=client.get('/jobs/'+jid).json()
   if j['status']=='failed':raise AssertionError(j)
   if j['status']==target:return j
   time.sleep(.1)
  raise AssertionError(j)
 start=time.monotonic(); jid=create(); job=wait(jid,'review')
 t=client.get(f'/jobs/{jid}/transcript').json(); words=[w for s in t['segments'] for w in s['words']]
 assert len(words)>10 and '剪辑' in ''.join(s['text'] for s in t['segments']),t
 assert job['timing_precision']=='word'
 assert wait(create(),'review')['asr_cache_hit']
 assert client.post(f'/jobs/{jid}/render',content='{"cuts":[{"start":1e999,"end":2}]}',headers={'Content-Type':'application/json'}).status_code==422
 removed=words[0]['end']
 r=client.post(f'/jobs/{jid}/render',json={'cuts':[{'start':0,'end':removed}],'word_edits':{str(len(words)-1):'字幕验证。'}})
 assert r.status_code==202,r.text
 job=wait(jid,'done');assert job['quality']['passed'],job
 assert client.get(f'/jobs/{jid}/download').status_code==409
 assert '字幕验证。' in client.get(f'/jobs/{jid}/subtitles').text
 assert abs(job['quality']['measured']['duration']-(job['source_info']['duration']-removed))<.2
 evidence=app.ROOT/'out/dev-evidence';evidence.mkdir(parents=True,exist_ok=True)
 (evidence/'asr-caption-cut.mp4').write_bytes(client.get(f'/jobs/{jid}/preview').content)
 subprocess.run([app.FFMPEG,'-v','error','-y','-ss','1','-i',str(evidence/'asr-caption-cut.mp4'),'-frames:v','1',str(evidence/'caption-frame.png')],check=True)
 review={'caption_text':'pass','av_sync':'pass','caption_dwell':'pass','claims':'pass','reviewer':'技术测试','notes':'合成素材，仅检查技术行为，真实口播另需人工验收'}
 assert client.post(f'/jobs/{jid}/review',json=review).status_code==200
 assert client.get(f'/jobs/{jid}/download').status_code==200
 assert client.post(f'/jobs/{jid}/render',json={'cuts':[]}).status_code==202
 restored=wait(jid,'done');assert len(restored['history'])==2
 assert abs(restored['quality']['measured']['duration']-job['source_info']['duration'])<.2
 report={'asr_words':len(words),'source':t['source'],'cache_reused':True,'restore_history':len(restored['history']),'seconds':round(time.monotonic()-start,2),'transcript':[s['text'] for s in t['segments']]}
 (evidence/'stage1-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False))
