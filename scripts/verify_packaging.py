#!/usr/bin/env python3
"""真正导出三种模板/三画幅、授权配乐压低、字幕、切点恢复和五条统一包装。"""
import json
import os
import sys
import tempfile
import time
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))


def main():
    with tempfile.TemporaryDirectory(prefix='packaging-') as temporary:
        folder = Path(temporary); os.environ['AI_CUT_DATA_DIR'] = str(folder/'data')
        import app
        from batch_mix import run,probe
        from fastapi.testclient import TestClient
        from template_packaging import Packaging,apply_packaging
        source,music = folder/'source.mp4',folder/'music.wav'
        run([app.FFMPEG,'-v','error','-y','-f','lavfi','-i','color=c=0x343434:size=320x240:rate=30:duration=4',
             '-f','lavfi','-i','sine=frequency=440:duration=4','-c:v','libx264','-c:a','aac',str(source)])
        run([app.FFMPEG,'-v','error','-y','-f','lavfi','-i','sine=frequency=880:duration=1','-c:a','pcm_s16le',str(music)])
        captions = [{'start':.2,'end':2.5,'text':'看清材质和细节','words':[
            {'start':.2,'end':.8,'text':'看清'},{'start':.9,'end':1.5,'text':'材质'},
            {'start':1.6,'end':2.5,'text':'和细节'}]}]
        evidence = ROOT/'out/dev-evidence'; evidence.mkdir(exist_ok=True,parents=True)
        reports = {}
        for preset in ['clear','bright','vlog']:
            output = evidence/f'template-{preset}.mp4'
            config = Packaging(preset=preset,title='看清产品细节',badge='实物展示',cta='查看完整说明',caption_mode='word',keywords=['材质'])
            report = apply_packaging(source,output,config,captions,[2],probe(source),app.FFMPEG,run,music)
            assert report['music_applied'] and report['music_ducking'] and not report['line_fallback_without_word_alignment']
            assert abs(probe(output)['duration']-4)<.1
            capture = cv2.VideoCapture(str(output));capture.set(cv2.CAP_PROP_POS_MSEC,2800);ok,frame = capture.read();capture.release()
            assert ok and np.mean(frame)>25,'转场过后必须恢复画面，不能一直黑屏'
            capture = cv2.VideoCapture(str(output));capture.set(cv2.CAP_PROP_POS_MSEC,500);ok,frame = capture.read();capture.release()
            assert ok and np.any(frame[:100]>120),'标题/角标必须真实烧录'
            cv2.imwrite(str(evidence/f'template-{preset}.png'),frame)
            reports[preset] = report
        audio = app.subprocess.run([app.FFMPEG,'-v','error','-i',str(evidence/'template-clear.mp4'),
                                    '-vn','-ac','1','-ar','48000','-f','f32le','pipe:1'],check=True,capture_output=True).stdout
        samples = np.frombuffer(audio,np.float32)[14400:48000].astype(float)
        t = np.arange(len(samples))/48000
        amplitude = lambda hz:float(abs(np.sum(samples*np.exp(-2j*np.pi*hz*t)))/len(samples)*2)
        voice,music_amplitude = amplitude(440),amplitude(880)
        assert voice>music_amplitude>1e-5,(voice,music_amplitude)
        capture = cv2.VideoCapture(str(evidence/'template-clear.mp4'));centers=[]
        for second in [.5,1.1]:
            capture.set(cv2.CAP_PROP_POS_MSEC,second*1000);ok,frame = capture.read();assert ok
            crop=frame[180:235].astype(float)
            mask=(crop[...,0]>crop[...,1]+30)&(crop[...,0]>crop[...,2]+30)
            assert mask.any(),'字幕高亮必须有真实颜色像素'
            centers.append(float(np.where(mask)[1].mean()))
        capture.release()
        assert abs(centers[1]-centers[0])>5,'逐词高亮应随真实词时间移动'
        # 单任务：配乐绑定、模板决策留痕、裁剪后字幕重映射、人工出库。
        client = TestClient(app.app)
        rights = {'material_rights':True,'portrait_rights':'not_applicable','music_rights':'authorized','evidence_note':'自生成色卡与正弦波'}
        with source.open('rb') as video:
            response = client.post('/jobs',files={'video':('v.mp4',video)},data={
                'rights':json.dumps(rights),'transcript':'[00:00] 看清材质\n[00:01.500] 嗯\n[00:02.000] 继续展示细节\n[00:03.000] 查看说明'})
        assert response.status_code==202,response.text
        jid = response.json()['id']; endpoint = '/jobs/'+jid
        def wait(url):
            for _ in range(600):
                state = client.get(url).json()
                if state['status'] in {'review','done','failed'}: return state
                time.sleep(.1)
            raise AssertionError('任务超时')
        assert wait(endpoint)['status']=='review'
        upload = {'file':('music.wav',music.read_bytes())}
        assert client.post(endpoint+'/music',files=upload,data={'rights_confirmed':'false','rights_note':'test'}).status_code==422
        assert client.post(endpoint+'/music',files=upload,data={'rights_confirmed':'true','rights_note':'自生成正弦波'}).status_code==201
        decision = {'cuts':[{'start':1.5,'end':2}],'packaging':{'preset':'bright','title':'标题样式','badge':'技术测试','cta':'查看说明','caption_mode':'word'}}
        assert client.post(endpoint+'/render',json=decision).status_code==202
        job = wait(endpoint)
        assert job['status']=='done' and job['quality']['passed'],job
        assert job['packaging_report']['line_fallback_without_word_alignment']>0,'整句手工转写不能伪造逐词时间'
        assert job['history'][-1]['decision']['packaging']['preset']=='bright'
        assert abs(job['quality']['measured']['duration']-3.5)<.1
        assert client.get(endpoint+'/download').status_code==409
        # 五条共用同一份包装配置，不让模型逐条决定风格。
        with source.open('rb') as video:
            batch = client.post('/batches',files=[('files',('v.mp4',video))]).json()
        url = '/batches/'+batch['id']
        assessment = {**{k:'A' for k in ['clarity','exposure','subject','stability','noise']},'reviewer':'tester','notes':'合成素材'}
        assert client.post(url+'/materials/m1/diagnosis',json=assessment).status_code==200
        plans = [{'hook':hook,'clips':[{'material_id':'m1','start':i*.1,'duration':1}],
                  'claims':[{'text':'技术测试','evidence':'自生成素材，无商业商品'}]} for i,hook in enumerate(['price','scene','pain','review','promo'])]
        payload = {'plans':plans,'confirmed':True,'rights':rights,'ratio':'1:1','duration_max_sec':2,
                   'packaging':{'preset':'clear','title':'统一标题','badge':'统一角标','cta':'查看说明','caption_mode':'line'},
                   'packaging_captions':{plan['hook']:[{'start':.1,'end':.8,'text':'统一字幕样式'}] for plan in plans}}
        response = client.post(url+'/render',json=payload)
        assert response.status_code==202,response.text
        for _ in range(600):
            batch = client.get(url).json()
            if batch['status'] in {'done','failed'}:break
            time.sleep(.1)
        assert batch['status']=='done',batch
        assert all(o['quality']['passed'] for o in batch['outputs'].values()),batch
        assert len({o['packaging_report']['config_sha256'] for o in batch['outputs'].values()})==1
        for hook in batch['outputs']:
            assert client.get(url+'/outputs/'+hook).status_code==409
            subtitles=client.get(url+'/outputs/'+hook+'/subtitles')
            assert subtitles.status_code==200 and '统一字幕样式' in subtitles.text
        # 横/竖屏也实际渲染，避免只验证方形参数。
        for ratio,size in [('9:16','180x320'),('16:9','320x180')]:
            portrait = folder/(ratio.replace(':','-')+'.mp4')
            run([app.FFMPEG,'-v','error','-y','-i',str(source),'-vf','scale='+size.replace('x',':'),'-c:v','libx264','-c:a','copy',str(portrait)])
            apply_packaging(portrait,folder/('packaged-'+portrait.name),Packaging(title='画幅测试',badge='展示'),[],[],probe(portrait),app.FFMPEG,run)
        report = {'presets':reports,'single_job':job['packaging_report'],'five_outputs_shared_config':True,
                  'ratios_rendered':['1:1','9:16','16:9'],'review_gate_preserved':True,
                  'measured_audio_amplitudes':{'voice_440hz':voice,'music_880hz':music_amplitude},'word_highlight_centers_x':centers,
                  'scope':'技术合成样本；音乐审美、真实口播字幕与真实素材包装仍需用户检查'}
        (evidence/'packaging-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
        print('PASS: 3 actual templates, word/line fallback, title/badge/CTA, music ducking, fade recovery, 5 shared configurations, 3 ratios, review gate')


if __name__=='__main__':main()
