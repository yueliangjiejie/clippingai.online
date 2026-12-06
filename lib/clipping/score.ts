// Heuristic scoring (no cloud, no "AI virality" claims): hook words, question
// openers, speech pace and density, computed from the transcript only.

import type { AsrWord, Clip, ClipScore, Transcript, TranscriptSentence } from "./types";

const HOOK_WORDS = [
  "why", "how", "secret", "never", "best", "mistake", "stop", "top", "free", "insane", "truth",
  "actually", "nobody", "everyone", "million", "worst", "hack", "trick", "warning", "listen",
  "为什么", "怎么", "如何", "竟然", "居然", "震惊", "揭秘", "秘密", "千万", "注意", "免费", "最重要",
  "千万不要", "诀窍", "真相", "其实", "最", "必", "教你",
];

const QUESTION_MARKS = /[?？]\s*$/;
const CJK = /[\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/;

function isCjk(text: string): boolean {
  return CJK.test(text);
}

/** Word stream → sentences split on punctuation and pauses of 0.7 s+. */
export function buildSentences(words: AsrWord[], duration: number): TranscriptSentence[] {
  const sentences: TranscriptSentence[] = [];
  let current: AsrWord[] = [];
  const flush = () => {
    if (!current.length) return;
    const text = current.map((w) => w.text).join(isCjk(current.map((w) => w.text).join("")) ? "" : " ").trim();
    if (text) sentences.push({ text, start: current[0].start, end: current[current.length - 1].end });
    current = [];
  };
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (!word.text) continue;
    current.push(word);
    const endsSentence = /[.。!！?？]$/.test(word.text);
    const pauseAfter = i + 1 < words.length ? words[i + 1].start - word.end : Infinity;
    if (endsSentence || pauseAfter > 0.7 || current.length > 40) flush();
  }
  flush();
  // Clamp to the media duration so no timecode runs past the file.
  const clamped = sentences.map((s) => ({ ...s, start: Math.min(s.start, Math.max(0, duration - 0.2)), end: Math.min(s.end, duration) })).filter((s) => s.end > s.start);
  return clamped.length ? clamped : sentences;
}

/** Weighted heuristic 0–100 score with the reasons a visitor can read. */
export function scoreSentence(sentence: TranscriptSentence, index: number, total: number, language: string): ClipScore {
  const text = sentence.text;
  const lower = text.toLowerCase();
  const reasons: string[] = [];
  let score = 42;
  const seconds = Math.max(0.5, sentence.end - sentence.start);
  const chars = text.replace(/\s/g, "").length;
  const cjk = isCjk(text);
  const pace = chars / seconds; // chars per second

  const hooks = HOOK_WORDS.filter((h) => lower.includes(h.toLowerCase()));
  if (hooks.length) {
    score += Math.min(18, 9 * hooks.length);
    reasons.push(`Hook phrase: “${hooks[0]}”`);
  }
  if (QUESTION_MARKS.test(text)) {
    score += 12;
    reasons.push("Opens a question");
  }
  if (/^[0-9０-９]/.test(text) || /[0-9０-９]{2,}/.test(text)) {
    score += 8;
    reasons.push("Names a concrete number");
  }
  // Speech pace: 3–6 chars/sec reads well as short-form (CJK chars count double).
  const units = cjk ? chars : Math.round(chars / 2.5);
  const unitPace = units / seconds;
  if (unitPace >= 1.2 && unitPace <= 3.6) {
    score += 12;
    reasons.push(`Pace ${unitPace.toFixed(1)} units/s fits short-form`);
  } else if (unitPace > 3.6) {
    score -= 6;
    reasons.push("Very fast delivery");
  } else {
    score -= 4;
    reasons.push("Slow, contemplative delivery");
  }
  if (seconds >= 4 && seconds <= 16) {
    score += 8;
    reasons.push("Right length for a standalone beat");
  }
  if (index === 0 || index === total - 1) {
    score -= 6;
    reasons.push(index === 0 ? "Intro segment" : "Closing segment");
  }
  const clamped = Math.max(5, Math.min(98, Math.round(score)));
  if (!reasons.length) reasons.push("Steady, self-contained statement");
  return { score: clamped, reasons: reasons.slice(0, 3) };
}

export function buildTranscript(words: AsrWord[], duration: number): Transcript {
  const sentences = buildSentences(words, duration);
  const language = sentences.some((s) => CJK.test(s.text)) ? "zh" : "en";
  return { language, durationSeconds: duration, sentences, words };
}

/**
 * Pick the best clips: sliding runs of consecutive sentences near the target
 * length, scored by their sentences' scores plus a closeness bonus, best
 * first, non-overlapping.
 */
export function selectClips(transcript: Transcript, targetSeconds: number, maxClips: number): Clip[] {
  const { sentences } = transcript;
  if (!sentences.length) return [];
  const scored = sentences.map((s, i) => ({ ...s, index: i, clipScore: scoreSentence(s, i, sentences.length, transcript.language) }));
  type Candidate = { from: number; to: number; seconds: number; mean: number };
  const candidates: Candidate[] = [];
  const target = targetSeconds > 0 ? targetSeconds : Math.min(45, Math.max(20, transcript.durationSeconds / Math.max(3, Math.round(transcript.durationSeconds / 30))));
  for (let from = 0; from < scored.length; from++) {
    let seconds = 0;
    for (let to = from; to < scored.length; to++) {
      seconds = scored[to].end - scored[from].start;
      if (seconds > target * 1.25) break;
      if (seconds >= target * 0.7) {
        let sum = 0;
        for (let k = from; k <= to; k++) sum += scored[k].clipScore.score;
        const mean = sum / (to - from + 1);
        candidates.push({ from, to, seconds, mean });
      }
    }
  }
  candidates.sort((a, b) => {
    const bonus = (c: Candidate) => -Math.abs(c.seconds - target) / target * 8;
    return b.mean + bonus(b) - (a.mean + bonus(a));
  });
  const used = new Set<number>();
  const clips: Clip[] = [];
  for (const candidate of candidates) {
    let clash = false;
    for (let k = candidate.from; k <= candidate.to; k++) if (used.has(k)) { clash = true; break; }
    if (clash) continue;
    for (let k = candidate.from; k <= candidate.to; k++) used.add(k);
    const text = scored.slice(candidate.from, candidate.to + 1).map((s) => s.text).join(cjkJoin(scored[candidate.from].text));
    const reasons: string[] = [];
    for (let k = candidate.from; k <= candidate.to; k++) for (const r of scored[k].clipScore.reasons) if (!reasons.includes(r) && reasons.length < 3) reasons.push(r);
    const mean = Math.round(candidate.mean + 8 * (1 - Math.abs(candidate.seconds - target) / target));
    clips.push({
      id: `clip-${String(clips.length + 1).padStart(2, "0")}`,
      start: Math.max(0, scored[candidate.from].start),
      end: Math.min(transcript.durationSeconds, scored[candidate.to].end),
      text,
      sentenceStart: candidate.from,
      sentenceEnd: candidate.to,
      score: { score: Math.max(5, Math.min(98, mean)), reasons: reasons.length ? reasons : ["Best-scoring stretch of this length"] },
    });
    if (clips.length >= maxClips) break;
  }
  clips.sort((a, b) => b.score.score - a.score.score);
  return clips.map((clip, i) => ({ ...clip, id: `clip-${String(i + 1).padStart(2, "0")}` }));
}

function cjkJoin(firstSentence: string): string {
  return isCjk(firstSentence) ? "" : " ";
}
