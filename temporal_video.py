"""FastDVDnet 五帧学习型去噪：有界缓冲、分块推理、硬切隔离。非补帧/去水印。"""
import hashlib
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent


def available():
    import importlib.util
    return bool(importlib.util.find_spec("torch") and (ROOT/"models/fastdvdnet/model_clipped_noise.pth").exists()
                and (ROOT/"third_party/fastdvdnet/models.py").exists())


class TemporalDenoiser:
    def __init__(self, strength=.6, noise_sigma=20):
        import torch
        from third_party.fastdvdnet.models import FastDVDnet
        if not 0 <= strength <= 1 or not 5 <= noise_sigma <= 55:
            raise ValueError("强度须为0–1，噪声标准差须为5–55（8位像素尺度）")
        self.torch, self.strength, self.sigma = torch, strength, noise_sigma
        torch.set_num_threads(min(4, torch.get_num_threads()))
        weights = ROOT/"models/fastdvdnet/model_clipped_noise.pth"
        provenance = json.loads((ROOT/"third_party/fastdvdnet/source.json").read_text())
        self.weight_hash = hashlib.sha256(weights.read_bytes()).hexdigest()
        if self.weight_hash != provenance["model_clipped_noise.pth"]["sha256"]:
            raise ValueError("视频模型权重校验失败，请重新安装固定版本")
        self.model = FastDVDnet()
        state = torch.load(weights, map_location="cpu", weights_only=True)
        self.model.load_state_dict({k.removeprefix("module."):v for k,v in state.items()})
        self.model.eval()

    def apply(self, window):
        if len(window) != 5 or len({image.shape for image in window}) != 1:
            raise ValueError("视频时序模型需要五张相同尺寸的帧")
        h,w = window[2].shape[:2]
        if min(h,w) < 8:
            raise ValueError("视频尺寸过小")
        if self.strength == 0:
            return window[2].copy()
        result = np.empty((h,w,3), np.float32)
        torch = self.torch
        # 固定有效区域及上下文，避免高清视频一次分配整片卷积特征。
        core, halo = 192, 48
        with torch.inference_mode():
            for y in range(0,h,core):
                for x in range(0,w,core):
                    y0,x0,y1,x1 = max(0,y-halo),max(0,x-halo),min(h,y+core+halo),min(w,x+core+halo)
                    frames = np.concatenate([im[y0:y1,x0:x1,::-1].astype(np.float32).transpose(2,0,1)/255 for im in window], axis=0)
                    tensor = torch.from_numpy(frames.copy()).unsqueeze(0)
                    ph,pw = (-frames.shape[1])%4,(-frames.shape[2])%4
                    tensor = torch.nn.functional.pad(tensor,(0,pw,0,ph),mode="reflect")
                    noise = torch.full((1,1,*tensor.shape[-2:]),self.sigma/255)
                    denoised = self.model(tensor,noise).clamp(0,1)[0].permute(1,2,0).numpy()[...,::-1]*255
                    eh,ew = min(core,h-y),min(core,w-x)
                    result[y:y+eh,x:x+ew] = denoised[y-y0:y-y0+eh,x-x0:x-x0+ew]
        return np.rint(np.clip(result*self.strength+window[2]*(1-self.strength),0,255)).astype(np.uint8)


def process_video(source, output, strength, noise_sigma, ffmpeg):
    denoiser = TemporalDenoiser(strength,noise_sigma)
    capture = cv2.VideoCapture(str(source))
    if not capture.isOpened():
        raise ValueError("视频无法解码")
    fps = capture.get(cv2.CAP_PROP_FPS)
    w,h = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)),int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if not 0 < fps <= 120 or min(w,h) < 8:
        capture.release()
        raise ValueError("视频帧率或尺寸无效")
    log = output.with_suffix(".ffmpeg.log")
    buffer, next_index, ended, scene, previous = {},0,False,0,None
    cuts, frames, changed = [],0,0
    try:
        with log.open('wb') as stderr:
            encoder = subprocess.Popen([ffmpeg,'-v','error','-y','-f','rawvideo','-pix_fmt','bgr24',
                '-s',f'{w}x{h}','-r',str(fps),'-i','pipe:0','-i',str(source),'-map','0:v:0','-map','1:a?',
                '-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-c:a','aac',
                '-movflags','+faststart',str(output)],stdin=subprocess.PIPE,stderr=stderr)
            try:
                while True:
                    while not ended and next_index <= frames+2:
                        ok, frame = capture.read()
                        if not ok:
                            ended = True
                            break
                        thumb = cv2.GaussianBlur(cv2.resize(frame,(96,64)),(5,5),0)
                        if previous is not None and np.mean(cv2.absdiff(thumb,previous)) > 45:
                            scene += 1; cuts.append(next_index)
                        previous = thumb
                        buffer[next_index] = (frame,scene)
                        next_index += 1
                    if frames not in buffer:
                        break
                    current,scene_id = buffer[frames]
                    window = []
                    for index in range(frames-2,frames+3):
                        image,sid = buffer[min(max(index,0),next_index-1)]
                        window.append(image if sid == scene_id else current)
                    result = denoiser.apply(window)
                    encoder.stdin.write(result.tobytes())
                    changed += int(np.any(result != current)); frames += 1
                    for old in list(buffer):
                        if old < frames-2:
                            del buffer[old]
                encoder.stdin.close()
                if encoder.wait(timeout=120) != 0:
                    raise ValueError(log.read_text(errors='replace')[-1500:])
            finally:
                if encoder.poll() is None:
                    encoder.kill(); encoder.wait()
    finally:
        capture.release()
    if not frames:
        raise ValueError("未读取到视频帧")
    return {'engine':'FastDVDnet五帧学习型时序去噪','frames':frames,'changed_frames':changed,
            'face_detected_frames':0,'strength':strength,'noise_sigma':noise_sigma,'temporal_window':5,
            'scene_cut_frames':cuts,'model_sha256':denoiser.weight_hash,'buffer_limit_frames':5,
            'limits':'用于噪声清理，非视频超分、插帧或生成式修补；噪声参数需按素材对照选择，硬切检测为启发式，真实手机压缩/VFR素材待验收。'}
