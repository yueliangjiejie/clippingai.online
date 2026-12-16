/**
 * Speech to text on the visitor's own machine.
 *
 * Whisper (quantised) runs through transformers.js in this tab, fetched from a
 * CDN the first time a job starts. The audio never leaves the device. The job
 * is cut into 30-second chunks so the page can paint progress between them.
 */

import type { Word } from "./clip-core";
export type AsrSegment = Word & { words?: Word[] };

export type AsrResult = {
  segments: AsrSegment[];
  model: string;
};

export type AsrProgress = (stage: string, ratio: number, detail: string) => void;

const CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/+esm";
const MODEL = "Xenova/whisper-base";

type Pipeline = (audio: Float32Array, options: Record<string, unknown>) => Promise<unknown>;

let cached: Pipeline | null = null;

async function loadPipeline(onProgress: AsrProgress): Promise<Pipeline> {
  if (cached) return cached;
  const dynamicImport = new Function("specifier", "return import(specifier);") as (specifier: string) => Promise<Record<string, unknown>>;
  const mod = await dynamicImport(CDN);
  const make = mod.pipeline as (task: string, model: string, options?: Record<string, unknown>) => Promise<Pipeline>;
  if (typeof make !== "function") throw new Error("asr_runtime_missing");
  const env = mod.env as Record<string, unknown> | undefined;
  if (env) {
    env.allowLocalModels = false;
    env.useBrowserCache = true;
  }
  onProgress("loading", 0.02, "");
  const asr = await make("automatic-speech-recognition", MODEL, {
    dtype: "q8",
    quantized: true,
    progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
      if (info && info.status === "progress" && typeof info.progress === "number") {
        onProgress("loading", 0.02 + Math.min(0.23, (info.progress / 100) * 0.23), info.file || "");
      }
    },
  });
  cached = asr;
  return asr;
}

export function readSegments(output: unknown, offset: number, duration:number, wordMode:boolean) {
  const record = output as { chunks?: { timestamp?: [number, number | null]; text?: string }[]; text?: string };
  const segments: AsrSegment[]=[];
  let words:Word[]=[];
  function flush() {
    if (!words.length) return;
    segments.push({start:words[0].start,end:words.at(-1)!.end,text:words.map(w=>w.text).join(" "),words});
    words=[];
  }
  for (const chunk of record.chunks ?? []) {
    const text=chunk.text?.trim();
    if (!text || !chunk.timestamp) continue;
    const [a,b]=chunk.timestamp;
    if (!Number.isFinite(a) || a>=duration) continue;
    const start=offset+Math.max(0,a);
    const end=offset+Math.min(duration,Math.max(a+.02,b ?? a+.45));
    if (!wordMode) { segments.push({start,end,text}); continue; }
    if (words.length && (start-words.at(-1)!.end>.85 || start-words[0].start>11)) flush();
    words.push({start,end,text});
    if (/[.!?。！？]["']?$/.test(text)) flush();
  }
  flush();
  if (!segments.length && record.text?.trim()) segments.push({start:offset,end:offset+duration,text:record.text.trim()});
  return segments;
}

export async function transcribeOnDevice(
  pcm: Float32Array,
  sampleRate: number,
  onProgress: AsrProgress,
): Promise<AsrResult> {
  // Don't block a local video on a stalled model download. Only time out
  // inactivity during loading, never a long transcription. A late download
  // can still populate the cache but must not update a subsequent run's UI.
  let loading = true;
  let timer: number | undefined;
  const asr = await new Promise<Pipeline>((resolve, reject) => {
    const watch = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => reject(new Error("asr_load_stalled")), 30000);
    };
    watch();
    loadPipeline((stage, progress, detail) => {
      if (!loading) return;
      watch();
      onProgress(stage, progress, detail);
    }).then(resolve, reject);
  }).finally(() => {
    loading = false;
    window.clearTimeout(timer);
  });
  // Prefer a low-energy break in the last three seconds of each Whisper window.
  let wordMode=true;
  const chunkSize = sampleRate * 30;
  const segments: AsrSegment[] = [];
  for (let from=0; from<pcm.length;) {
    let to=Math.min(pcm.length,from+chunkSize);
    if (to<pcm.length) {
      let best=Infinity;
      const step=Math.round(sampleRate*.12);
      for (let i=to-step; i>from+chunkSize*.9; i-=step) {
        let energy=0;
        for (let j=i;j<i+step;j++) energy+=pcm[j]*pcm[j];
        if (energy<best) { best=energy; to=i+Math.floor(step/2); }
      }
    }
    const chunk=pcm.slice(from,to);
    const infer=()=>asr(chunk,{return_timestamps:wordMode ? "word" : true,language:null,task:"transcribe"});
    let output;
    try { output=await infer(); }
    catch (error) {
      if (!wordMode) throw error;
      wordMode=false;
      output=await infer();
    }
    segments.push(...readSegments(output,from/sampleRate,chunk.length/sampleRate,wordMode));
    from=to;
    await new Promise(resolve=>setTimeout(resolve,0));
    onProgress("transcribing",.25+.72*from/pcm.length,"");
  }
  onProgress("done", 1, "");
  return { segments, model: MODEL };
}
