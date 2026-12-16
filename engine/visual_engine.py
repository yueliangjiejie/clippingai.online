"""离线可验收的基础画面引擎：人脸局部处理、经典掩膜修补、基础去噪。
这不是生成式修复或学习型超分；视频修补的光流先验仍需实拍验收。
"""
from pathlib import Path
import cv2
import numpy as np


class FrameProcessor:
    def __init__(self, operation, strength=.35, roi=None):
        self.operation, self.strength, self.roi = operation, strength, roi
        self.detector = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        self.box = None
        self.previous = None
        self.previous_clean = None
        self.frames = self.face_frames = self.changed_frames = 0
        self.super_resolution = None
        if operation == "super_res":
            from super_resolution import SuperResolution
            self.super_resolution = SuperResolution()

    def apply(self, image):
        self.frames += 1
        h,w = image.shape[:2]
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        result = image.copy()
        if self.operation == "beauty":
            scale = min(1, 640/w)
            small = cv2.resize(gray, None, fx=scale, fy=scale)
            faces = self.detector.detectMultiScale(small, 1.1, 5, minSize=(30,30))
            if len(faces):
                raw = max(faces, key=lambda box: box[2]*box[3]).astype(float)/scale
                if self.box is not None and np.linalg.norm(raw[:2]-self.box[:2]) < raw[2]*.5:
                    raw = self.box*.55 + raw*.45
                self.box = raw
                x,y,fw,fh = [int(v) for v in raw]
                mask = np.zeros((h,w), np.uint8)
                cv2.ellipse(mask, (x+fw//2,y+fh//2), (int(fw*.43),int(fh*.48)), 0,0,360,255,-1)
                skin = cv2.inRange(cv2.cvtColor(image,cv2.COLOR_BGR2YCrCb), np.array([0,133,77],np.uint8), np.array([255,173,127],np.uint8))
                mask = cv2.bitwise_and(mask,skin)
                mask = cv2.GaussianBlur(mask,(9,9),0)
                # 保留眼部/嘴部细节；此处为几何保护区，不声称人脸关键点分割。
                cv2.rectangle(mask,(x,y+int(fh*.18)),(x+fw,y+int(fh*.55)),0,-1)
                cv2.rectangle(mask,(x+int(fw*.2),y+int(fh*.68)),(x+int(fw*.8),y+int(fh*.9)),0,-1)
                smooth = cv2.bilateralFilter(image,9,35,35).astype(np.float32)
                smooth = np.minimum(smooth + self.strength*10,255)
                alpha = mask[...,None].astype(np.float32)/255 * self.strength
                result = np.clip(image*(1-alpha)+smooth*alpha,0,255).astype(np.uint8)
                self.face_frames += 1
            else:
                self.box = None
        elif self.operation == "inpaint":
            r = self.roi
            x,y,rw,rh = int(r['x']*w),int(r['y']*h),max(1,int(r['width']*w)),max(1,int(r['height']*h))
            mask = np.zeros((h,w),np.uint8)
            mask[y:y+rh,x:x+rw]=255
            result = cv2.inpaint(image,mask,3,cv2.INPAINT_TELEA)
            if self.previous is not None and np.mean(cv2.absdiff(gray,self.previous)) < 25:
                flow = cv2.calcOpticalFlowFarneback(gray,self.previous,None,.5,3,15,3,5,1.2,0)
                xx,yy = np.meshgrid(np.arange(w,dtype=np.float32),np.arange(h,dtype=np.float32))
                warped = cv2.remap(self.previous_clean,xx+flow[...,0],yy+flow[...,1],cv2.INTER_LINEAR)
                alpha = mask[...,None].astype(np.float32)/255*.15
                result = np.clip(result*(1-alpha)+warped*alpha,0,255).astype(np.uint8)
        elif self.operation == "super_res":
            result = self.super_resolution.apply(image,self.strength)
        else:
            denoised = cv2.fastNlMeansDenoisingColored(image,None,3,3,7,21)
            blurred = cv2.GaussianBlur(denoised,(0,0),1)
            enhanced = cv2.addWeighted(denoised,1+self.strength*.25,blurred,-self.strength*.25,0)
            result = cv2.addWeighted(image,1-self.strength,enhanced,self.strength,0)
        self.changed_frames += int(image.shape != result.shape or np.any(image != result))
        self.previous, self.previous_clean = gray, result
        return result

    def report(self):
        return {"engine": {"beauty":"Haar人脸检测＋肤色掩膜/几何眼口保护＋局部双边滤波",
                           "inpaint":"Telea局部修补＋相邻帧光流先验（实验）", "enhance":"基础去噪＋轻度锐化（非AI超分）",
                           "super_res":"ONNX Sub-pixel CNN学习型图片超分（2x限幅/强度混合）"}[self.operation],
                "frames": self.frames, "face_detected_frames": self.face_frames, "changed_frames": self.changed_frames,
                "strength": self.strength, "limits": "美颜仅最大正面人脸；遮挡/侧脸可能漏检。修补不保证真实纹理，视频可能闪烁/拖影。学习型超分仅图片，非视频时序模型。"}


def process_file(source: Path, output: Path, operation, strength, roi, ffmpeg, run, noise_sigma=20):
    if operation == "temporal_denoise":
        from temporal_video import process_video
        return process_video(source,output,strength,noise_sigma,ffmpeg)
    processor = FrameProcessor(operation,strength,roi)
    if source.suffix.lower() in {'.png','.jpg','.jpeg','.webp'}:
        image = cv2.imdecode(np.fromfile(str(source),np.uint8),cv2.IMREAD_COLOR)
        if image is None: raise ValueError('图片无法解码')
        result = processor.apply(image)
        if not cv2.imwrite(str(output),result): raise ValueError('图片写入失败')
    else:
        capture = cv2.VideoCapture(str(source))
        if not capture.isOpened(): raise ValueError('视频无法解码')
        fps = capture.get(cv2.CAP_PROP_FPS)
        w,h = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)),int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
        if not 0 < fps <= 120: raise ValueError('无法读取有效帧率')
        silent = output.with_name('silent.mp4')
        writer = cv2.VideoWriter(str(silent),cv2.VideoWriter_fourcc(*'mp4v'),fps,(w,h))
        if not writer.isOpened(): raise ValueError('无法创建视频编码器')
        try:
            while True:
                ok, frame = capture.read()
                if not ok: break
                writer.write(processor.apply(frame))
        finally:
            capture.release(); writer.release()
        if not processor.frames: raise ValueError('未读到视频帧')
        run([ffmpeg,'-v','error','-y','-i',str(silent),'-i',str(source),'-map','0:v:0','-map','1:a?',
             '-c:v','libx264','-preset','veryfast','-crf','20','-c:a','aac','-movflags','+faststart',str(output)])
        silent.unlink(missing_ok=True)
    return processor.report()
