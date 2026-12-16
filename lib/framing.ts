export type Layout = "original" | "smart" | "manual";
export type Face = { center: number; width: number };
export type Sample = { time: number; faces: Face[]; cut: boolean };
export type Frame = { time: number; centerPct: number; mode: "face" | "group" | "fit" };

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
export function framePlan(samples: Sample[], aspect: number): Frame[] {
  const plan: Frame[] = [];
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
    for (const s of shot) {
      const face = s.faces[0];
      if (face) {
        const slack = Math.max(0, (width-face.width*1.16)/2);
        const delta = face.center-center;
        center += Math.sign(delta)*Math.max(0,Math.abs(delta)-slack,Math.abs(delta)*.45-.006);
      }
      const mode = group ? "group" : wide || missing>shot.length*.25 || !face ? "fit" : "face";
      plan.push({time:s.time, mode, centerPct:mode==="face" ? 100*Math.max(width/2,Math.min(1-width/2,center)) : 50});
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
