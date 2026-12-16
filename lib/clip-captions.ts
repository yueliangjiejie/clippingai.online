import { formatSrtClock, type Candidate, type Sentence, type Word } from "./clip-core";

// Keep original word boundaries for corrections with the same number of words.
// A pasted transcript or a changed word count only has estimated timing.
export function timedWords(s: Sentence): Word[] {
  const tokens=s.text.trim().split(/\s+/);
  const step=(s.end-s.start)/tokens.length;
  return tokens.map((text,i)=>s.words?.length===tokens.length
    ? {...s.words[i],text}
    : {text,start:s.start+i*step,end:s.start+(i+1)*step});
}

export function clipCues(clip: Candidate, sentences: Sentence[]) {
  const cues: Omit<Sentence, "id">[] = [];
  for (const s of sentences) {
    if (s.end<=clip.start || s.start>=clip.end || !s.text.trim()) continue;
    const aligned=timedWords(s).filter(w=>w.end>clip.start && w.start<clip.end)
      .map(w=>({...w,start:Math.max(0,w.start-clip.start),end:Math.min(clip.end,w.end)-clip.start}));
    const words=aligned.map(w=>w.text);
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
      cues.push({start:aligned[first].start,end:aligned[last-1].end,words:aligned.slice(first,last),text:words.slice(first,last).join(" ")});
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

export const captionLooks = {
  Classic: {font:"bold", family:"sans-serif", accent:"#ffda56", y:.85},
  Studio: {font:"900", family:"Arial, sans-serif", accent:"#67f5d0", y:.78},
  Editorial: {font:"bold", family:"Georgia, serif", accent:"#ffbbae", y:.68},
};
export type Brand = {look:keyof typeof captionLooks; accent:string; name:string};

export function drawCaption(ctx: CanvasRenderingContext2D, cues: ReturnType<typeof clipCues>, time: number, brand:Brand) {
  const { width, height } = ctx.canvas;
  const look=captionLooks[brand.look];
  if (brand.name.trim()) {
    ctx.save();
    const size=Math.round(Math.min(width,height)*.035);
    ctx.font=look.font+" "+size+"px "+look.family;
    ctx.lineWidth=size*.14;
    ctx.strokeStyle="#08111c";
    ctx.fillStyle=brand.accent;
    ctx.strokeText(brand.name,width*.05,height*.09,width*.8);
    ctx.fillText(brand.name,width*.05,height*.09,width*.8);
    ctx.restore();
  }
  const cue = cues.find(c => time >= c.start && time < c.end);
  if (!cue) return;
  ctx.save();
  const size = Math.round(Math.min(width,height)*.054);
  ctx.font = look.font+" "+size+"px "+look.family;
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size*.17;
  ctx.strokeStyle = "#08111c";
  const words=cue.text.split(" ");
  const active=cue.words?.findIndex(w=>time>=w.start && time<w.end);
  const scale=Math.min(1,width*.9/ctx.measureText(cue.text).width);
  ctx.translate(width/2,height*(look.y-(width>height ? 0 : .09)));
  ctx.scale(scale,1);
  let x=-ctx.measureText(cue.text).width/2;
  for (const [i,word] of words.entries()) {
    ctx.fillStyle=i===active ? brand.accent : "#fff";
    ctx.strokeText(word,x,0);
    ctx.fillText(word,x,0);
    x+=ctx.measureText(word+" ").width;
  }
  ctx.restore();
}
