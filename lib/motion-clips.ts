import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import type { Candidate } from "./clip-core";
import { beatGrid, chooseWindows, frameActivity } from "./visual";

export async function motionClips(file: File, seconds: number, pcm: Float32Array | undefined, progress: (p: number)=>void): Promise<Candidate[]> {
  const input = new Input({ source:new BlobSource(file), formats:ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("video_unavailable");
    const silent = !(await input.getPrimaryAudioTrack());
    const sink = new CanvasSink(track, {width:64,height:64,fit:"fill",poolSize:1});
    const count = Math.min(2400, Math.max(2, Math.ceil(seconds*8)));
    const times = Array.from({length:count}, (_,i)=>(i+0.5)*seconds/count);
    const activity: number[] = [];
    let previous: Uint8ClampedArray | undefined;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      const ctx = frame?.canvas.getContext("2d");
      const data = ctx?.getImageData(0,0,64,64).data;
      activity.push(data ? frameActivity(data,previous) : 0);
      previous = data;
      if (activity.length%16===0) progress(activity.length/count);
    }
    if (!previous || activity.length !== count) throw new Error("video_unavailable");
    const grid = pcm && !silent ? beatGrid(pcm) : null;
    return chooseWindows(activity,seconds,grid).map(({start,end,activity,bpm},i)=>({
      start,end,id:"v"+(i+1),visual:{bpm,silent,activity},
      text: activity ? "Motion highlight" : "Full video · little movement detected",
      total:0, scores:{hook:0,emotion:0,density:0,completeness:0},
      reason: bpm ? "Cut on the music grid · "+bpm+" BPM" : "No steady beat detected. Original timing retained.",
      caution: silent ? "Source has no audio track." : "",
    }));
  } finally {
    input.dispose();
  }
}
