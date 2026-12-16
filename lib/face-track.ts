import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import { faceConfidence, framePlan, type Sample, type Face } from "./framing";
import type { Candidate } from "./clip-core";

// YuNet 2023mar from opencv_zoo (license alongside the model). Its anchors
// are 8, 16 and 32 pixels apart on a 640x640 BGR input.
const size=640;
const area=size*size;
function facesIn(outputs: Record<string,{data:unknown}>, w:number, h:number) {
  const boxes: (Face & {score:number; y:number; lipX:number; lipY:number})[]=[];
  for (const stride of [8,16,32]) {
    const cls=outputs["cls_"+stride].data as Float32Array;
    const obj=outputs["obj_"+stride].data as Float32Array;
    const box=outputs["bbox_"+stride].data as Float32Array;
    const points=outputs["kps_"+stride]?.data as Float32Array | undefined;
    const cols=size/stride;
    for (let i=0;i<cls.length;i++) {
      const score=faceConfidence(cls[i],obj[i]);
      if (!(score>=.67)) continue;
      const center=(i%cols+box[i*4])*stride/w;
      const y=(Math.floor(i/cols)+box[i*4+1])*stride/h;
      const width=Math.exp(box[i*4+2])*stride/w;
      const lipX=points ? (i%cols+(points[i*10+6]+points[i*10+8])/2)*stride : center*w;
      const lipY=points ? (Math.floor(i/cols)+(points[i*10+7]+points[i*10+9])/2)*stride : y*h;
      if (center>0 && center<1 && y>0 && y<1 && width>.036) boxes.push({center,width,y,score,lipX,lipY});
    }
  }
  const faces: typeof boxes=[];
  for (const box of boxes.sort((a,b)=>b.score-a.score)) {
    if (!faces.some(f=>Math.hypot(box.center-f.center,(box.y-f.y)*h/w)<.45*Math.max(box.width,f.width))) faces.push(box);
  }
  const biggest=Math.max(...faces.map(f=>f.width));
  return faces.filter(f=>f.width>=biggest*.4);
}

export async function followFaces(file: File, clips: Candidate[], aspect:number, progress:(p:number)=>void, words:{start:number;end:number}[]) {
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
    let previous:{center:number;patch:number[]}[]=[];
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
      previous=faces.map(f=>{
        // Compare face-relative patches around YuNet mouth corners and
        // subtract cheek motion so camera movements don't nominate a speaker.
        const patch:number[]=[];
        for (const band of [0,-.23]) for(let y=-2;y<=2;y++) for(let x=-4;x<=4;x++) {
          const px=Math.round(f.lipX+x*f.width*w*.04), py=Math.round(f.lipY+(band+y*.04)*f.width*w);
          patch.push(px<0||px>=w||py<0||py>=h ? 0 : pixels[area+py*size+px]);
        }
        const last=previous.find(p=>Math.abs(p.center-f.center)<.06);
        if (last && !cut && f.width*w>=34) {
          const diff=patch.map((v,i)=>Math.abs(v-last.patch[i]));
          f.mouth=Math.max(0,diff.reduce((a,v,i)=>a+(i<45 ? v : -v),0)/45);
        }
        return {center:f.center,patch};
      });
      samples.push({time,faces,cut});
      if (samples.length%5===0) progress(samples.length/times.length);
    }
    return framePlan(samples,aspect,words);
  } finally {
    input.dispose();
    await session.release();
  }
}
