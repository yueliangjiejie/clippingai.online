"""ONNX模型库Sub-pixel CNN：分块学习型推理，输出限制2x。仅图片。"""
from pathlib import Path
import cv2
import numpy as np
from PIL import Image


class SuperResolution:
    def __init__(self):
        import onnxruntime as ort
        ort.disable_telemetry_events()
        model=Path(__file__).resolve().parent/'models/super-resolution-10.onnx'
        if not model.exists(): raise ValueError('学习型超分权重缺失，请运行 scripts/setup_models.py --super-resolution')
        options=ort.SessionOptions(); options.intra_op_num_threads=2; options.log_severity_level=3
        self.session=ort.InferenceSession(str(model),sess_options=options,providers=['CPUExecutionProvider'])
    def apply(self,image,strength):
        h,w=image.shape[:2]
        if h*w>4_000_000:raise ValueError('本地学习型图片超分暂限400万像素输入')
        channels=np.asarray(Image.fromarray(cv2.cvtColor(image,cv2.COLOR_BGR2RGB)).convert('YCbCr'))
        y=channels[:,:,0].astype(np.float32)
        stride,border=192,16
        ph,pw=((h+stride-1)//stride)*stride,((w+stride-1)//stride)*stride
        padded=np.pad(y,((border,ph-h+border),(border,pw-w+border)),mode='reflect')
        expanded=np.empty((ph*3,pw*3),np.float32)
        for top in range(0,ph,stride):
            for left in range(0,pw,stride):
                tile=padded[top:top+224,left:left+224][None,None]/255
                pred=self.session.run(None,{'input':tile})[0][0,0]*255
                expanded[top*3:(top+stride)*3,left*3:(left+stride)*3]=pred[border*3:(border+stride)*3,border*3:(border+stride)*3]
        learned=cv2.resize(expanded[:h*3,:w*3],(w*2,h*2),interpolation=cv2.INTER_AREA)
        baseline=cv2.resize(y,(w*2,h*2),interpolation=cv2.INTER_CUBIC)
        target=np.empty((h*2,w*2,3),np.uint8)
        target[:,:,0]=np.clip(baseline*(1-strength)+learned*strength,0,255).astype(np.uint8)
        target[:,:,1:]=cv2.resize(channels[:,:,1:],(w*2,h*2),interpolation=cv2.INTER_CUBIC)
        return cv2.cvtColor(np.asarray(Image.fromarray(target,'YCbCr').convert('RGB')),cv2.COLOR_RGB2BGR)
