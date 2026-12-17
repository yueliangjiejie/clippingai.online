export type Layout = "original" | "smart" | "manual" | "fit" | "split" | "speaker";
export type Face = { center: number; width: number; score?: number; mouth?: number };
export type Sample = { time: number; faces: Face[]; cut: boolean };
export type Frame = { time: number; centerPct: number; pair?: [number,number]; speaker?: number; mode: "face" | "group" | "fit" };

export function faceConfidence(classification:number, objectness:number) {
  // YuNet objectness can be negative outside faces.
  return Math.sqrt(classification*Math.max(0, Math.min(1,objectness)));
}

export function outputSize(aspect: number, layout: Layout, short: number) {
  const ratio = layout === "original" ? aspect : 9/16;
  const even = (n:number) => Math.max(2, Math.round(n/2)*2);
  return ratio >= 1 ? [even(short*ratio), short] : [short, even(short/ratio)];
}

// A shot with several subjects stays wide, even if one turns away briefly.
// Restart the follow position on cuts instead of panning across a new scene.
export function framePlan(samples: Sample[], aspect: number, words: {start:number;end:number}[]=[]): Frame[] {
  const plan: Frame[] = [];
  let word=0;
  const width = Math.min(1, 9/16/aspect);
  for (let a=0; a<samples.length;) {
    let b=a+1;
    while (b<samples.length && !samples[b].cut) b++;
    const shot = samples.slice(a,b);
    a=b;
    const group = shot.some(s=>s.faces.length>1);
    const wide = shot.some(s=>s.faces.some(f=>f.width*1.16>width));
    const missing = shot.filter(s=>!s.faces.length).length;
    let center = shot.find(s=>s.faces.length)?.faces[0].center ?? .5;
    // A stable two-shot can be stacked. Only isolate a speaker on sustained,
    // unambiguous lip motion. Otherwise preserve the context of the full shot.
    // Weak detections can keep the frame wide but must not become isolated crops.
    const detected=shot.map(s=>s.faces.length===2 && s.faces.every(f=>(f.score ?? 1)>=.83)
      ? [...s.faces].sort((a,b)=>a.center-b.center) : null);
    const pairs=detected.map((p,i)=>p && [detected[i-1],detected[i+1]].some(neighbor=>
      neighbor?.every((f,k)=>Math.abs(f.center-p[k].center)<.09)) ? p : null);
    for (const [i,s] of shot.entries()) {
      const face = s.faces[0];
      if (face) {
        const slack = Math.max(0, (width-face.width*1.16)/2);
        const delta = face.center-center;
        center += Math.sign(delta)*Math.max(0,Math.abs(delta)-slack,Math.abs(delta)*.45-.006);
      }
      const mode = group ? "group" : wide || missing>shot.length*.25 || !face ? "fit" : "face";
      const clamp=(x:number)=>100*Math.max(width/2,Math.min(1-width/2,x));
      const frame:Frame={time:s.time, mode, centerPct:mode==="face" ? clamp(center) : 50};
      const pair=pairs[i];
      if (pair && pair[1].center-pair[0].center>.28 && pair.every(f=>f.width*1.16<width*2)) {
        frame.pair=[pair[0].center,pair[1].center];
        while (word<words.length && words[word].end<s.time-.08) word++;
        const speaking=words[word]?.start<=s.time+.08;
        const window=pairs.slice(Math.max(0,i-3),i+4);
        if (speaking && !wide && window.length>=4 && window.every(p=>p && p.every((f,k)=>Math.abs(f.center-pair[k].center)<.09))) {
          const motion=[0,1].map(k=>window.reduce((sum,p)=>sum+(p?.[k].mouth ?? 0),0)/window.length);
          const k=motion[0]>motion[1] ? 0 : 1;
          // Require sustained independent motion, including at the current turn.
          // A loud participant must not hide a second moving mouth in the average.
          const nearby=pairs.slice(Math.max(0,i-1),i+2);
          const overlap=nearby.some(p=>(p?.[1-k].mouth ?? 0)>5);
          const active=window.some((_,j)=>j>=2 && window.slice(j-2,j+1).every(p=>(p?.[k].mouth ?? 0)>5));
          if (active && !overlap && (pair[k].mouth ?? 0)>5 && motion[k]>5 && motion[k]>2*motion[1-k]) frame.speaker=clamp(pair[k].center);
        }
      }
      plan.push(frame);
    }
  }
  return plan;
}

export function frameAt(plan: Frame[], time: number): Frame {
  let lo=0, hi=plan.length;
  while (lo<hi) {
    const mid=(lo+hi)>>>1;
    if (plan[mid].time<=time) lo=mid+1;
    else hi=mid;
  }
  const frame=plan[lo-1];
  const next=plan[lo];
  // Near a cut to a group, widen early instead of holding a stale face crop.
  if (frame?.mode==="face" && next && next.mode!=="face" && next.time-time<.16) return next;
  return frame && time-frame.time<.25 ? frame : {time,mode:"fit",centerPct:50};
}

// A manual choice applies only to detected pairs inside the reviewed clip.
export function speakerCenter(frame:Frame, focus?:"left"|"right"|"wide") {
  if (focus==="wide") return undefined;
  if (focus) {
    const position=frame.pair?.[focus==="left"?0:1];
    return position===undefined ? undefined : position*100;
  }
  return frame.speaker;
}
