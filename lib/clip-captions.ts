import { formatSrtClock, type Candidate, type Sentence } from "./clip-core";

// Both exports use the same clipped cues. Within a long ASR segment, line
// breaks are timed proportionally, never advertised as aligned word times.
export function clipCues(clip: Candidate, sentences: Sentence[]) {
  const cues: Omit<Sentence, "id">[] = [];
  for (const s of sentences) {
    const start = Math.max(s.start, clip.start) - clip.start;
    const end = Math.min(s.end, clip.end) - clip.start;
    if (end <= start || !s.text.trim()) continue;
    const words = s.text.trim().split(/\s+/);
    let first = 0;
    while (first < words.length) {
      let last=first+1;
      while (last<words.length && words.slice(first,last+1).join(" ").length<=32) last++;
      // Split at punctuation, then balance the tail so a single short word
      // does not flash by on its own.
      if (last<words.length) {
        const stop=words.findIndex((word,i)=>i>first && i<last && /[.?!;]$/.test(word) && words.length-i>2);
        if (stop>=0) last=stop+1;
        else if (words.length-last<3 && last-first>=4) last=first+Math.ceil((words.length-first)/2);
      }
      const step=(end-start)/words.length;
      cues.push({start:start+first*step, end:start+last*step, text:words.slice(first,last).join(" ")});
      first=last;
    }
  }
  return cues;
}

export function clipSrt(clip: Candidate, sentences: Sentence[]) {
  return clipCues(clip, sentences).map(({start, end, text}, i) =>
    [i + 1, formatSrtClock(start) + " --> " + formatSrtClock(end), text, ""].join("\n")
  ).join("\n");
}

export function drawCaption(ctx: CanvasRenderingContext2D, cues: ReturnType<typeof clipCues>, time: number) {
  const cue = cues.find(c => time >= c.start && time < c.end);
  if (!cue) return;
  const { width, height } = ctx.canvas;
  ctx.save();
  const size = Math.round(Math.min(width,height)*.054);
  ctx.font = "bold " + size + "px sans-serif";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size*.17;
  ctx.strokeStyle = "#08111c";
  const words=cue.text.split(" ");
  const active=Math.floor((time-cue.start)*words.length/(cue.end-cue.start));
  const scale=Math.min(1,width*.9/ctx.measureText(cue.text).width);
  ctx.translate(width/2,height*(width>height ? .85 : .76));
  ctx.scale(scale,1);
  let x=-ctx.measureText(cue.text).width/2;
  for (const [i,word] of words.entries()) {
    ctx.fillStyle=i===active ? "#ffda56" : "#fff";
    ctx.strokeText(word,x,0);
    ctx.fillText(word,x,0);
    x+=ctx.measureText(word+" ").width;
  }
  ctx.restore();
}
