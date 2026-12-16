/**
 * The site's analysis core: everything the workbench computes from a visitor's
 * own material — sentence boundaries, the four scores with their Chinese
 * reasons, the candidate clips, the 9:16 crop track and the exported files.
 *
 * Pure functions only: no DOM, no network, so the same code runs in the browser
 * tool and in the site's own measurement scripts.
 */

export type ClipScores = {
  hook: number;
  density: number;
  completeness: number;
  emotion: number;
};

export type Word = { start: number; end: number; text: string };

export type Sentence = {
  words?: Word[];
  id: string;
  start: number;
  end: number;
  text: string;
};

export type Candidate = {
  pairFocus?: "left" | "right" | "wide";
  original?: { start: number; end: number };
  visual?: { bpm?: number; silent: boolean; activity: number };
  id: string;
  start: number;
  end: number;
  scores: ClipScores;
  total: number;
  reason: string;
  caution: string;
  text: string;
};

export type VoiceRun = { start: number; end: number };

export type CropTrack = {
  centerPct: number;
  cropWidthPct: number;
  keyframes: { time: number; centerPct: number }[];
};

export const SCORE_KEYS = ["hook", "density", "completeness", "emotion"] as const;
export type ScoreKey = (typeof SCORE_KEYS)[number];

export const SCORE_LABELS: Record<ScoreKey, string> = {
  hook: "Opening hook",
  density: "Information density",
  completeness: "Self-contained",
  emotion: "Emotional charge",
};

const WEIGHTS: Record<ScoreKey, number> = {
  hook: 0.3,
  density: 0.25,
  completeness: 0.25,
  emotion: 0.2,
};

/** Speech pace used when only text is available: Mandarin read-aloud speed. */
export const CHARS_PER_SECOND = 4.2;

const HOOK_WORDS = [
  // English hooks
  "why", "how", "never", "stop", "the truth", "no one tells you", "mistake", "everyone",
  "actually", "turns out", "you should", "did you know", "here's", "watch",
  "listen", "wait", "the trick", "the biggest", "the one thing", "first",
  "last", "warning", "nobody tells you",
  // Chinese hooks
  "为什么",
  "怎么",
  "千万",
  "记住",
  "真相",
  "别再",
  "是不是",
  "要不要",
  "第一",
  "最后",
  "其实",
  "结果",
  "后悔",
  "必看",
  "你有没有",
  "才发现",
];

const DIRECT_ADDRESS = ["you", "your", "we", "us", "you all", "你", "你们", "大家", "咱们"];

const FILLERS = ["um", "uh", "like,", "you know", "i mean", "sort of", "kind of", "basically", "anyway",
  "嗯", "呃", "那个", "然后", "就是", "这个", "怎么说", "对不对", "你知道吗", "的话", "这样子"];

const EMOTION_WORDS = [
  // English emotion words
  "love", "hate", "angry", "scared", "afraid", "amazing", "insane", "crazy",
  "shocking", "unbelievable", "cried", "laugh", "funny", "terrifying", "wild",
  "brutal", "heartbreaking", "obsessed", "nightmare", "best", "worst", "wow",
  "explode", "exploded", "furious", "devastated", "thrilled",
  // Chinese emotion words
  "笑",
  "哭",
  "气死",
  "生气",
  "怕",
  "惊",
  "害怕",
  "喜欢",
  "爱",
  "恨",
  "心疼",
  "绝了",
  "离谱",
  "真的",
  "居然",
  "竟然",
  "崩溃",
  "感动",
  "爽",
  "惨",
  "难受",
  "疯了",
  "救命",
  "太",
];

const VERB_HINTS = [
  "is", "are", "was", "were", "have", "has", "will", "can", "do", "does",
  "did", "make", "made", "see", "saw", "go", "went", "come", "think",
  "give", "let", "feel", "know", "find", "become",
  "是",
  "了",
  "在",
  "有",
  "会",
  "能",
  "要",
  "说",
  "做",
  "看",
  "去",
  "来",
  "想",
  "给",
  "让",
  "把",
  "被",
  "觉得",
  "知道",
  "发现",
  "等于",
  "变成",
];

