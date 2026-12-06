// MP4 export: real frames from the visitor's file, re-encoded with WebCodecs
// and muxed to MP4 with mediabunny. The canvas draws the actual video frame
// cropped to 9:16, with burned-in captions from the real transcript. No
// synthetic card stands in for a frame; if WebCodecs is missing, export is
// reported unavailable instead of faked.

import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource } from "mediabunny";
// Optional encoder package, version-matched to mediabunny
import { registerAacEncoder } from "@mediabunny/aac-encoder";

try {
  registerAacEncoder();
} catch {
  // already registered or unavailable; Opus is the fallback codec below
}

export type ExportOptions = {
  file: Blob;
  start: number;
  end: number;
  segments: { text: string; start: number; end: number }[];
  captions: boolean;
  width: number; // 720
  height: number; // 1280
  fps?: number;
  onProgress?: (fraction: number) => void;
};

export function canExportMp4(): boolean {
  return typeof window !== "undefined" && "VideoEncoder" in window;
}

const audioCtx: AudioContext | null = null;
export function decodeAudioBuffer(file: Blob): Promise<AudioBuffer> {
  const bytes = file.arrayBuffer();
  const ctx = new AudioContext();
  return bytes.then((b) => ctx.decodeAudioData(b));
}
export { audioCtx };

export async function exportClipMp4(opts: ExportOptions): Promise<Blob> {
  const { file, start, end, segments, captions, width, height } = opts;
  const fps = opts.fps ?? 24;
  const duration = end - start;

  const video = document.createElement("video");
  video.src = URL.createObjectURL(file);
  video.muted = true;
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error("video decode failed"));
  });
  video.currentTime = start;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx2d = canvas.getContext("2d")!;

  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const videoSource = new CanvasSource(canvas, { codec: "avc", bitrate: 2_500_000 });
  output.addVideoTrack(videoSource, { frameRate: fps });

  let audioSource: AudioBufferSource | null = null;
  try {
    const buffer = await decodeAudioBuffer(file);
    const sampleRate = buffer.sampleRate;
    const from = Math.floor(start * sampleRate);
    const to = Math.min(buffer.length, Math.floor(end * sampleRate));
    const sliced = new AudioBuffer({
      length: Math.max(1, to - from),
      numberOfChannels: buffer.numberOfChannels,
      sampleRate,
    });
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      sliced.copyToChannel(buffer.getChannelData(ch).subarray(from, to), ch);
    }
    const codec = AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate, numberOfChannels: 2, bitrate: 131_072 }).then(
      (s) => (s.supported ? "aac" : "opus"),
    );
    audioSource = new AudioBufferSource({ codec: await codec, bitrate: 131_072 });
    output.addAudioTrack(audioSource);
    await audioSource.add(sliced);
    await audioSource.close();
  } catch {
    // No decodable audio: ship a video-only MP4 rather than failing the export.
  }

  await output.start();

  const frameDur = 1 / fps;
  let t = start;
  let nextCaption = 0;
  while (t < end - frameDur / 2) {
    await seek(video, t);
    drawFrame(ctx2d, video, width, height);
    if (captions) {
      while (nextCaption < segments.length && segments[nextCaption].end - start <= t - start) nextCaption++;
      const seg = segments[nextCaption];
      if (seg && seg.start - start <= t - start) drawCaption(ctx2d, seg.text, width, height);
    }
    await videoSource.add(t - start, frameDur);
    opts.onProgress?.((t - start) / duration);
    t += frameDur;
  }
  await videoSource.close();
  await output.finalize();

  URL.revokeObjectURL(video.src);
  const buffer = output.target.buffer;
  if (!buffer) throw new Error("muxer produced no data");
  return new Blob([buffer], { type: "video/mp4" });
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done);
    video.currentTime = time;
  });
}

function drawFrame(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, w: number, h: number) {
  const vw = video.videoWidth || w;
  const vh = video.videoHeight || h;
  // Cover-crop to 9:16, centered on the picture (speaker framing).
  const scale = Math.max(w / vw, h / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function drawCaption(ctx: CanvasRenderingContext2D, text: string, w: number, h: number) {
  const fontSize = Math.round(w * 0.055);
  ctx.font = `600 ${fontSize}px "Source Sans 3", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const maxChars = Math.floor(w / (fontSize * 0.62));
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  const shown = lines.slice(-2);
  const pad = fontSize * 0.5;
  const lineH = fontSize * 1.3;
  const boxH = shown.length * lineH + pad * 1.6;
  const boxW = Math.min(w - pad * 2, Math.max(...shown.map((l) => ctx.measureText(l).width)) + pad * 2);
  const y = h - h * 0.12 - boxH;
  ctx.fillStyle = "rgba(8, 16, 12, 0.72)";
  const r = fontSize * 0.35;
  ctx.beginPath();
  ctx.roundRect((w - boxW) / 2, y, boxW, boxH, r);
  ctx.fill();
  ctx.fillStyle = "#F2F7F1";
  shown.forEach((l, i) => ctx.fillText(l, w / 2, y + pad * 0.8 + lineH * (i + 0.5), w - pad * 2));
}
