import {useEffect,useRef,useState} from "react";
import type {Candidate, Sentence} from "../../lib/clip-core";
import {frameAt,speakerCenter,outputSize,type Frame,type Layout} from "../../lib/framing";
import {cropBox} from "../../lib/visual";
import {clipCues,drawCaption,type Brand} from "../../lib/clip-captions";

export function clipRenderer(ctx:CanvasRenderingContext2D,target:Candidate,sentences:Sentence[],
  layout:Layout,frames:Frame[],centerPct:number,brand:Brand) {
  const {canvas}=ctx;
  const {width,height}=canvas;
  // Alternate a gentle punch-in every four beats. Keep audio continuous.
  const backdrop = document.createElement("canvas");
  backdrop.width=48;
  backdrop.height=86;
  const drawFrame = (w:number,h:number,t:number,draw:(x:number,y:number,sw:number,sh:number,dy:number,dh:number)=>void) => {
    const point=frameAt(frames,target.start+t);
    const speaker=speakerCenter(point,target.pairFocus);
    if (layout==="speaker" && speaker!==undefined) {
      draw(...cropBox(w,h,speaker,1),0,height);
      return;
    }
    if (layout==="split" && point.pair && w/h>=1.5) {
      // Two stacked panels, each with a 9:8 crop of the original shot.
      const sw=h*9/8;
      for (const [i,center] of point.pair.entries()) {
        draw(Math.min(w-sw,Math.max(0,w*center-sw/2)),0,sw,h,i*height/2,height/2);
      }
      return;
    }
    if (layout==="fit" || layout==="split" || ((layout==="smart" || layout==="speaker") && point.mode!=="face")) {
      const dh=h*width/w;
      if (dh<height-1) {
        // Fill the surrounding bars from a small, softened copy of this same frame.
        draw(...cropBox(w,h,50,1),0,height);
        backdrop.getContext("2d")!.drawImage(canvas,0,0,48,86);
        ctx.save();
        ctx.filter="blur(18px) brightness(55%)";
        ctx.drawImage(backdrop,-48,-48,width+96,height+96);
        ctx.restore();
      }
      if (dh>height) {
        ctx.fillStyle="#111";
        ctx.fillRect(0,0,width,height);
        ctx.save();
        ctx.translate((width-w*height/h)/2,0);
        ctx.scale(w*height/(h*width),1);
        draw(0,0,w,h,0,height);
        ctx.restore();
      } else draw(0,0,w,h,(height-dh)/2,dh);
      return;
    }
    const bpm=target.visual?.bpm;
    const zoom=bpm && layout!=="smart" && Math.floor(t*bpm/240)%2 ? 1.065 : 1;
    if (layout==="original") {
      draw((w-w/zoom)/2,(h-h/zoom)/2,w/zoom,h/zoom,0,height);
    } else {
      draw(...cropBox(w,h,layout==="smart" || layout==="speaker" ? point.centerPct : centerPct,zoom),0,height);
    }
  };
  const cues = clipCues(target, sentences);
  const drawOverlay = (t: number) => {
    drawCaption(ctx, cues, t,brand);
    // AI label: burned into the picture for the first 2 seconds of the clip.
    if (t >= 2) return;
    const pad = Math.round(Math.min(width,height) * 0.02);
    const fs = Math.round(Math.min(width,height) * 0.04);
    ctx.font = `${fs}px sans-serif`;
    const text = "AI-generated";
    const tw = ctx.measureText(text).width;
    const boxW = tw + pad * 2;
    const boxH = fs + pad * 1.5;
    const bx = width - boxW - pad;
    const by = height - boxH - pad;
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, bx + pad, by + boxH / 2);
    ctx.textBaseline = "alphabetic";
  };

  return {drawFrame,drawOverlay};
}

type Props={brand:Brand;clip:Candidate;url:string;lines:Sentence[];layout:Layout;frames:Frame[];center:number;aspect:number};

export function ClipPreview({brand,clip,url,lines,layout,frames,center,aspect}:Props) {
  const video=useRef<HTMLVideoElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const [playing,setPlaying]=useState(false);
  const [width,height]=outputSize(aspect,layout,360);
  useEffect(()=>{
    const v=video.current!;
    v.currentTime=clip.start;
  },[clip.start,url]);
  useEffect(()=>{
    const v=video.current!,ctx=canvas.current!.getContext("2d")!;
    const {drawFrame,drawOverlay}=clipRenderer(ctx,clip,lines,layout,frames,center,brand);
    let handle=0;
    function draw() {
      if (v.currentTime>=clip.end || v.ended) {
        v.currentTime=clip.start;
      }
      if (v.readyState<2 || v.seeking) return;
      const t=Math.max(0,v.currentTime-clip.start);
      drawFrame(v.videoWidth,v.videoHeight,t,(x,y,w,h,dy,dh)=>ctx.drawImage(v,x,y,w,h,0,dy,width,dh));
      drawOverlay(t);
    }
    function tick() {
      draw();
      if (!v.paused) handle=requestAnimationFrame(tick);
    }
    function start() { cancelAnimationFrame(handle); tick(); }
    v.addEventListener("play",start);
    v.addEventListener("seeked",draw);
    v.addEventListener("loadeddata",draw);
    start();
    return ()=>{
      cancelAnimationFrame(handle);
      v.removeEventListener("play",start);
      v.removeEventListener("seeked",draw);
      v.removeEventListener("loadeddata",draw);
    };
  },[clip,layout,lines,frames,center,width,height,brand]);
  return <>
    <video ref={video} src={url} playsInline preload="auto" hidden
      onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
      onEnded={e=>{e.currentTarget.currentTime=clip.start;void e.currentTarget.play().catch(()=>setPlaying(false));}}/>
    <canvas ref={canvas} width={width} height={height} aria-label="Clip preview with captions"/>
    <button type="button" className="btn btn-secondary" onClick={()=>{
      const v=video.current!;
      if (v.paused) void v.play().catch(()=>setPlaying(false)); else v.pause();
    }}>{playing ? "Pause preview" : "Play on loop"}</button>
  </>;
}
