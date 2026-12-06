/// <reference lib="webworker" />
// Speech recognition worker: whisper-base (multilingual, Chinese + English)
// through transformers.js v3, WebGPU when the browser has it, WASM otherwise.
// The model downloads on first use, in the visitor's browser only; the audio
// never leaves the device.

import { pipeline, env } from "@huggingface/transformers";

env.allowLocalModels = false;

type LoadRequest = { id: number; type: "load" };
type TranscribeRequest = { id: number; type: "transcribe"; pcm: Float32Array; sampleRate: number };
type In = LoadRequest | TranscribeRequest;

type ProgressMessage = {
  id: number;
  type: "progress";
  stage: "download" | "transcribe";
  percent: number;
  file?: string;
};
type OkMessage = { id: number; type: "done"; ok: true; language: string; words: { text: string; start: number; end: number }[] };
type ErrorMessage = { id: number; type: "done"; ok: false; error: string };
type Out = ProgressMessage | OkMessage | ErrorMessage;

// Pinned model repo made for transformers.js word-level timestamps.
const MODEL = "onnx-community/whisper-base_timestamped";

type AsrPipeline = (
  audio: Float32Array,
  opts: Record<string, unknown>,
) => Promise<{ text: string; language?: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>;

let asr: AsrPipeline | null = null;

const post = (message: Out, transfer?: Transferable[]) =>
  transfer ? (self as unknown as Worker).postMessage(message, transfer) : (self as unknown as Worker).postMessage(message);

async function load(request: LoadRequest) {
  try {
    if (!asr) {
      const device = typeof navigator !== "undefined" && "gpu" in navigator ? "webgpu" : "wasm";
      asr = (await pipeline("automatic-speech-recognition", MODEL, {
        device: device as "webgpu" | "wasm",
        dtype: device === "webgpu" ? "fp16" : "q8",
        progress_callback: (p: { status: string; file?: string; progress?: number }) => {
          if (p.status === "progress" && typeof p.progress === "number") {
            post({ id: request.id, type: "progress", stage: "download", percent: Math.round(p.progress), file: p.file });
          }
        },
      })) as unknown as AsrPipeline;
    }
    post({ id: request.id, type: "done", ok: true, language: "", words: [] });
  } catch (error) {
    post({ id: request.id, type: "done", ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}

async function transcribe(request: TranscribeRequest) {
  if (!asr) {
    post({ id: request.id, type: "done", ok: false, error: "Model is not loaded" });
    return;
  }
  try {
    const run = async (timestamps: "word" | true) =>
      await (asr as unknown as (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; language?: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>)(
        request.pcm,
        {
          return_timestamps: timestamps,
          chunk_length_s: 30,
          stride_length_s: 5,
          language: null,
          task: "transcribe",
          callback_function: (items: { beams?: { token_callback_function?: unknown } }[]) => {
            void items;
          },
        },
      );
    let chunks: { text: string; timestamp: [number, number | null] }[];
    let words: { text: string; start: number; end: number }[];
    try {
      const out = await run("word");
      chunks = out.chunks ?? [];
      words = chunks.map((c) => ({
        text: (c.text ?? "").trim(),
        start: c.timestamp[0] ?? 0,
        end: c.timestamp[1] ?? (c.timestamp[0] ?? 0) + 0.3,
      }));
      if (!words.length) throw new Error("no word timestamps");
    } catch {
      const out = await run(true);
      chunks = out.chunks ?? [];
      words = [];
      for (const c of chunks) {
        const start = c.timestamp[0] ?? 0;
        const end = c.timestamp[1] ?? start + 1;
        const pieces = (c.text ?? "").trim().split(/\s+/).filter(Boolean);
        if (!pieces.length) continue;
        const step = Math.max(0.2, (end - start) / pieces.length);
        pieces.forEach((piece, i) => words.push({ text: piece, start: start + i * step, end: start + (i + 1) * step }));
      }
      if (!words.length) throw new Error("No speech found in this video");
    }
    post({ id: request.id, type: "done", ok: true, language: "", words }, [request.pcm.buffer]);
  } catch (error) {
    post({ id: request.id, type: "done", ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}

self.onmessage = (event: MessageEvent<In>) => {
  const request = event.data;
  if (request.type === "load") void load(request);
  else if (request.type === "transcribe") void transcribe(request);
};