const LEADING_CONJUNCTIONS = ["and", "so", "but", "because", "however", "also", "then", "besides",
  "然后", "所以", "但是", "因为", "而且", "不过", "接着", "另外", "还有", "那"];

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function countAny(text: string, words: string[]): number {
  const hay = text.toLowerCase();
  let n = 0;
  for (const raw of words) {
    const w = raw.toLowerCase();
    let from = 0;
    for (;;) {
      const at = hay.indexOf(w, from);
      if (at < 0) break;
      n += 1;
      from = at + w.length;
    }
  }
  return n;
}

/** M:SS.s, the timecode the tool writes everywhere (2 -> "0:02.0"). */
export function formatTimecode(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(s / 60);
  const rest = s - minutes * 60;
  const whole = Math.floor(rest);
  const tenth = Math.min(9, Math.floor((rest - whole) * 10 + 1e-6));
  return `${minutes}:${String(whole).padStart(2, "0")}.${tenth}`;
}

/** HH:MM:SS,mmm for SubRip files. */
export function formatSrtClock(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const ms = Math.round((s - Math.floor(s)) * 1000);
  const total = Math.floor(s);
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")},${String(
    Math.min(999, ms),
  ).padStart(3, "0")}`;
}

/** Split pasted prose into spoken sentences, keeping their punctuation. */
export function splitSentences(text: string): string[] {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.split(/(?<=[。！？!?；;…])|(?<=[.])\s+|\n+/);
  const out: string[] = [];
  for (const raw of parts) {
    const piece = raw
      .trim()
      .replace(/^[-–—*·•]>?\s*/, "")
      .replace(/^\d+[.、)）]\s*/, "")
      .trim();
    if (!piece) continue;
    if (piece.length <= 60) {
      out.push(piece);
      continue;
    }
    let buffer = "";
    for (const chunk of piece.split(/(?<=[，,、])/)) {
      if (buffer && (buffer + chunk).length > 42) {
        out.push(buffer.trim());
        buffer = chunk;
      } else {
        buffer += chunk;
      }
    }
    if (buffer.trim()) out.push(buffer.trim());
  }
  return out;
}

/** Words spoken per second, for Latin-script text. */
export const WORDS_PER_SECOND = 2.6;

/** Spoken duration of a line: CJK runs at character pace, Latin text at word pace. */
export function spokenSeconds(line: string): number {
  const cjk = (line.match(/[\u3400-\u9fff]/g) ?? []).length;
  const words = (line.toLowerCase().match(/[a-z']+/g) ?? []).length;
  return Math.max(1.2, cjk / CHARS_PER_SECOND + words / WORDS_PER_SECOND);
}

/** Sentence list with estimated timecodes, used when only text is known. */
export function sentencesFromText(text: string, startAt = 0): Sentence[] {
  let t = startAt;
  return splitSentences(text).map((line, i) => {
    const duration = spokenSeconds(line);
    const sentence: Sentence = { id: `s${i + 1}`, start: t, end: t + duration, text: line };
    t += duration + 0.28;
    return sentence;
  });
}

/** Put recognised text on the voice runs the audio analysis found. */
export function distributeTextOverRuns(runs: VoiceRun[], text: string, fallback: string): Sentence[] {
  const lines = splitSentences(text);
  const chars = lines.join("").length;
  if (!runs.length) return [];
  if (!chars) {
    return runs.map((run, i) => ({
      id: `s${i + 1}`,
      start: run.start,
      end: run.end,
      text: fallback,
    }));
  }
  // Walk the runs and hand each one the slice of text proportional to its share
  // of the spoken time — the ordinary way an alignment works when the model
  // returns segment text without word timings.
  let cursor = 0;
  const total = runs.reduce((sum, r) => sum + Math.max(0.2, r.end - r.start), 0);
  const out: Sentence[] = [];
  runs.forEach((run, index) => {
    const share = Math.max(0.2, run.end - run.start) / total;
    const take = index === runs.length - 1 ? chars - cursor : Math.max(1, Math.round(chars * share));
    const slice = lines.join("").slice(cursor, cursor + take);
    cursor += take;
    out.push({
      id: `s${index + 1}`,
      start: run.start,
      end: run.end,
      text: slice ? slice.trim() : fallback,
    });
  });
  return out;
}

function hookPoints(text: string): number {
  let score = 44;
  if (/[？?]/.test(text.slice(0, 16))) score += 16;
  if (countAny(text.slice(0, 20), DIRECT_ADDRESS) > 0) score += 10;
  if (/\d/.test(text)) score += 9;
  if (countAny(text, HOOK_WORDS) > 0) score += 12;
  const fillers = countAny(text, FILLERS);
  if (fillers >= 2) score -= 10;
  if (text.length < 6) score -= 12;
  if (text.length > 48) score -= 8;
  return score;
}

function densityPoints(text: string, seconds: number): number {
  let score = 56;
  const fillers = countAny(text, FILLERS);
  score -= fillers * 9;
  const chars = text.replace(/\s/g, "").length;
  const pace = seconds > 0 ? chars / seconds : CHARS_PER_SECOND;
  if (pace >= 3.2 && pace <= 6) score += 12;
  else if (pace < 2.4) score -= 10;
  else if (pace > 7) score -= 6;
  const unique = new Set(text.replace(/\s/g, "").split("")).size;
  const ratio = chars ? unique / chars : 0;
  if (ratio > 0.55) score += 10;
  if (chars >= 12) score += 6;
  return score;
}

function completenessPoints(text: string): number {
  let score = 52;
  if (/[。！？!?.]$/.test(text)) score += 16;
  else if (/[，,、]$/.test(text)) score -= 22;
  if (text.length >= 10 && text.length <= 44) score += 12;
  if (text.length < 6) score -= 14;
  if (countAny(text, VERB_HINTS) > 0) score += 10;
  if (LEADING_CONJUNCTIONS.some((word) => text.startsWith(word))) score -= 14;
  if (/[，,]/.test(text) && /[。！？!?]/.test(text)) score += 4;
  return score;
}

function emotionPoints(text: string): number {
  let score = 38;
  const hits = countAny(text, EMOTION_WORDS);
  score += Math.min(36, hits * 9);
  if (/[！!]/.test(text)) score += 10;
  if (/\d/.test(text)) score += 5;
  if (hits === 0 && text.length > 30) score -= 8;
  return score;
}

export function scoreSentence(text: string, seconds: number): ClipScores {
  return {
    hook: clamp(Math.round(hookPoints(text)), 0, 100),
    density: clamp(Math.round(densityPoints(text, seconds)), 0, 100),
    completeness: clamp(Math.round(completenessPoints(text)), 0, 100),
    emotion: clamp(Math.round(emotionPoints(text)), 0, 100),
  };
}

export function totalScore(scores: ClipScores): number {
  let sum = 0;
  for (const key of SCORE_KEYS) sum += scores[key] * WEIGHTS[key];
  return Math.round(clamp(sum, 0, 100));
}

const REASON_LINES: Record<ScoreKey, string> = {
  hook: "The wording suggests a strong opening.",
  density: "The dialogue packs several words into a short time.",
  completeness: "The transcript suggests a complete thought. Check the opening and ending in context.",
  emotion: "Dense with charged words, a natural emotional peak for a vertical clip.",
};

const CAUTION_LINES: Record<ScoreKey, string> = {
  hook: "The opening is flat; moving the question or the conclusion to the front lands harder.",
  density: "There is filler; cutting the repeated half makes this tighter.",
  completeness: "It starts mid-thought; keep a few words on either side when trimming.",
  emotion: "The tone stays level; pair it with a caption card or pick a clip with more swing.",
};

function rankedKeys(scores: ClipScores): ScoreKey[] {
  return [...SCORE_KEYS].sort((a, b) => scores[b] - scores[a]);
}

export function explain(scores: ClipScores): { reason: string; caution: string } {
  const order = rankedKeys(scores);
  const top = order[0];
  const second = order[1];
  const low = order[order.length - 1];
  return {
    reason: `${REASON_LINES[top]}${scores[second] >= 60 ? " " + REASON_LINES[second] : ""}`,
    caution: CAUTION_LINES[low],
  };
}

function averageScores(list: ClipScores[]): ClipScores {
  if (!list.length) return { hook: 0, density: 0, completeness: 0, emotion: 0 };
  const acc: ClipScores = { hook: 0, density: 0, completeness: 0, emotion: 0 };
  for (const item of list) {
    for (const key of SCORE_KEYS) acc[key] += item[key];
  }
  for (const key of SCORE_KEYS) acc[key] = Math.round(acc[key] / list.length);
  return acc;
}

export type CandidateOptions = {
  minDuration?: number;
  maxDuration?: number;
  maxCount?: number;
};

/**
 * Group the scored sentences into the clips a publisher can post: 12–45 s
 * windows, ranked by their own score, never overlapping.
 */
export function buildCandidates(sentences: Sentence[], options: CandidateOptions = {}): Candidate[] {
  const minDuration = options.minDuration ?? 12;
  const maxDuration = options.maxDuration ?? 45;
  const maxCount = options.maxCount ?? 10;
  if (!sentences.length) return [];

  // Recurring, specific words anchor a highlight in the recording's subject.
  // Ignore conversational filler and count each term once per sentence.
  const filler=/^(?:about|above|again|another|because|before|being|could|doing|every|going|gonna|having|hello|maybe|really|right|should|something|start|still|thank|thanks|their|there|these|thing|things|think|those|through|today|using|we're|where|which|while|would|youre|yourself)$/;
  const terms=sentences.map(s=>new Set((s.text.toLowerCase().match(/\p{L}{5,}/gu) ?? []).filter(w=>!filler.test(w))));
  const frequency=new Map<string,number>();
  for (const line of terms) for (const term of line) frequency.set(term,(frequency.get(term)??0)+1);
  const topics=new Set([...frequency].filter(([,n])=>n>=3).sort((a,b)=>b[1]-a[1]).slice(0,24).map(([w])=>w));

  const scored = sentences.map((s) => ({
    sentence: s,
    scores: scoreSentence(s.text, Math.max(0.6, s.end - s.start)),
  }));

  type Window = { start: number; end: number; first: number; last: number; total: number; scores: ClipScores };
  const windows: Window[] = [];

  for (let i = 0; i < scored.length; i += 1) {
    for (let j = i; j < scored.length; j += 1) {
      const from = scored[i].sentence.start;
      const to = scored[j].sentence.end;
      const span = to - from;
      if (span > maxDuration) break;
      // A short recording can stand alone, but a trailing fragment cannot.
      if (span < minDuration && (i > 0 || j < scored.length - 1)) continue;
      const next = sentences[j+1];
      const last = sentences[j].text;
      const pause = next ? next.start-to : Infinity;
      // Keep the answer with a question and avoid starting mid-thought.
      if (next && pause < 4 && /[?？]$/.test(last) && next.end-from<=maxDuration) continue;
      const tail = !next || pause >= 1.2;
      const continuation = /^(?:and|but|because|then|or|which|that)\b/i;
      const brokenStart = i>0 && from-sentences[i-1].end<4 &&
        (/[?？]$/.test(sentences[i-1].text) || continuation.test(sentences[i].text));
      // Prefer a standalone takeaway, question with answer, or example with its conclusion.
      const opening = sentences[i].text;
      const question = opening.length>=15 && /[?？]$/.test(opening);
      const relevant=new Set(terms.slice(i,j+1).flatMap(t=>[...t].filter(w=>topics.has(w))));
      const talk=sentences.slice(i,j+1).map(s=>s.text).join(" ");
      const aside=/\b(sound check|hear me|my (screen|slides|laptop)|the microphone|technical difficulties|disclaimer|legal advice|(?:repeat|hear|heard|catch) (?:your|the) question|thanks? (you )?for (coming|listening)|next speaker)\b/i.test(talk);
      const takeaway=/^(?:how|why|what|when|the (?:key|first|main|reason|problem|difference)|there (?:is|are)|imagine|if you)\b/i.test(opening);
      const fragment=/^[a-z]|^(?:Okay|Well|Yeah|Yes|No)[,?.!]/.test(opening);
      const focus=Math.min(14,4*relevant.size)+(takeaway ? 7 : 0)
        -(aside ? 25 : 0)-(fragment ? 16 : 0)-(opening.length<10 ? 9 : 0)
        -(/\b(?:the|a|an|and|of|for|is|or|to|with|that)[.?!]?$/i.test(last) ? 12 : 0);
      const evidence = sentences.slice(i+1,j+1).some(s=>
        /\b(for example|because|instead|here's|means|result|so we|therefore|that's why)\b|例如|所以|原因/i.test(s.text));
      const incomplete = /[,;:…\-，]$/.test(last) || (next && !tail && !/[.!?。！？]["']?$/.test(last));
      const context = (question && i<j ? 8 : 0) + (evidence ? 5 : 0)
        - (incomplete ? 13 : 0) - (/^(it|they|this|he|she|also|yeah|so)\b/i.test(opening) ? 5 : 0)
        - (/\b(thank you|thanks for|welcome to|subscribe to|any questions)\b/i.test(opening) ? 16 : 0);
      const mainTopic = relevant.size>=2 && /^(?:as |we |for |in |a |the )/i.test(opening);
      const boundary = (mainTopic ? 3 : 0) + focus + context + (tail ? 7 : 0) + (i===0 || from-sentences[i-1].end>=1.2 ? 5 : 0)
        - (brokenStart ? 14 : 0) - (next && !tail && continuation.test(next.text) ? 9 : 0)
        - (next && !/[.!?。！？]$/.test(last) ? 7 : 0)
        - Math.min(7,Math.abs(span-22)*.48);
      const slice = scored.slice(i, j + 1);
      const scores = averageScores(slice.map((x) => x.scores));
      const strongest = Math.max(...slice.map((x) => x.scores.emotion));
      const combined = averageScores(slice.map((x) => x.scores));
      const total = Math.round(
        clamp(
          combined.hook * 0.28 +
            combined.density * 0.24 +
            combined.completeness * 0.26 +
            combined.emotion * 0.12 +
            strongest * 0.1 + boundary,
          0,
          100,
        ),
      );
      windows.push({ start: from, end: to, first: i, last: j, total, scores });
      if (tail || (span >= 30 && !incomplete)) break;
    }
  }

  windows.sort((a, b) => b.total - a.total);
  const picked: Window[] = [];
  for (const win of windows) {
    if (picked.length >= maxCount) break;
    if (picked.some((p) => win.first <= p.last && p.first <= win.last)) continue;
    // Skip nearly identical repeated takes even at disjoint timestamps.
    const windowTerms = (w: Window) => new Set(sentences.slice(w.first,w.last+1)
      .flatMap(s=>s.text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []));
    const words=windowTerms(win);
    if (words.size>=5 && picked.some(p=>{
      const other=windowTerms(p);
      return [...words].filter(w=>other.has(w)).length >= .8*Math.max(words.size,other.size);
    })) continue;
    picked.push(win);
  }
  picked.sort((a, b) => a.first - b.first);

  return picked.map((win, index) => {
    const text = sentences
      .slice(win.first, win.last + 1)
      .map((s) => s.text)
      .join(" ");
    const why = explain(win.scores);
    return {
      id: `c${index + 1}`,
      start: !sentences[win.first].words ? win.start : Math.max(0,win.start-Math.min(.12,Math.max(0,win.start-(sentences[win.first-1]?.end ?? 0))/2)),
      end: !sentences[win.last].words ? win.end : win.end+Math.min(.12,Math.max(0,(sentences[win.last+1]?.start ?? win.end)-win.end)/2),
      scores: win.scores,
      total: win.total,
      reason: why.reason,
      caution: why.caution,
      text,
    };
  });
}

/** Publish order: strongest first, which is the order the tool recommends. */
export function publishOrder(candidates: Candidate[]): Candidate[] {
  return [...candidates].sort((a, b) => b.total - a.total);
}

/** Fit a 9:16 crop inside the input without stretching the subject. */
export function buildCropTrack(centerPct: number, durationSeconds: number, aspect = 16/9): CropTrack {
  const safe = clamp(Math.round(centerPct), 0, 100);
  const cropWidthPct = Math.min(100, 100 * 9 / 16 / aspect);
  const half = cropWidthPct / 2;
  const clamped = clamp(safe, Math.ceil(half), Math.floor(100 - half));
  const duration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  const keyframes: { time: number; centerPct: number }[] = [];
  const steps = duration > 0 ? 5 : 1;
  for (let i = 0; i < steps; i += 1) {
    keyframes.push({ time: (duration * i) / Math.max(1, steps - 1), centerPct: clamped });
  }
  return { centerPct: clamped, cropWidthPct, keyframes };
}

export function buildSrt(candidates: Candidate[], fallbackText: string): string {
  return candidates
    .map((c, i) => {
      const body = c.text.trim() || fallbackText;
      return `${i + 1}\n${formatSrtClock(c.start)} --> ${formatSrtClock(c.end)}\n${body}\n`;
    })
    .join("\n");
}

export function buildClipManifest(
  candidates: Candidate[],
  meta: { file: string; duration: number; resolution: string; crop: CropTrack },
): string {
  return JSON.stringify(
    {
      tool: "ai-video-clip",
      source: meta.file,
      durationSeconds: Math.round(meta.duration * 10) / 10,
      resolution: meta.resolution,
      aspect: "9:16",
      crop: { centerPct: meta.crop.centerPct, cropWidthPct: meta.crop.cropWidthPct },
      clips: candidates.map((c, i) => ({
        order: i + 1,
        start: Math.round(c.start * 10) / 10,
        end: Math.round(c.end * 10) / 10,
        timecode: `${formatTimecode(c.start)}–${formatTimecode(c.end)}`,
        scores: c.scores,
        total: c.total,
        reason: c.reason,
        caution: c.caution,
        srt: `clip-${String(i + 1).padStart(2, "0")}.srt`,
      })),
    },
    null,
    2,
  );
}

/** Rough local run time shown before the job starts, in seconds. */
export function estimateRunSeconds(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  return Math.max(3, Math.round(durationSeconds * 0.12));
}

/**
 * Voice activity detection over an RMS envelope.
 * `energy` holds one RMS value per `stepMs`; runs shorter than 0.35 s are noise,
 * gaps shorter than 0.28 s are the same sentence.
 */
export function findVoiceRuns(energy: number[], stepMs = 50): VoiceRun[] {
  if (!energy.length) return [];
  const sorted = [...energy].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const peak = sorted[sorted.length - 1] ?? 0;
  const threshold = Math.max(median * 1.9, peak * 0.12, 0.004);
  const step = stepMs / 1000;
  const runs: VoiceRun[] = [];
  let start = -1;
  for (let i = 0; i < energy.length; i += 1) {
    const loud = energy[i] >= threshold;
    if (loud && start < 0) start = i;
    if (!loud && start >= 0) {
      runs.push({ start: start * step, end: i * step });
      start = -1;
    }
  }
  if (start >= 0) runs.push({ start: start * step, end: energy.length * step });

  const merged: VoiceRun[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && run.start - last.end < 0.28) last.end = run.end;
    else merged.push({ ...run });
  }
  const spoken = merged.filter((run) => run.end - run.start >= 0.35);

  // Split a long monologue into sentence-sized pieces at its quietest points.
  const out: VoiceRun[] = [];
  for (const run of spoken) {
    const span = run.end - run.start;
    if (span <= 12) {
      out.push(run);
      continue;
    }
    const pieces = Math.ceil(span / 9);
    for (let p = 0; p < pieces; p += 1) {
      out.push({
        start: run.start + (span * p) / pieces,
        end: run.start + (span * (p + 1)) / pieces,
      });
    }
  }
  return out;
}

export function summariseScores(scores: ClipScores): string {
  return SCORE_KEYS.map((key) => `${SCORE_LABELS[key]} ${scores[key]}`).join(" · ");
}
