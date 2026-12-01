import json,os,sys,tempfile,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
fixture=Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix='visual-acceptance-') as temporary:
 os.environ['AI_CUT_DATA_DIR']=temporary
 import app,cv2,numpy as np
 from fastapi.testclient import TestClient
 client=TestClient(app.app); evidence=app.ROOT/'out/dev-evidence'; evidence.mkdir(parents=True,exist_ok=True)
 def submit(source,operation,roi=''):
  with source.open('rb') as f:r=client.post('/process',files={'file':(source.name,f)},data={'operation':operation,'strength':'.5','roi':roi,'rights_confirmed':'true','rights_note':'NASA公开样例/自制纹理，仅技术验收'})
  assert r.status_code==202,r.text
  task=r.json()['id']
  for _ in range(600):
   result=client.get('/process/'+task).json()
   if result['status']=='failed':raise AssertionError(result)
   if result['status']=='done':break
   time.sleep(.1)
  assert result['status']=='done',result
  assert client.get(f'/process/{task}/download').status_code==409
  assert client.post(f'/process/{task}/review',json={'approved':True,'notes':'技术样本前后对照，真实用户质感仍待人工验收'}).status_code==200
  output=client.get(f'/process/{task}/download'); assert output.status_code==200
  return result,output.content
 original=cv2.imread(str(fixture));result,data=submit(fixture,'beauty')
 (evidence/'beauty.png').write_bytes(data); changed=cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_COLOR)
 assert result['report']['face_detected_frames']==1 and result['report']['changed_frames']==1,result
 assert np.array_equal(original[:30,:30],changed[:30,:30]),'背景不应全局磨皮'
 assert np.any(original!=changed)
 # 人脸保护区实际未改动；单张静态输入测算几何眼部区域。
 from visual_engine import FrameProcessor
 processor=FrameProcessor('beauty',.5);processor.apply(original)
 x,y,w,h=processor.box.astype(int)
 assert np.array_equal(original[y+int(h*.2):y+int(h*.5),x:x+w],changed[y+int(h*.2):y+int(h*.5),x:x+w])
 clean=np.empty((256,256,3),np.uint8)
 for x in range(256):clean[:,x]=[x//2+50,x//2+60,x//2+70]
 dirty=clean.copy();dirty[192:217,179:217]=255
 path=Path(temporary)/'marked.png';cv2.imwrite(str(path),dirty)
 result2,data=submit(path,'inpaint',json.dumps({'x':179/256,'y':192/256,'width':38/256,'height':25/256}))
 repaired=cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_COLOR)
 old=float(np.mean((dirty.astype(float)-clean)**2));new=float(np.mean((repaired.astype(float)-clean)**2))
 assert new<old*.3,(new,old)
 (evidence/'repair-synthetic.png').write_bytes(data)
 noisy=np.clip(original.astype(float)+np.random.default_rng(3).normal(0,8,original.shape),0,255).astype(np.uint8)
 npath=Path(temporary)/'noise.png';cv2.imwrite(str(npath),noisy)
 result3,data=submit(npath,'enhance');assert result3['report']['changed_frames']==1
 sr_result,sr_data=submit(fixture,'super_res')
 sr=cv2.imdecode(np.frombuffer(sr_data,np.uint8),cv2.IMREAD_COLOR)
 assert sr.shape[0]==original.shape[0]*2 and sr.shape[1]==original.shape[1]*2
 bicubic=cv2.resize(original,(sr.shape[1],sr.shape[0]),interpolation=cv2.INTER_CUBIC)
 assert np.mean(np.abs(sr.astype(float)-bicubic))>.1,'学习型输出不能只是双三次插值'
 (evidence/'super-resolution.png').write_bytes(sr_data)
 # 离线逐帧美颜并回套原声，不把视频美颜等同于处理单张图片。
 movie=Path(temporary)/'face.mp4'
 app.subprocess.run([app.FFMPEG,'-v','error','-y','-loop','1','-framerate','6','-i',str(fixture),'-f','lavfi','-i','sine=frequency=440:duration=1','-t','1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',str(movie)],check=True)
 result4,data=submit(movie,'beauty');(evidence/'beauty-video.mp4').write_bytes(data)
 assert result4['report']['frames']==6 and result4['report']['face_detected_frames']==6,result4
 assert result4['report']['output_media']['has_audio']
 repaired_movie=Path(temporary)/'marked.mp4'
 app.subprocess.run([app.FFMPEG,'-v','error','-y','-loop','1','-framerate','6','-i',str(path),'-f','lavfi','-i','sine=frequency=440:duration=1','-t','1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',str(repaired_movie)],check=True)
 repair_video,repair_bytes=submit(repaired_movie,'inpaint',json.dumps({'x':179/256,'y':192/256,'width':38/256,'height':25/256}))
 assert repair_video['report']['frames']==6 and repair_video['report']['output_media']['has_audio']
 (evidence/'repair-static-video.mp4').write_bytes(repair_bytes)
 with fixture.open('rb') as f:r=client.post('/realtime/beauty',files={'file':('frame.png',f)},data={'strength':'.35'})
 assert r.status_code==200 and r.headers['x-face-detected']=='1',r.text
 report={'beauty':result['report'],'inpaint_mse_before':old,'inpaint_mse_after':new,'enhance':result3['report'],'super_resolution':sr_result['report'],'video':result4['report'],'static_video_repair':repair_video['report'],
         'realtime_frame_ms':r.headers['x-processing-ms'],'camera_device_verified':False}
 (evidence/'visual-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)); print(json.dumps(report,ensure_ascii=False))
