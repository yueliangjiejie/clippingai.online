// Real-frame export: decodes the visitor's own video frames with WebCodecs
// (playback-driven, drawn to canvas), encodes H.264 + AAC and muxes a real
// MP4 with mp4-muxer. Never draws synthetic frames: no file, no export.

import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import type { Clip, SubtitleStyle, Transcript, ExportResult } from "./types";

const OUT_WIDTH = 720;
const OUT_HEIGHT = 1280;
const FPS = 30;

export type ExportProgress = (percent: number) => void;

function styleTag(style: SubtitleStyle): string {
  return style === "none" ? "clean" : style;
}

function formatSrtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const milli = ms % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(milli, 3)}`;
}

/** SRT for one clip's sentences, times rebased to the clip's own start. */
export function clipSrt(clip: Clip, transcript: Transcript, trimStart: number, trimEnd: number): string {
  const start = clip.start + trimStart;
  const end = clip.end + trimEnd;
  let index = 1;
  let out = "";
  for (let i = clip.sentenceStart; i <= clip.sentenceEnd; i++) {
    const sentence = transcript.sentences[i];
    if (!sentence) continue;
    const from = Math.max(0, sentence.start - start);
    const to = Math.min(end - start, sentence.end - start);
    if (to <= from) continue;
    out += `${index}\n${formatSrtTime(from)} --> ${formatSrtTime(to)}\n${sentence.text}\n\n`;
    index++;
  }
  return out;
}

function drawSubtitle(context: CanvasRenderingContext2D, text: string, style: SubtitleStyle) {
  if (style === "none" || !text) return;
  const maxWidth = OUT_WIDTH - 96;
  const fontSize = 44;
  context.font = `700 ${fontSize}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "bottom";
  const words: string[] = [];
  let line = "";
  const units = Array.from(text);
  for (const unit of units) {
    const next = line + unit;
    if (context.measureText(next).width > maxWidth && line) {
      words.push(line);
      line = unit;
    } else line = next;
  }
  if (line) words.push(line);
  const lineHeight = fontSize * 1.35;
  const baseY = OUT_HEIGHT - 140 - (words.length - 1) * lineHeight;
  words.forEach((l, i) => {
    const y = baseY + i * lineHeight;
    const x = OUT_WIDTH / 2;
    if (style === "box") {
      const w = context.measureText(l).width;
      context.fillStyle = "rgba(10, 14, 20, 0.82)";
      context.fillRect(x - w / 2 - 18, y - fontSize - 8, w + 36, fontSize + 24);
    }
    context.lineWidth = style === "outline" ? 7 : 4;
    context.strokeStyle = "rgba(8, 10, 14, 0.9)";
    context.strokeText(l, x, y);
    context.fillStyle = "#FFFFFF";
    context.fillText(l, x, y);
  });
}

/**
 * Export one clip as a 720×1280 MP4 from the source file's real decoded
 * frames. Progress runs 0–100 across the clip's real time.
 */
