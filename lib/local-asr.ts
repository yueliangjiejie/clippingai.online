/**
 * Speech to text on the visitor's own machine.
 *
 * Whisper (quantised) runs through transformers.js in this tab, fetched from a
 * CDN the first time a job starts. The audio never leaves the device. The job
 * is cut into 30-second chunks so the page can paint progress between them.
 */

export type AsrSegment = { start: number; end: number; text: string };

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

function readSegments(output: unknown, offset: number): AsrSegment[] {
  const segments: AsrSegment[] = [];
  const record = output as { chunks?: { timestamp?: [number, number | null]; text?: string }[]; text?: string };
  if (record && Array.isArray(record.chunks) && record.chunks.length) {
    for (const chunk of record.chunks) {
      const stamp = chunk.timestamp;
      const text = (chunk.text || "").trim();
      if (!text) continue;
      const start = typeof stamp?.[0] === "number" ? stamp[0] : 0;
      const end = typeof stamp?.[1] === "number" ? stamp[1] : start + 2;
      segments.push({ start: start + offset, end: end + offset, text });
    }
    return segments;
  }
  const text = (record && record.text ? record.text : "").trim();
  if (text) segments.push({ start: offset, end: offset + 3, text });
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
  const chunkSize = sampleRate * 30;
  const total = Math.max(1, Math.ceil(pcm.length / chunkSize));
  const segments: AsrSegment[] = [];
  for (let index = 0; index < total; index += 1) {
    const from = index * chunkSize;
    const to = Math.min(pcm.length, from + chunkSize);
    const chunk = pcm.slice(from, to);
    const offset = from / sampleRate;
    const output = await asr(chunk, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
      language: null,
      task: "transcribe",
    });
    segments.push(...readSegments(output, offset));
    onProgress("transcribing", 0.25 + (0.72 * (index + 1)) / total, "");
  }
  onProgress("done", 1, "");
  return { segments, model: MODEL };
}
