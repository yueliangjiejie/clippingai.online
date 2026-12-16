/**
 * Reads the visitor's own file in this browser: duration and frame size from a
 * media element, and — for the speech step — a 16 kHz mono track plus the RMS
 * envelope the voice detector runs on. Nothing here touches the network.
 */

import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from "mediabunny";

export type MediaProbe = {
  duration: number;
  width: number;
  height: number;
};

export type DecodedAudio = {
  pcm: Float32Array;
  duration: number;
};

const TARGET_RATE = 16000;

export function probeMedia(file: File): Promise<MediaProbe> {
  return new Promise<MediaProbe>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement("video");
    let settled = false;
    const done = (value: MediaProbe | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      el.removeAttribute("src");
      if (value) resolve(value);
      else reject(new Error("media_decode_failed"));
    };
    el.preload = "metadata";
    el.muted = true;
    el.playsInline = true;
    el.onloadedmetadata = () => {
      const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      done({ duration, width: el.videoWidth || 0, height: el.videoHeight || 0 });
    };
    el.onerror = () => done(null);
    window.setTimeout(() => done(null), 12000);
    el.src = url;
  });
}

function toMono16k(buffer: AudioBuffer): Float32Array {
  const channels = buffer.numberOfChannels;
  const length = buffer.length;
  const mono = new Float32Array(length);
  for (let c = 0; c < channels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i += 1) mono[i] += data[i] / channels;
  }
  if (Math.abs(buffer.sampleRate - TARGET_RATE) < 1) return mono;
  const ratio = buffer.sampleRate / TARGET_RATE;
  const outLength = Math.max(1, Math.round(length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const at = i * ratio;
    const i0 = Math.floor(at);
    const i1 = Math.min(length - 1, i0 + 1);
    const frac = at - i0;
    out[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
  }
  return out;
}

/** Full-quality decode for the export step: use a standard rate supported by both AAC and Opus. */
export async function decodeAudioBuffer(file: File): Promise<AudioBuffer> {
  const Ctor: typeof AudioContext =
    window.AudioContext ||
    ((window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext as typeof AudioContext);
  const ctx = new Ctor({ sampleRate: 48000 });
  try {
    const bytes = await file.arrayBuffer();
    return await ctx.decodeAudioData(bytes);
  } finally {
    void ctx.close();
  }
}

// Long recordings: stream decoded packets into the source clock. Keep only
// mono speech samples during analysis and only the requested stereo range at export.
async function audioRange(file:File, start:number, end:number, mono:boolean) {
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
  try {
    const track=await input.getPrimaryAudioTrack();
    if (!track || !await track.canDecode()) throw new Error("audio_unavailable");
    const sampleRate=mono ? TARGET_RATE : await track.getSampleRate();
    const channels=mono ? 1 : Math.min(2,await track.getNumberOfChannels());
    const out=new AudioBuffer({length:Math.ceil((end-start)*sampleRate),sampleRate,numberOfChannels:channels});
    let written=0;
    for await (const {buffer,timestamp} of new AudioBufferSink(track).buffers(start,end)) {
      const offset=Math.round((timestamp-start)*sampleRate);
      for (let c=0;c<channels;c++) {
        const samples=mono ? toMono16k(buffer) : buffer.getChannelData(c);
        const from=Math.max(0,-offset), to=Math.min(samples.length,out.length-offset);
        if (to<=from) continue;
        out.getChannelData(c).set(samples.subarray(from,to),offset+from);
        written+=to-from;
      }
    }
    if (!written) throw new Error("audio_unavailable");
    return out;
  } finally { input.dispose(); }
}

export async function clipAudio(file:File,start:number,end:number) {
  if (typeof AudioDecoder!=="undefined") {
    try { return await audioRange(file,start,end,false); }
    catch (err) { if (file.size>128*1024*1024) throw err; }
  }
  const full=await decodeAudioBuffer(file);
  const sampleRate=full.sampleRate;
  const from=Math.floor(start*sampleRate), to=Math.min(full.length,Math.ceil(end*sampleRate));
  if (to<=from) throw new Error("audio_unavailable");
  const out=new AudioBuffer({length:to-from,sampleRate,numberOfChannels:Math.min(2,full.numberOfChannels)});
  for (let c=0;c<out.numberOfChannels;c++) out.getChannelData(c).set(full.getChannelData(c).subarray(from,to));
  return out;
}

export async function decodeAudio(file: File,duration=0): Promise<DecodedAudio> {
  if (duration>180 && typeof AudioDecoder!=="undefined") {
    const buffer=await audioRange(file,0,duration,true);
    return {pcm:buffer.getChannelData(0),duration};
  }
  const Ctor: typeof AudioContext =
    window.AudioContext ||
    ((window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext as typeof AudioContext);
  const ctx = new Ctor();
  try {
    const bytes = await file.arrayBuffer();
    const buffer = await ctx.decodeAudioData(bytes);
    const pcm = toMono16k(buffer);
    return { pcm, duration: buffer.duration || pcm.length / TARGET_RATE };
  } finally {
    void ctx.close();
  }
}

/** One RMS value per `stepMs`, 0–1, for the voice-activity detector. */
export function envelopeOf(pcm: Float32Array, stepMs = 50): number[] {
  const step = Math.max(1, Math.round((TARGET_RATE * stepMs) / 1000));
  const out: number[] = [];
  for (let i = 0; i < pcm.length; i += step) {
    let sum = 0;
    const end = Math.min(pcm.length, i + step);
    for (let j = i; j < end; j += 1) sum += pcm[j] * pcm[j];
    out.push(Math.sqrt(sum / Math.max(1, end - i)));
  }
  return out;
}