export async function exportClip(options: {
  file: File;
  clip: Clip;
  subtitleStyle: SubtitleStyle;
  trimStart: number;
  trimEnd: number;
  onProgress: ExportProgress;
  signal?: AbortSignal;
  transcript?: Transcript;
}): Promise<ExportResult> {
  const { file, clip, subtitleStyle, trimStart, trimEnd, onProgress, signal } = options;
  const start = Math.max(0, clip.start + trimStart);
  const end = Math.min(Number.POSITIVE_INFINITY, clip.end + trimEnd);
  const seconds = end - start;
  if (seconds <= 0.2) throw new Error("This clip is too short to export");

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = URL.createObjectURL(file);
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error("This file cannot be played in this browser, so its frames cannot be exported."));
  });
  const sourceEnd = Math.min(end, video.duration);
  const duration = sourceEnd - start;
  if (duration <= 0.2) throw new Error("This clip runs past the end of the video");

  const scale = Math.max(OUT_WIDTH / video.videoWidth, OUT_HEIGHT / video.videoHeight);
  const drawW = Math.round(video.videoWidth * scale);
  const drawH = Math.round(video.videoHeight * scale);
  const drawX = Math.round((OUT_WIDTH - drawW) / 2);
  const drawY = Math.round((OUT_HEIGHT - drawH) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = OUT_WIDTH;
  canvas.height = OUT_HEIGHT;
  const context = canvas.getContext("2d", { alpha: false })!;

  const audioContext = new AudioContext({ sampleRate: 48000 });
  let audioBuffer: AudioBuffer | null = null;
  try {
    audioBuffer = await audioContext.decodeAudioData(await file.arrayBuffer());
  } catch {
    audioBuffer = null; // silent export rather than a failed one
  }

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: OUT_WIDTH, height: OUT_HEIGHT, frameRate: FPS },
    audio: audioBuffer ? { codec: "aac", numberOfChannels: Math.min(2, audioBuffer.numberOfChannels), sampleRate: audioContext.sampleRate } : undefined,
    fastStart: "in-memory",
  });

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => void e,
  });
  videoEncoder.configure({ codec: "avc1.640028", width: OUT_WIDTH, height: OUT_HEIGHT, bitrate: 2_800_000, framerate: FPS });

  let audioDone = Promise.resolve();
  if (audioBuffer) {
    audioDone = (async () => {
      const sampleRate = audioBuffer!.sampleRate;
      const fromSample = Math.floor(start * sampleRate);
      const toSample = Math.min(audioBuffer!.length, Math.floor(sourceEnd * sampleRate));
      const channels = Math.min(2, audioBuffer!.numberOfChannels);
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: () => undefined,
      });
      audioEncoder.configure({ codec: "mp4a.40.2", sampleRate, numberOfChannels: channels, bitrate: 128_000 });
      const CHUNK = 4800;
      for (let s = fromSample; s < toSample; s += CHUNK) {
        const count = Math.min(CHUNK, toSample - s);
        const data = new Float32Array(count * channels);
        for (let c = 0; c < channels; c++) {
          const source = audioBuffer!.getChannelData(Math.min(c, audioBuffer!.numberOfChannels - 1));
          data.set(source.subarray(s, s + count), c * count);
        }
        audioEncoder.encode(new AudioData({
          format: "f32-planar",
          sampleRate,
          numberOfFrames: count,
          numberOfChannels: channels,
          timestamp: Math.round(((s - fromSample) / sampleRate) * 1_000_000),
          data,
        }));
        if (audioEncoder.encodeQueueSize > 24) {
          await new Promise((r) => setTimeout(r, 0));
        }
        if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      }
      await audioEncoder.flush();
    })();
  }

  video.currentTime = start;
  await new Promise<void>((resolve) => {
    const onSeek = () => { video.removeEventListener("seeked", onSeek); resolve(); };
    video.addEventListener("seeked", onSeek);
  });

  let frameCount = 0;
  const started = performance.now();
  await new Promise<void>((resolve, reject) => {
    const step = () => {
      if (signal?.aborted) { reject(new DOMException("Cancelled", "AbortError")); return; }
      const t = video.currentTime;
      if (t >= sourceEnd || video.ended) { resolve(); return; }
      context.fillStyle = "#000";
      context.fillRect(0, 0, OUT_WIDTH, OUT_HEIGHT);
      context.drawImage(video, drawX, drawY, drawW, drawH);
      const sentenceIndex = nearestSentence(options, t);
      const sentence = sentenceIndex >= 0 ? options.transcript?.sentences[sentenceIndex] : undefined;
      drawSubtitle(context, sentence?.text ?? "", subtitleStyle);
      const timestamp = Math.round((t - start) * 1_000_000);
      const videoFrame = new VideoFrame(canvas, { timestamp, duration: 1_000_000 / FPS });
      videoEncoder.encode(videoFrame, { keyFrame: frameCount % (FPS * 2) === 0 });
      videoFrame.close();
      frameCount++;
      onProgress(Math.min(99, Math.round(((t - start) / duration) * 100)));
      if (videoEncoder.encodeQueueSize > 30) video.pause();
      else if (video.paused) void video.play();
      ("requestVideoFrameCallback" in video ? video.requestVideoFrameCallback(() => step()) : requestAnimationFrame(() => step()));
    };
    video.requestVideoFrameCallback(() => step());
    void video.play();
  });
  await videoEncoder.flush();
  await audioDone;
  muxer.finalize();
  video.pause();
  video.removeAttribute("src");
  URL.revokeObjectURL(video.src);
  void audioContext.close();
  const { buffer } = muxer.target as ArrayBufferTarget;
  const wall = (performance.now() - started) / 1000;
  onProgress(100);
  void wall;
  return {
    blob: new Blob([buffer], { type: "video/mp4" }),
    filename: `${clip.id}-${styleTag(subtitleStyle)}-${Math.round(duration)}s.mp4`,
    width: OUT_WIDTH,
    height: OUT_HEIGHT,
    seconds: duration,
  };
}

function nearestSentence(options: { clip: Clip; transcript?: Transcript }, t: number): number {
  if (!options.transcript) return -1;
  for (let i = options.clip.sentenceStart; i <= options.clip.sentenceEnd; i++) {
    const s = options.transcript.sentences[i];
    if (s && t >= s.start && t < s.end) return i;
  }
  return -1;
}
