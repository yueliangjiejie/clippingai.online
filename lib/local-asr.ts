// Local speech recognition for the free tier: Whisper-base runs entirely in
// the visitor's browser (WebGPU when available, WASM otherwise), via
// transformers.js. The file never uploads. Timestamps come from the model,
// so every timecode sits inside the media's real duration.

export type Segment = { text: string; start: number; end: number };

export type DecodedAudio = {
  pcm: Float32Array; // mono, 16 kHz
  duration: number; // seconds, from the audio itself
};

const TARGET_RATE = 16000;

import { installAsrModelFetch, asrModelEnv, ASR_MODEL_ID } from "./asr-model-loader";

/** Decode the file's audio track with the Web Audio API and resample to 16 kHz mono. */
export async function decodeAudioFile(file: Blob): Promise<DecodedAudio> {
  const bytes = await file.arrayBuffer();
  const ctx = new AudioContext({ sampleRate: TARGET_RATE });
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(bytes);
  } finally {
    void ctx.close();
  }
  if (buffer.length === 0) throw new DecodeError("no audio frames");
  // Mix down to mono.
  const mono = new Float32Array(buffer.length);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
  }
  return { pcm: mono, duration: buffer.duration };
}

export class DecodeError extends Error {}

export class ModelError extends Error {}

export type AsrProgress = {
  onModelProgress?: (percent: number) => void;
  onTranscribeProgress?: (fraction: number) => void;
};

let asrPipeline: Awaited<ReturnType<typeof loadPipeline>> | null = null;

async function loadPipeline(onModelProgress?: (percent: number) => void) {
  const { pipeline, env } = await import("@huggingface/transformers");
  installAsrModelFetch();
  asrModelEnv(env);
  // The self-hosted model is the q8 build, so both devices load the same
  // weights; a device that fails falls back to the other with the same files.
  // navigator.gpu can exist while no adapter is actually available (headless
  // browsers, disabled GPUs): probe it, and only take webgpu when one answers.
  let device: "webgpu" | "wasm" = "wasm";
  try {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
    device = gpu && (await gpu.requestAdapter()) ? "webgpu" : "wasm";
  } catch {
    device = "wasm";
  }
  const make = (dev: "webgpu" | "wasm") =>
    pipeline("automatic-speech-recognition", ASR_MODEL_ID, {
      dtype: "q8",
      device: dev,
      progress_callback: (p: { status?: string; progress?: number }) => {
        if (p?.status === "progress" && typeof p.progress === "number") onModelProgress?.(p.progress);
      },
    });
  let pipe;
  try {
    pipe = await make(device);
  } catch (err) {
    if (device !== "webgpu") throw err;
    pipe = await make("wasm");
  }
  return pipe;
}

/** Transcribe the decoded audio to per-sentence segments with real timestamps. */
export async function transcribeLocal(audio: DecodedAudio, progress: AsrProgress = {}): Promise<Segment[]> {
  progress.onModelProgress?.(0);
  try {
    asrPipeline = asrPipeline ?? (await loadPipeline(progress.onModelProgress));
  } catch (err) {
    throw new ModelError(err instanceof Error ? err.message : String(err));
  }
  progress.onModelProgress?.(100);

  const out = await asrPipeline(audio.pcm, {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
    chunk_callback: (chunk: { timestamp: [number, number | null] }) => {
      const end = chunk.timestamp?.[1];
      if (typeof end === "number" && audio.duration > 0) {
        progress.onTranscribeProgress?.(Math.min(1, end / audio.duration));
      }
    },
  });

  const raw = (out as { chunks?: { text: string; timestamp: [number, number | null] }[] }).chunks ?? [];
  const segments: Segment[] = [];
  for (const c of raw) {
    const text = (c.text ?? "").trim();
    if (!text) continue;
    const start = Number(c.timestamp?.[0] ?? 0);
    const end = Number(c.timestamp?.[1] ?? start);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    // The model can drift past the real duration on trailing silence: clamp.
    const clampedEnd = Math.min(Math.max(end, start), audio.duration);
    segments.push({ text, start: Math.max(0, Math.min(start, audio.duration)), end: clampedEnd });
  }
  return segments;
}
