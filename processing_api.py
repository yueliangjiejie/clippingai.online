"""本地画面处理 API，所有产物先供人工前后对照。"""
import json
import math
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from media_tools import FFMPEG
from batch_mix import run, probe
from access_control import authenticate, require_access


class ROI(BaseModel):
    model_config = ConfigDict(extra='forbid',allow_inf_nan=False)
    x: float = Field(ge=0,le=1)
    y: float = Field(ge=0,le=1)
    width: float = Field(gt=0,le=.5)
    height: float = Field(gt=0,le=.5)
    @model_validator(mode='after')
    def inside(self):
        if self.x+self.width>1 or self.y+self.height>1: raise ValueError('掩膜超出画面')
        if self.width*self.height > .15: raise ValueError('基础修补只允许小区域（≤15%画面）')
        return self


class ProcessReview(BaseModel):
    model_config=ConfigDict(str_strip_whitespace=True)
    approved: bool
    notes: str=Field(min_length=1,max_length=1000)


def make_processing_router(data:Path,max_bytes:int):
    router=APIRouter(tags=['离线人脸美颜/基础修补'],dependencies=[Depends(require_access(data))])
    root=data/'processing'; root.mkdir(exist_ok=True)
    lock=threading.RLock(); pool=ThreadPoolExecutor(max_workers=1); active=set()
    def directory(task_id):
        if len(task_id)!=32 or any(c not in '0123456789abcdef' for c in task_id): raise HTTPException(404,'任务不存在')
        return root/task_id
    def read(task_id):
        try: job=json.loads((directory(task_id)/'task.json').read_text())
        except FileNotFoundError: raise HTTPException(404,'任务不存在')
        if job['status']=='processing' and task_id not in active: job['status']='interrupted'
        return job
    def save(job):
        file=directory(job['id'])/'task.json'; temp=file.with_suffix('.tmp')
        temp.write_text(json.dumps(job,ensure_ascii=False,indent=2)); temp.replace(file)
    def process(task_id):
        try:
            from visual_engine import process_file
            job=read(task_id); start=time.monotonic()
            folder=directory(task_id)
            report=process_file(folder/job['source'],folder/job['output'],job['operation'],job['strength'],job['roi'],FFMPEG,run,job.get('noise_sigma',20))
            if job['operation']=='beauty' and not report['face_detected_frames']:
                raise ValueError('未检出可处理的正面人脸，没有产生美颜效果；请检查画面或换素材')
            if job['kind']=='video':
                original,measured=probe(folder/job['source']),probe(folder/job['output'])
                if abs(original['duration']-measured['duration'])>.2 or original['has_audio'] != measured['has_audio']:
                    raise ValueError('处理后音轨/时长检查未通过')
                report['output_media']=measured
            report['wall_seconds']=round(time.monotonic()-start,3)
            with lock:
                job.update(status='done',report=report,approved=False); save(job)
        except Exception as exc:
            with lock:
                job=read(task_id); job.update(status='failed',error=str(exc)); save(job)
        finally:
            with lock: active.discard(task_id)
    @router.post('/process',status_code=202)
    def create(request:Request,file:UploadFile=File(...),operation:Literal['beauty','inpaint','enhance','super_res','temporal_denoise']=Form(...),
               strength:float=Form(.35),roi:str=Form(''),rights_confirmed:bool=Form(False),rights_note:str=Form(''),noise_sigma:float=Form(20)):
        if not rights_confirmed or not rights_note.strip(): raise HTTPException(422,'请确认素材/肖像/音乐处理权，并说明依据')
        if not math.isfinite(strength) or not 0<=strength<=1: raise HTTPException(422,'强度须为0–1有限数字')
        ext=Path(file.filename or '').suffix.lower()
        if ext not in {'.png','.jpg','.jpeg','.webp','.mp4','.mov','.webm','.mkv'}: raise HTTPException(415,'不支持此素材类型')
        if operation=='super_res' and ext not in {'.png','.jpg','.jpeg','.webp'}:
            raise HTTPException(422,'学习型超分当前只支持图片，不能用独立逐帧推理冒充视频时序超分')
        if operation=='temporal_denoise':
            from temporal_video import available
            if ext in {'.png','.jpg','.jpeg','.webp'}: raise HTTPException(422,'五帧时序去噪只接受视频')
            if not math.isfinite(noise_sigma) or not 5<=noise_sigma<=55: raise HTTPException(422,'噪声参数须为5–55')
            if not available(): raise HTTPException(422,'请先安装高级依赖及FastDVDnet模型')
        try: region=ROI.model_validate_json(roi).model_dump() if operation=='inpaint' else None
        except ValueError as exc: raise HTTPException(422,str(exc))
        task_id=uuid.uuid4().hex; folder=directory(task_id); folder.mkdir()
        try:
            size=0
            with (folder/('source'+ext)).open('wb') as dest:
                while chunk:=file.file.read(1024*1024):
                    size+=len(chunk)
                    if size>max_bytes: raise HTTPException(413,'素材过大')
                    dest.write(chunk)
            kind='image' if ext in {'.png','.jpg','.jpeg','.webp'} else 'video'
            job={'id':task_id,'owner_id':authenticate(request),'kind':kind,'source':'source'+ext,'output':'result'+('.png' if kind=='image' else '.mp4'),
                 'operation':operation,'strength':strength,'roi':region,'noise_sigma':noise_sigma,'rights_note':rights_note,'status':'processing','approved':False}
            with lock:
                save(job); active.add(task_id); pool.submit(process,task_id)
        except Exception:
            import shutil
            shutil.rmtree(folder,ignore_errors=True); raise
        finally: file.file.close()
        return {'id':task_id}
    @router.get('/process/{task_id}')
    def status(task_id):
        with lock: return read(task_id)
    @router.post('/process/{task_id}/retry',status_code=202)
    def retry(task_id):
        with lock:
            job=read(task_id)
            if job['status'] not in {'failed','interrupted'} or task_id in active:
                raise HTTPException(409,'只能重试失败或中断的处理任务')
            job.update(status='processing',error='',approved=False); save(job)
            active.add(task_id); pool.submit(process,task_id)
            return {'id':task_id,'status':'processing'}
    @router.get('/process/{task_id}/source')
    def source(task_id):
        job=read(task_id); return FileResponse(directory(task_id)/job['source'])
    @router.get('/process/{task_id}/preview')
    def preview(task_id):
        job=read(task_id)
        if job['status']!='done': raise HTTPException(409,'处理尚未完成')
        return FileResponse(directory(task_id)/job['output'])
    @router.post('/process/{task_id}/review')
    def review(task_id,request:ProcessReview):
        with lock:
            job=read(task_id)
            if job['status']!='done': raise HTTPException(409,'请先检查真实处理结果')
            job['approved']=request.approved; job.setdefault('reviews',[]).append(request.model_dump()); save(job)
            return job
    @router.get('/process/{task_id}/download')
    def download(task_id):
        job=read(task_id)
        if job['status']!='done' or not job['approved']: raise HTTPException(409,'请先对照原片完成人工验收')
        return FileResponse(directory(task_id)/job['output'],filename=job['output'])
    @router.post('/realtime/beauty')
    def realtime(file:UploadFile=File(...),strength:float=Form(.35)):
        import cv2,numpy as np
        from visual_engine import FrameProcessor
        if not math.isfinite(strength) or not 0<=strength<=1: raise HTTPException(422,'强度无效')
        content=file.file.read(2*1024*1024+1); file.file.close()
        if len(content)>2*1024*1024: raise HTTPException(413,'预览帧过大')
        frame=cv2.imdecode(np.frombuffer(content,np.uint8),cv2.IMREAD_COLOR)
        if frame is None or max(frame.shape[:2])>1280: raise HTTPException(422,'帧须可解码且长边不超过1280')
        start=time.monotonic(); processor=FrameProcessor('beauty',strength)
        result=processor.apply(frame); ok,encoded=cv2.imencode('.jpg',result,[cv2.IMWRITE_JPEG_QUALITY,85])
        if not ok: raise HTTPException(422,'预览编码失败')
        return Response(encoded.tobytes(),media_type='image/jpeg',headers={'X-Processing-Ms':str(round((time.monotonic()-start)*1000)),
                         'X-Face-Detected':str(processor.face_frames),'Cache-Control':'no-store'})
    return router
