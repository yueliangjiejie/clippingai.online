import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import { faceConfidence, framePlan, type Sample, type Face } from "./framing";
import type { Candidate } from "./clip-core";

// YuNet 2023mar from opencv_zoo (license alongside the model). Its anchors
// are 8, 16 and 32 pixels apart on a 640x640 BGR input.
const size=640;
const area=size*size;
function facesIn(outputs: Record<string,{data:unknown}>, w:number, h:number) {
  const boxes: (Face & {score:number; y:number})[]=[];
  for (const stride of [8,16,32]) {
    const cls=outputs["cls_"+stride].data as Float32Array;
    const obj=outputs["obj_"+stride].data as Float32Array;
    const box=outputs["bbox_"+stride].data as Float32Array;
    const cols=size/stride;
    for (let i=0;i<cls.length;i++) {
      const score=faceConfidence(cls[i],obj[i]);
      if (!(score>=.67)) continue;
      const center=(i%cols+box[i*4])*stride/w;
      const y=(Math.floor(i/cols)+box[i*4+1])*stride/h;
      const width=Math.exp(box[i*4+2])*stride/w;
      if (center>0 && center<1 && y>0 && y<1 && width>.036) boxes.push({center,width,y,score});
    }
  }
  const faces: typeof boxes=[];
  for (const box of boxes.sort((a,b)=>b.score-a.score)) {
    if (!faces.some(f=>Math.hypot(box.center-f.center,(box.y-f.y)*h/w)<.45*Math.max(box.width,f.width))) faces.push(box);
  }
  const biggest=Math.max(...faces.map(f=>f.width));
  return faces.filter(f=>f.width>=biggest*.4);
}

export async function followFaces(file: File, clips: Candidate[], aspect:number, progress:(p:number)=>void) {
  const ort=await import("onnxruntime-web/wasm");
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths=new URL("/models/",location.href).href;
  const session=await ort.InferenceSession.create("/models/face_detection_yunet_2023mar.onnx",{executionProviders:["wasm"]});
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
  try {
    const track=await input.getPrimaryVideoTrack();
    if (!track) throw new Error("video_unavailable");
    const w=Math.round(size*Math.min(1,aspect)), h=Math.round(size/Math.max(1,aspect));
    const sink=new CanvasSink(track,{width:w,height:h,fit:"fill",poolSize:1});
    const times=[...clips].sort((a,b)=>a.start-b.start).flatMap(c=>
      Array.from({length:Math.ceil((c.end-c.start)*5)},(_,i)=>c.start+i/5));
    const samples:Sample[]=[];
    const pixels=new Float32Array(area*3);
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      const data=frame?.canvas.getContext("2d")?.getImageData(0,0,w,h).data;
      if (!data) throw new Error("frame_unavailable");
      let change=0;
      for (let y=0,i=0;y<h;y++) {
        for (let x=0;x<w;x++,i+=4) {
          const p=y*size+x;
          change+=Math.abs(pixels[area+p]-data[i+1]);
          pixels[p]=data[i+2];
          pixels[area+p]=data[i+1];
          pixels[2*area+p]=data[i];
        }
      }
      const result=await session.run({input:new ort.Tensor("float32",pixels,[1,3,size,size])});
      const faces=facesIn(result,w,h);
      const time=times[samples.length], prev=samples.at(-1);
      const cut=!prev || time-prev.time>.3 || change/(w*h)>24 ||
        (faces.length===1 && prev.faces.length===1 && Math.abs(faces[0].center-prev.faces[0].center)>.18);
      samples.push({time,faces,cut});
      if (samples.length%5===0) progress(samples.length/times.length);
    }
    return framePlan(samples,aspect);
  } finally {
    input.dispose();
    await session.release();
  }
}
