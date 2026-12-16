import { formatSrtClock, type Candidate, type Sentence } from "./clip-core";

// Both exports use the same clipped cues. Within a long ASR segment, line
// breaks are timed proportionally, never advertised as aligned word times.
export function clipCues(clip: Candidate, sentences: Sentence[]) {
  const cues: Omit<Sentence, "id">[] = [];
  for (const s of sentences) {
    const start = Math.max(s.start, clip.start) - clip.start;
    const end = Math.min(s.end, clip.end) - clip.start;
    if (end <= start || !s.text.trim()) continue;
    const lines: string[] = [];
    for (const word of s.text.trim().split(/\s+/)) {
      const i = lines.length - 1;
      if (i < 0 || lines[i].length + word.length > 29) lines.push(word);
      else lines[i] += " " + word;
    }
    const step = (end - start) / lines.length;
    for (const [i, text] of lines.entries()) {
      cues.push({ start: start + i * step, end: start + (i + 1) * step, text });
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
  ctx.font = "bold " + Math.round(width * 0.055) + "px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = width * 0.009;
  ctx.strokeStyle = "#08111c";
  ctx.fillStyle = "#fff";
  ctx.strokeText(cue.text, width / 2, height * 0.77, width * 0.9);
  ctx.fillText(cue.text, width / 2, height * 0.77, width * 0.9);
  ctx.restore();
}
