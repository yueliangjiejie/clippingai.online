// Highlight ranking: turn a real transcript (per-sentence segments with real
// timestamps) into scored clip candidates. Everything is computed from the
// visitor's own words and audio — nothing is canned.

import type { Segment } from "./local-asr";

export type Clip = {
  id: string;
  title: string;
  start: number;
  end: number;
  score: number; // 0–100
  why: string;
  segments: Segment[]; // sentences inside the window, real timestamps
};

const HOOK_WORDS = [
  "why", "how", "never", "always", "secret", "mistake", "stop", "start", "biggest",
  "best", "worst", "should", "trick", "rule", "truth", "most", "nobody", "everyone",
  "problem", "answer", "first", "last", "actually", "important",
];

export type Preset = "30" | "60" | "90" | "auto";

function targetSeconds(preset: Preset): [number, number] {
  switch (preset) {
    case "30": return [22, 34];
    case "60": return [50, 68];
    case "90": return [80, 98];
    default: return [24, 45];
  }
}

function clampText(text: string, max: number) {
  const t = text.trim();
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + "…";
}

function rms(pcm: Float32Array, from: number, to: number, sampleRate: number) {
  const a = Math.max(0, Math.floor(from * sampleRate));
  const b = Math.min(pcm.length, Math.floor(to * sampleRate));
  let sum = 0;
  for (let i = a; i < b; i++) sum += pcm[i] * pcm[i];
  return b > a ? Math.sqrt(sum / (b - a)) : 0;
}

export function rankHighlights(
  segments: Segment[],
  pcm: Float32Array,
  sampleRate: number,
  preset: Preset,
): Clip[] {
  const spoken = segments.filter((s) => s.text.length > 0);
  if (spoken.length === 0) return [];
  const [minLen0, maxLen0] = targetSeconds(preset);
  const total = spoken[spoken.length - 1].end;
  // Media shorter than the target window (a 52 s trailer under the 60 s
  // preset) still gets clips: relax the window to half the spoken span.
  const minLen = total < minLen0 ? Math.max(6, Math.floor(total * 0.5)) : minLen0;
  const maxLen = total < minLen0 ? total : maxLen0;

  type Candidate = { start: number; end: number; score: number; why: string; segs: Segment[] };
  const candidates: Candidate[] = [];

  for (let i = 0; i < spoken.length; i++) {
    for (let j = i; j < spoken.length; j++) {
      const start = spoken[i].start;
      const end = spoken[j].end;
      const len = end - start;
      if (len < minLen) continue;
      if (len > maxLen + 8) break;
      const segs = spoken.slice(i, j + 1);
      const words = segs.map((s) => s.text).join(" ").split(/\s+/).filter(Boolean);
      const wps = words.length / Math.max(len, 1);

      const firstWords = words.slice(0, 8).join(" ").toLowerCase();
      const hooks = HOOK_WORDS.filter((w) => firstWords.includes(w)).length;
      const completes = /\b(is|are|was|that|because|so|right|yeah|day|now)\b.*[.!?]$/.test(segs[segs.length - 1].text.trim());
      const startsClean = /^(and|so|but|um|uh|the)\b/i.test(words[0] ?? "") ? 0 : 1;
      const energy = rms(pcm, start, end, sampleRate);

      const hookScore = Math.min(35, hooks * 12 + (/\d/.test(firstWords) ? 6 : 0));
      const completeScore = completes ? 25 : 10;
      const densityScore = Math.min(25, wps * 10);
      const energyScore = Math.min(10, energy * 40);
      const cleanScore = startsClean * 5;
      const score = Math.round(hookScore + completeScore + densityScore + energyScore + cleanScore);

      const why = hooks >= 2
        ? `hook`
        : completes && wps > 2.2
          ? `complete`
          : wps > 2.2
            ? `dense`
            : `steady`;
      candidates.push({ start, end, score: Math.max(20, Math.min(98, score)), why, segs });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked: Candidate[] = [];
  for (const c of candidates) {
    if (picked.some((p) => c.start < p.end && p.start < c.end)) continue;
    picked.push(c);
    if (picked.length >= 4) break;
  }
  picked.sort((a, b) => b.score - a.score);

  const bestScore = picked[0]?.score ?? 0;
  return picked.map((c, i) => {
    const words = c.segs.map((s) => s.text).join(" ").split(/\s+/).filter(Boolean);
    const firstWords = words.slice(0, 8).join(" ").toLowerCase();
    let why: string;
    if (i === 0) why = "top";
    else if (/^(why|how)\b/.test(firstWords) || /\d/.test(firstWords)) why = "hook";
    else if (words.length / (c.end - c.start) > 2.2) why = "dense";
    else why = "complete";
    const title = clampText(c.segs[0].text, 68);
    return {
      id: `clip-${String(i + 1).padStart(2, "0")}`,
      title,
      start: c.start,
      end: c.end,
      score: c.score,
      why,
      segments: c.segs,
    };
  });
}

export function bestScore(clips: Clip[]): number {
  return clips.reduce((m, c) => Math.max(m, c.score), 0);
}

function srtTime(t: number) {
  const ms = Math.floor((t % 1) * 1000);
  const s = Math.floor(t) % 60;
  const m = Math.floor(t / 60) % 60;
  const h = Math.floor(t / 3600);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

export function buildSrt(segments: Segment[]): string {
  return segments
    .map((s, i) => `${i + 1}\n${srtTime(s.start - segments[0].start)} --> ${srtTime(s.end - segments[0].start)}\n${s.text}\n`)
    .join("\n");
}

export function buildJson(clip: Clip): string {
  return JSON.stringify(
    {
      clip: clip.id,
      title: clip.title,
      score: clip.score,
      why: clip.why,
      start: Number(clip.start.toFixed(2)),
      end: Number(clip.end.toFixed(2)),
      durationSeconds: Number((clip.end - clip.start).toFixed(2)),
      aspect: "9:16",
      watermark: false,
      segments: clip.segments.map((s) => ({ text: s.text, start: Number(s.start.toFixed(2)), end: Number(s.end.toFixed(2)) })),
    },
    null,
    2,
  );
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function formatClock(t: number) {
  const s = Math.floor(t) % 60;
  const m = Math.floor(t / 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
