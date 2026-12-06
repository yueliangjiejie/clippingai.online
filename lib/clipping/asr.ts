// Client wrapper for the ASR worker. Decodes the chosen video's audio to
// 16 kHz mono PCM and returns word-level timestamps from whisper-base.
// Progress is reported as named stages so the page can draw one honest bar.

import type { AsrWord } from "./types";

type Reply =
  | { id: number; type: "progress"; stage: "download" | "transcribe"; percent: number; file?: string }
  | { id: number; type: "done"; ok: true; language: string; words: AsrWord[] }
  | { id: number; type: "done"; ok: false; error: string };

const SAMPLE_RATE = 16000;

export type AsrProgress = (stage: "download" | "loading" | "transcribing", percent: number, detail?: string) => void;

export class AsrError extends Error {
  readonly code: "model_load" | "no_speech" | "decode";
  constructor(code: AsrError["code"], message: string) {
    super(message);
    this.name = "AsrError";
    this.code = code;
  }
}

/** Decode any browser-playable media file's audio to mono 16 kHz PCM. */
export async function decodeToMonoPcm(file: File, signal?: AbortSignal): Promise<Float32Array> {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    signal?.throwIfAborted();
    const pcm = new Float32Array(buffer.length);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i++) pcm[i] += data[i] / buffer.numberOfChannels;
    }
    return pcm;
  } catch (error) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    throw new AsrError("decode", error instanceof Error ? `Could not read this file's audio (${error.message}).` : "Could not read this file's audio.");
  } finally {
    void context.close();
  }
}

export class WhisperTranscriber {
  private worker: Worker | null = null;
  private sequence = 0;
  private pending = new Map<number, { resolve: (reply: Reply) => void; reject: (error: Error) => void }>();
  private loaded = false;
  private abort: AbortController | null = null;

  private ensureWorker(onProgress: AsrProgress, requestId: number) {
    if (this.worker) return;
    const worker = new Worker(new URL("../../workers/asr.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const job = this.pending.get(event.data.id);
      if (!job) return;
      const reply = event.data;
      if (reply.type === "progress") {
        onProgress(reply.stage === "download" ? "download" : "transcribing", reply.percent, reply.file);
        return;
      }
      this.pending.delete(reply.id);
      job.resolve(reply);
    };
    worker.onerror = () => {
      const error = new AsrError("model_load", "The speech recognition engine could not start in this browser.");
      for (const job of this.pending.values()) job.reject(error);
      this.pending.clear();
    };
    this.worker = worker;
  }

  private call(message: Record<string, unknown>, transfer: Transferable[]): Promise<Reply> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ ...message, id }, transfer);
    });
  }

  /** Load the model first so the download progress is its own stage. */
  async ensureLoaded(onProgress: AsrProgress, signal?: AbortSignal) {
    if (this.loaded) return;
    this.ensureWorker(onProgress, 0);
    const reply = await this.call({ type: "load" }, []);
    if (reply.type !== "done" || !reply.ok) throw new AsrError("model_load", `The speech recognition model could not load: ${reply.type === "done" ? reply.error : "no answer"}`);
    this.loaded = true;
  }

  async transcribe(file: File, onProgress: AsrProgress, signal?: AbortSignal): Promise<{ words: AsrWord[]; duration: number }> {
    signal?.throwIfAborted();
    onProgress("loading", 0);
    await this.ensureLoaded((stage, percent, detail) => onProgress(stage, percent, detail), signal);
    signal?.throwIfAborted();
    const pcm = await decodeToMonoPcm(file, signal);
    const duration = pcm.length / SAMPLE_RATE;
    if (duration < 0.5) throw new AsrError("no_speech", "This file has almost no audio.");
    const reply = await this.call({ type: "transcribe", pcm, sampleRate: SAMPLE_RATE }, [pcm.buffer]);
    if (reply.type !== "done" || !reply.ok) throw new AsrError("no_speech", reply.type === "done" ? reply.error : "No answer from the recognizer");
    return { words: reply.words, duration };
  }

  dispose() {
    this.abort?.abort();
    this.worker?.terminate();
    this.worker = null;
    this.loaded = false;
  }
}
