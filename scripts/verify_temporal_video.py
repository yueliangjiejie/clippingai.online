#!/usr/bin/env python3
"""合成运动/噪声/硬切参考序列：真实五帧模型、画质与时序误差、API音轨出库。"""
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
from temporal_video import TemporalDenoiser


def main():
    with tempfile.TemporaryDirectory(prefix='temporal-video-') as temporary:
        os.environ['AI_CUT_DATA_DIR'] = str(Path(temporary)/'data')
        import app
        from batch_mix import run
        from fastapi.testclient import TestClient
        folder = Path(temporary); rng = np.random.default_rng(142)
        h,w,count = 96,128,18
        yy,xx = np.mgrid[:h,:w]
        base = np.stack([50+xx*.8,45+yy*1.4,70+xx*.3],axis=-1).astype(np.uint8)
        cv2.putText(base,'AI',(20,60),cv2.FONT_HERSHEY_SIMPLEX,1.4,(210,160,30),3)
        clean = [np.roll(base,i,axis=1) if i<12 else np.full((h,w,3),(210,220,230),np.uint8) for i in range(count)]
        noisy = [np.rint(np.clip(frame.astype(float)+rng.normal(0,20,frame.shape),0,255)).astype(np.uint8) for frame in clean]
        model = TemporalDenoiser(1,20)
        started = time.monotonic()
        denoised = []
        for i in range(count):
            window = [noisy[min(max(j,0),count-1)] if (j<12)==(i<12) else noisy[i] for j in range(i-2,i+3)]
            denoised.append(model.apply(window))
        def mse(a,b): return float(np.mean((np.asarray(a).astype(float)-np.asarray(b).astype(float))**2))
        before,after = mse(noisy,clean),mse(denoised,clean)
        psnr = lambda value:float(10*np.log10(255**2/value))
        def temporal_error(sequence):
            # 减掉真实运动造成的变化；不能把所有画面变化都误算为闪烁。
            residual = np.asarray(sequence).astype(float)-np.asarray(clean).astype(float)
            diffs = np.diff(residual,axis=0)
            diffs = np.delete(diffs,11,axis=0)  # 硬切单独检查。
            return float(np.mean(np.abs(diffs)))
        temporal_before,temporal_after = temporal_error(noisy),temporal_error(denoised)
        ablated = model.apply([noisy[6]]*5)
        neighbor_effect = float(np.mean(np.abs(ablated.astype(float)-denoised[6].astype(float))))
        assert psnr(after)>psnr(before)+3,(before,after)
        assert temporal_after<temporal_before*.8,(temporal_before,temporal_after)
        assert neighbor_effect>.1,'邻帧必须实际影响输出，而非逐帧独立处理'
        assert np.array_equal(TemporalDenoiser(0,20).apply(noisy[:5]),noisy[2])
        evidence = ROOT/'out/dev-evidence'; evidence.mkdir(parents=True,exist_ok=True)
        for name,sequence in [('clean',clean),('noisy',noisy),('repaired',denoised)]:
            sequence_folder = folder/name; sequence_folder.mkdir()
            for index,frame in enumerate(sequence): cv2.imwrite(str(sequence_folder/f'{index:03}.png'),frame)
            run([app.FFMPEG,'-v','error','-y','-framerate','9','-i',str(sequence_folder/'%03d.png'),
                 '-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-crf','12','-pix_fmt','yuv420p',
                 '-c:a','aac','-t','2',str(evidence/f'temporal-{name}.mp4')])
        cv2.imwrite(str(evidence/'temporal-comparison.png'),np.concatenate([clean[6],noisy[6],denoised[6]],axis=1))
        client = TestClient(app.app)
        with (evidence/'temporal-noisy.mp4').open('rb') as source:
            response = client.post('/process',files={'file':('noise.mp4',source)},data={
                'operation':'temporal_denoise','strength':'1','noise_sigma':'20','rights_confirmed':'true','rights_note':'自生成画面与正弦波技术验收'})
        assert response.status_code==202,response.text
        task = response.json()['id']
        for _ in range(600):
            job = client.get('/process/'+task).json()
            if job['status'] in {'done','failed'}: break
            time.sleep(.1)
        assert job['status']=='done',job
        assert job['report']['frames']==count and job['report']['temporal_window']==5,job
        assert 12 in job['report']['scene_cut_frames'],job
        assert job['report']['output_media']['has_audio'] and abs(job['report']['output_media']['duration']-2)<.1
        assert client.get(f'/process/{task}/download').status_code==409
        assert client.post(f'/process/{task}/review',json={'approved':True,'notes':'合成运动噪声技术检查；实拍另需验收'}).status_code==200
        assert client.get(f'/process/{task}/download').status_code==200
        report = {'model':'FastDVDnet clipped-noise','model_sha256':model.weight_hash,'frames':count,'noise_sigma':20,
                  'psnr_noisy_db':psnr(before),'psnr_denoised_db':psnr(after),
                  'temporal_residual_mae_before':temporal_before,'temporal_residual_mae_after':temporal_after,
                  'neighbor_ablation_mean_difference':neighbor_effect,'seconds':round(time.monotonic()-started,3),
                  'api':job['report'],'scope':'自生成纹理、平移、硬切与高斯噪声参考序列，非真实手机压缩或运动人脸验收'}
        (evidence/'temporal-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
        print(json.dumps(report,ensure_ascii=False,indent=2))


if __name__=='__main__': main()
