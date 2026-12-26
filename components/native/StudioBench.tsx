"use client";

/**
 * The workbench: one file (or one transcript) in, source or vertical framing.
 *
 * One main path — the visitor gives the material, presses the one primary, and
 * every later step (transcribe → score → reframe → export) fills in below it. Nothing here
 * asks how it runs: the model and the lane are the product's business.
 */

import { frameAt, outputSize, type Frame, type Layout } from "../../lib/framing";
import { followFaces } from "../../lib/face-track";
import { motionClips } from "../../lib/motion-clips";
import { isSpeech } from "../../lib/visual";
import CloudClip from "./CloudClip";
import { ClipPreview, clipRenderer } from "./ClipPreview";
import { ClipProjects } from "./ClipProjects";
import { rankByMeaning } from "../../lib/semantic-rank";
import { captionLooks, type Brand, clipCues, clipSrt } from "../../lib/clip-captions";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  SCORE_KEYS,
  SCORE_LABELS,
  buildCandidates,
  buildCropTrack,
  estimateRunSeconds,
  formatTimecode,
  publishOrder,
  sentencesFromText,
  summariseScores,
  type Candidate,
  type Sentence,
} from "../../lib/clip-core";
import { decodeAudio, clipAudio, envelopeOf, probeMedia } from "../../lib/media-probe";
import {
  ALL_FORMATS,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  canEncodeAudio,
  VideoSampleSink,
} from "mediabunny";
import { transcribeOnDevice } from "../../lib/local-asr";
import { BENCH_COPY as C } from "../../lib/bench-copy";

type Phase = "empty" | "working" | "done" | "error";

/** A file no browser decoder can read still gets a timeline to work on. */
const PLACEHOLDER_SECONDS = 2;

/** Real example input for the transcript-only path (step 2), marked with the
 *  data-shipsite-example control below the primary button. */
const SAMPLE_TRANSCRIPT =
  "In the far north, a lone messenger crosses the frozen ice. Her journey is long, and the storm is closing in behind her. Every step takes her closer to the ruins of an ancient city. What she carries will decide the fate of everyone who remains.";

/** Refresh recovery: a finished run's text work is kept here for this tab only. */
const SESSION_KEY = "clippingai-bench-v1";

const defaultBrand:Brand={look:"Classic",accent:captionLooks.Classic.accent,name:""};

export type KeptSession = {
  layout?:Layout;
  frames?:Frame[];
  brand?:Brand;
  aspect?:number;
  duration?:number;
  rankedFor?:string;
  v: 1;
  size?: number;
  modified?: number;
  batch?: string[];
  fileName: string;
  transcript: string;
  sentences: Sentence[];
  candidates: Candidate[];
  pickedId: string;
  offset: number;
  resolution: string;
};

function loadKeptSession(): KeptSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as KeptSession;
    if (kept.v !== 1 || !Array.isArray(kept.candidates) || kept.candidates.length === 0) return null;
    return kept;
  } catch {
    return null;
  }
}

function fitToMedia(list: Sentence[], totalSeconds: number): Sentence[] {
  const last = list[list.length - 1];
  const end = last ? last.end : 0;
  if (!totalSeconds || !end || end <= totalSeconds) return list;
  const k = totalSeconds / end;
  return list.map((s) => ({ ...s, start: s.start * k, end: s.end * k }));
}

/** One committed paint (two rAFs: the first may land in the same frame as the state set). */
async function yieldFrame(): Promise<void> {
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : null;
    if (raf) raf(() => raf(done));
    else setTimeout(done, 30);
    setTimeout(done, 100);
  });
}

function fileSizeText(bytes: number): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function StudioBench({ strings }: { strings?: unknown }) {
  void strings; // the page hands uiStringsFor(language) down; the bench's own words are keyed in lib/bench-copy

  const fileInput = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const audioSource = useRef<MediaElementAudioSourceNode | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  // The reframe (step 3) input has its own row: what it shows must be the file
  // that row picked, not the step-1 file it inherits by default.
  const [cropPick, setCropPick] = useState("");

  const [transcript, setTranscript] = useState("");
  const [offset, setOffset] = useState(50);
  const [resolution, setResolution] = useState("720p");

  const [phase, setPhase] = useState<Phase>("empty");
  // Steps 2-4 stay out of the first screen until the run has something for
  // them (the empty screen carries only step 1 and the primary button).
  const [showSteps, setShowSteps] = useState(false);
  const [stageText, setStageText] = useState("");
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState("");
  const [asrNote, setAsrNote] = useState(false);

  const [layout, setLayout] = useState<Layout>("original");
  const [frames, setFrames] = useState<Frame[]>([]);
  const [tracking, setTracking] = useState<number | null>(null);
  const [trackingFailed, setTrackingFailed] = useState(false);
  const [aspect, setAspect] = useState(16/9);
  const [duration, setDuration] = useState(0);
  const [placeholder, setPlaceholder] = useState(false);
  const [sentences, setSentences] = useState<Sentence[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [pickedId, setPickedId] = useState<string>("");

  const [mp4Url, setMp4Url] = useState<string | null>(null);
  const [exportedId, setExportedId] = useState<string>("");
  const [mp4Ext, setMp4Ext] = useState("mp4");
  const [batch, setBatch] = useState<string[]>([]);
  const [encoding, setEncoding] = useState(false);
  const [encodePct, setEncodePct] = useState(0);
  const [encodeNote, setEncodeNote] = useState("");

  const [brand,setBrand]=useState<Brand>(defaultBrand);
  const [topic,setTopic]=useState("");
  const [rankedFor,setRankedFor]=useState<string>();
  const [ranking,setRanking]=useState(false);
  const [rankError,setRankError]=useState("");
  const pending=useRef<KeptSession|null>(null);

  function restore(kept:KeptSession) {
    setFileName(kept.fileName);
    setTranscript(kept.transcript);
    setSentences(kept.sentences);
    setCandidates(kept.candidates);
    setPickedId(kept.pickedId);
    setOffset(kept.offset);
    setResolution(kept.resolution);
    setBatch(kept.batch ?? []);
    setBrand(kept.brand ?? defaultBrand);
    setAspect(kept.aspect ?? 16/9);
    setDuration(kept.duration ?? 0);
    setLayout(kept.layout ?? "original");
    setFrames(kept.frames ?? []);
    setTopic(kept.rankedFor ?? "");
    setRankedFor(kept.rankedFor);
    setPhase("done");
  }

  function openProject(kept:KeptSession) {
    pending.current=kept;
    setFile(null);
    if (fileInput.current) fileInput.current.value="";
    setMediaUrl(null);
    setReview("");
    setMp4Url(null);
    setExportedId("");
    setEncodeNote("");
    setRankError("");
    setFind("");
    setReplacement("");
    setTrackingFailed(false);
    restore(kept);
    setNotice(C.sessionRestored);
    try {sessionStorage.setItem(SESSION_KEY,JSON.stringify(kept));} catch { /* reattach from memory */ }
  }

  useEffect(()=>{
    const kept=loadKeptSession();
    if (kept) openProject(kept);
  },[]);

  const draft=useMemo<KeptSession|null>(()=>phase==="done" && file ? {
    v:1,size:file.size,modified:file.lastModified,batch,fileName,transcript,sentences,candidates,pickedId,
    offset,resolution,brand,layout,frames,aspect,duration,rankedFor
  }:null,[phase,file,batch,fileName,transcript,sentences,candidates,pickedId,offset,resolution,brand,layout,frames,aspect,duration,rankedFor]);
  useEffect(()=>{
    if (!draft) return;
    try {sessionStorage.setItem(SESSION_KEY,JSON.stringify(draft));} catch { /* manual save still available */ }
  },[draft]);

  function changeBrand(next:Brand) {
    setBrand(next);
    setExportedId("");
    setMp4Url(null);
  }

  async function rank() {
    setRanking(true);
    setRankError("");
    try {
      const order=await rankByMeaning(candidates,topic.trim());
      setCandidates(current=>order.map(c=>current.find(x=>x.id===c.id) ?? c));
      setRankedFor(topic.trim());
    } catch {
      setRankError("Semantic model unavailable. Your current order is unchanged.");
    } finally {
      setRanking(false);
    }
  }

  const [review,setReview]=useState("");
  const [find,setFind]=useState("");
  const [replacement,setReplacement]=useState("");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    return () => {
      if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    };
  }, [mediaUrl]);

  useEffect(() => {
    return () => {
      if (mp4Url) URL.revokeObjectURL(mp4Url);
    };
  }, [mp4Url]);

  const visibleDuration = duration > 0 ? duration : PLACEHOLDER_SECONDS;
  const track = useMemo(() => buildCropTrack(offset, visibleDuration, aspect), [offset, visibleDuration, aspect]);
  const preview = frameAt(frames,currentTime);
  const preserve = layout==="original" || layout==="fit" || layout==="split" || (layout==="smart" && preview.mode!=="face") || (layout==="speaker" && !preview.speaker && preview.mode!=="face");
  const position = layout==="speaker" ? preview.speaker ?? preview.centerPct : layout==="smart" ? preview.centerPct : track.centerPct;
  const ratio = layout==="original" ? aspect : 9/16;
  const frameStyle = {aspectRatio:String(ratio),width:"min(100%, "+(64*ratio)+"vh)"};
  const frameLabel = layout==="original" ? "Original" : "9:16";
  async function chooseLayout(value: Layout) {
    setLayout(value);
    setMp4Url(null);
    setExportedId("");
    if (!["smart","speaker","split"].includes(value) || !file || frames.length || !candidates.length) return;
    setTracking(0);
    setEncodeNote("");
    setTrackingFailed(false);
    try {
      setFrames(await followFaces(file,candidates,aspect,setTracking,sentences.flatMap(s=>s.words ?? [])));
    } catch (error) {
      console.warn("Face analysis unavailable",error);
      setTrackingFailed(true);
    } finally {
      setTracking(null);
    }
  }
  const picked = useMemo(
    () => candidates.find((c) => c.id === pickedId) ?? candidates[0] ?? null,
    [candidates, pickedId],
  );

  function revise(next:Candidate[], lines=sentences) {
    setMp4Url(null);
    setExportedId("");
    setEncodeNote("");
    setCandidates(next.map(c=>c.visual ? c : {...c,text:clipCues(c,lines).map(q=>q.text).join(" ")}));
    if (lines!==sentences) {
      setSentences(lines);
      setTranscript(lines.map(l=>l.text).join("\n"));
    }
  }

  function trim(clip:Candidate,start:number,end:number) {
    if (start<0 || end>duration || end-start<.5) return;
    const original=clip.original ?? {start:clip.start,end:clip.end};
    revise(candidates.map(c=>c===clip ? {...clip,original,start,end} : c));
  }

  function replaceTerms() {
    if (!find.trim() || !replacement.trim()) return;
    revise(candidates,sentences.map(s=>({...s,text:s.text.split(find.trim()).join(replacement.trim())})));
    setFind("");
    setReplacement("");
  }

  const srtText = useMemo(() => {
    if (phase !== "done") return "";
    if (!picked || picked.visual) return "";
    return clipSrt(picked, sentences);
  }, [phase, picked, sentences]);

  const manifestText = useMemo(() => {
    if (phase !== "done") return "";
    const manifest = {
      tool: "ai-video-clip",
      source: fileName || "transcript-only",
      durationSeconds: Number(visibleDuration.toFixed(2)),
      resolution,
      aspect: frameLabel,
      brand,
      rankedFor,
      dimensions: outputSize(aspect,layout,resolution==="1080p"?1080:720),
      layout,
      crop: layout==="original" || layout==="fit" ? {widthPct:100} : layout!=="manual" ? {keyframes:frames} : {
        centerPct: Math.round(track.centerPct),
        widthPct: Number(track.cropWidthPct.toFixed(2)),
        keyframes: track.keyframes.map((k) => ({
          time: Number(k.time.toFixed(2)),
          centerPct: Math.round(k.centerPct),
        })),
      },
      order: candidates.map((c, i) => ({
        order: i + 1,
        pairFocus:c.pairFocus,
        start: Number(c.start.toFixed(2)),
        end: Number(c.end.toFixed(2)),
        timecode: `${formatTimecode(c.start)}–${formatTimecode(c.end)}`,
        ...(c.visual ? {visual:c.visual} : {scores:c.scores,total:c.total}),
        reason: c.reason,
        caution: c.caution,
        text: c.text,
      })),
      picked: picked ? picked.id : null,
      wordTimestamps: sentences.reduce((n,s)=>n+(s.words?.length===s.text.trim().split(/\s+/).length ? s.words.length : 0),0),
      transcript: transcript || null,
    };
    return JSON.stringify(manifest, null, 2);
  }, [phase, fileName, visibleDuration, resolution, track, candidates, picked, transcript, aspect, frameLabel, frames, layout, brand, rankedFor]);

  const srtUrl = useBlobUrl(srtText, "application/x-subrip");
  const jsonUrl = useBlobUrl(manifestText, "application/json");

  function pickFile(next: File | null, from: "media" | "crop" = "media") {
    if (!next || ranking || phase === "working" || encoding || tracking!==null) return;
    const expected=pending.current;
    if (expected && (expected.fileName!==next.name || expected.size!==next.size || expected.modified!==next.lastModified)
      && !confirm("This file does not match "+expected.fileName+". Start a new edit instead?")) {
      if (fileInput.current) fileInput.current.value="";
      return;
    }
    setReview("");
    setFrames([]);
    setLayout("original");
    setTrackingFailed(false);
    setCropPick(from === "crop" ? next.name : "");
    setFind("");
    setReplacement("");
    setFile(next);
    setFileName(next.name);
    setFileSize(next.size);
    setMediaUrl(URL.createObjectURL(next));
    setDuration(0);
    setBatch([]);
    setExportedId("");
    setMp4Url(null);
    setEncodeNote("");
    const kept = pending.current ?? loadKeptSession();
    pending.current=null;
    setRankError("");
    if (kept && kept.fileName===next.name && kept.size===next.size && kept.modified===next.lastModified) {
      restore(kept);
      setNotice("");
      return;
    }
    setBrand(defaultBrand);
    setRankedFor(undefined);
    setTopic("");
    setTranscript("");
    setPlaceholder(false);
    setSentences([]);
    setCandidates([]);
    setPickedId("");
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // storage closed — nothing to clear
    }
    setPhase("empty");
    setNotice("");
    setProgress(0);
    setStageText("");
    setCurrentTime(0);
  }

  async function run(useMotion = false) {
    if (ranking || encoding || tracking!==null) return;
    setReview("");
    setFrames([]);
    setLayout("original");
    setTrackingFailed(false);
    const given = useMotion && file ? "" : transcript.trim();
    if (!file && !given) {
      setPhase("error");
      setNotice(C.errNoInput);
      fileInput.current?.focus();
      return;
    }

    setRankedFor(undefined);
    setRankError("");
    setPhase("working");
    videoRef.current?.pause();
    setNotice("");
    setAsrNote(false);
    setEncodeNote("");
    setMp4Url(null);
    setExportedId("");
    setProgress(0.02);
    setStageText(C.workingProbe);
    // Text-only runs finish synchronously; without this frame React 18
    // batches working and done into one render, so data-state never shows
    // working and the measurement kit misses task_start and task_complete.
    await yieldFrame();

    try {
      let seconds = duration;
      let hasVideo = !!videoRef.current?.videoWidth;
      let usedPlaceholder = false;
      let body = given;
      let pcm: Float32Array | undefined;
      let spokenFromAsr: Sentence[] | null = null;


      if (file) {
        if (!seconds) {
          let info: Awaited<ReturnType<typeof probeMedia>> | null = null;
          try {
            info = await probeMedia(file);
            hasVideo = !!info.width;
            if (info.height) setAspect(info.width / info.height);
          } catch {
            info = null;
          }
          seconds = Number(info?.duration) || 0;
        }
        if (!seconds || !Number.isFinite(seconds) || seconds <= 0) {
          seconds = PLACEHOLDER_SECONDS;
          usedPlaceholder = true;
        } else if (seconds > 0) {
          setStageText(C.workingDecode);
          setProgress(0.1);
        }
        setDuration(seconds);
        setPlaceholder(usedPlaceholder);
      }

      if (!body && file && !usedPlaceholder) {
        setStageText(C.workingModel);
        setProgress(0.16);
        try {
          const decoded = await decodeAudio(file,seconds);
          pcm = decoded.pcm;
          // A silent file has no speech to find: skip the model so it cannot
          // hallucinate a segment out of silence (the output then reads the
          // no-speech note instead of one invented sentence). A plain peak
          // check is not enough — a clip with only a low noise floor passes
          // it, the model still runs and invents one sentence. Gate on the
          // RMS envelope instead: only run ASR when a real share of the clip
          // carries speech-level energy.
          const env = envelopeOf(decoded.pcm, 50);
          // Absolute floor as well: a track that decodes but carries only
          // silence (or a hum far below speech level) must never reach the
          // model, which answers silence with one hallucinated sentence.
          let peak = 0;
          for (let i = 0; i < decoded.pcm.length; i += 1) {
            const a = Math.abs(decoded.pcm[i]);
            if (a > peak) peak = a;
          }
          const speechWindows = env.filter((rms) => rms > 0.02).length;
          const audible = peak >= 0.05;
          // A continuous speaker can keep the median high. Compare loud
          // windows with the quieter decile to still reject steady tones.
          const sorted = [...env].sort((a, b) => a - b);
          const quiet = sorted[Math.floor(sorted.length * 0.1)] || 0;
          const loud = sorted[Math.floor(sorted.length * 0.9)] || 0;
          const varied = loud >= 3 * quiet && loud > 0.02;
          if (!useMotion && audible && env.length >= 4 && varied && speechWindows / env.length >= 0.04) {
            const heard = await transcribeOnDevice(decoded.pcm, 16000, (stage, ratio) => {
              const p = Math.max(0, Math.min(1, Number(ratio) || 0));
              setProgress(0.16 + p * 0.58);
              setStageText(stage==="transcribing" ? "Transcribing on device · "+Math.round((p-.25)/.72*100)+"%" : C.workingModel);
            });
            const segments = heard.segments.map(s=>({...s,text:s.text
              .replace(/^(?:>>|[-–])\s*/,"").replace(/\bOpen AI\b/g,"OpenAI").trim()}))
              .filter(s => isSpeech(s.text));
            body = segments.map((s) => s.text.trim()).join("\n").trim();
            if (segments.length) {
              spokenFromAsr = segments.map((s, i: number) => ({
                words:s.words,
                id: `asr-${i}`,
                start: Math.max(0, s.start),
                end: Math.min(seconds,Math.max(s.start + 0.02, s.end)),
                text: s.text.trim(),
              }));
            }
          }
        } catch {
          // On-device ASR failed to run (model not loaded, unsupported browser):
          // fall through and keep the pipeline alive — warn in the output and let
          // the visitor paste their transcript into step 2.
          setAsrNote(!useMotion);
        }
        setTranscript(body);
      }

      setStageText(C.workingScore);
      setProgress(0.8);
      const lines = body.split("\n");
      const corrected = lines.length===sentences.length && sentences.every(s=>s.id.startsWith("asr-"))
        ? sentences.map((s,i)=>({...s,text:lines[i].trim()})).filter(s=>s.text) : null;
      const spoken = body
        ? spokenFromAsr ?? corrected ?? fitToMedia(sentencesFromText(body, 0), seconds || 0)
        : [];
      let ranked = spoken.length ? publishOrder(buildCandidates(spoken)) : [];
      if (!ranked.length && file && !usedPlaceholder && hasVideo) {
        setStageText("Finding motion and music beats…");
        ranked = await motionClips(file, seconds, pcm, p => setProgress(0.8+p*0.14));
      }
      setSentences(spoken);
      setBatch([]);
      setCandidates(ranked);
      setPickedId(ranked[0] ? ranked[0].id : "");

      setStageText(C.workingExport);
      setProgress(0.94);

      setProgress(1);
      setStageText("");
      setPhase("done");
    } catch {
      setPhase("error");
      setNotice(file ? "Unable to analyse this file. Try a playable H.264 MP4 or paste a transcript." : C.errTranscribe);
    }
  }

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      const attempt = v.play();
      if (attempt && typeof attempt.catch === "function") attempt.catch(() => setPlaying(false));
    } else {
      v.pause();
    }
  }

  function seekTo(seconds: number) {
    const v = videoRef.current;
    setCurrentTime(seconds);
    if (v && Number.isFinite(seconds)) v.currentTime = seconds;
  }

  function seekVideo(v: HTMLVideoElement, seconds: number) {
    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      v.addEventListener("seeked", done, { once: true });
      window.setTimeout(done, 700);
      try {
        v.currentTime = seconds;
      } catch {
        done();
      }
    });
  }

  /**
   * Real export: decodes the visitor's frames off the media and encodes them
   * with WebCodecs into a genuine MP4 (mediabunny muxes). Offline, not
   * realtime — the button resolves once the blob exists and downloads it.
   */
  async function exportMp4(clip?: Candidate, bundle = false) {
    const v = videoRef.current;
    const target = clip ?? picked ?? candidates[0];
    if (target && target.id !== picked?.id) setPickedId(target.id);
    // Nothing is "selected for export" until its file exists: clear the picked
    // clip while encoding and only set it again once the MP4 blob is written.
    setExportedId("");
    if (!v || !target || encoding || tracking!==null || !file) {
      setEncodeNote(!file ? C.needVideo : "No clip selected. Run the analysis first.");
      return;
    }
    if (typeof VideoEncoder === "undefined") {
      setEncodeNote(C.noCodec);
      return;
    }
    const [width,height] = outputSize(v.videoWidth && v.videoHeight ? v.videoWidth/v.videoHeight : aspect,
      layout,resolution==="1080p" ? 1080 : 720);

    setReview("");
    setEncoding(true);
    setEncodePct(0);
    setEncodeNote("");
    setMp4Url(null);
    setExportedId("");

    try {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no2d");

      const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
      const videoSource = new CanvasSource(canvas, {
        codec: "avc",
        bitrate: resolution === "1080p" ? 6_000_000 : 3_000_000,
      });
      // Preserve source timestamps, including 24 fps and variable-rate footage.
      output.addVideoTrack(videoSource);

      // Never silently publish a mute clip when the browser rejects audio.
      let clipLength = target.end-target.start;
      let audioSource: AudioBufferSource | undefined;
      let audioCut: AudioBuffer | undefined;
      if (!target.visual?.silent) {
        audioCut=await clipAudio(file,target.start,target.end);
        const sr=audioCut.sampleRate, ch=audioCut.numberOfChannels;
        for (let c=0;c<ch;c++) {
          if (target.visual) {
            // Taper a cut through music without moving its beat.
            const samples = audioCut.getChannelData(c);
            const ramp = Math.min(Math.floor(samples.length/2), Math.round(sr * 0.04));
            for (let i=0; i<ramp; i++) {
              samples[i] *= Math.min(1, i*5/ramp);
              samples[samples.length-1-i] *= i/ramp;
            }
          }
        }
        const options = {sampleRate: sr, numberOfChannels: ch, bitrate: 128000};
        const codec = await canEncodeAudio("aac", options) ? "aac"
          : await canEncodeAudio("opus", options) ? "opus" : null;
        if (!codec) throw new Error("audio_unavailable");
        audioSource = new AudioBufferSource({codec, bitrate: options.bitrate});
        output.addAudioTrack(audioSource);
        clipLength = audioCut.duration;
      }

      // Metadata tags must be set before the output starts (mediabunny refuses
      // them once it has begun writing samples).
      output.setMetadataTags({ comment: "AI-generated" });
      await output.start();

      const fps = 24;
      const {drawFrame,drawOverlay}=clipRenderer(ctx,target,sentences,layout,frames,track.centerPct,brand);
      const frameCount = Math.max(1, Math.round(clipLength * fps));
      v.pause();
      const maxT = Math.max(0, (v.duration || 0) - 0.05);

      // Fast path: decode the visitor's file directly with WebCodecs
      // (mediabunny's sink) instead of seeking the <video> element once per
      // frame — same real frames, far less wall time.
      let decoded = false;
      let writtenFrames = 0;
      const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      try {
        const vTrack = await input.getPrimaryVideoTrack();
        if (!vTrack || !(await vTrack.canDecode())) throw new Error("no-decodable-track");
        const sink = new VideoSampleSink(vTrack);
        const endAt = Math.min(target.end, maxT + 0.05, target.start + clipLength);
        let n = 0;
        for await (const sample of sink.samples(Math.max(0, target.start), endAt)) {
          const t = Math.max(0, sample.timestamp - target.start);
          drawFrame(sample.displayWidth,sample.displayHeight,t,
            (x,y,w,h,dy,dh)=>sample.draw(ctx,x,y,w,h,0,dy,width,dh));
          drawOverlay(t);
          const end = Math.min(clipLength, sample.timestamp + (sample.duration || 1 / fps) - target.start);
          if (end > t) await videoSource.add(t, end - t);
          writtenFrames++;
          sample.close();
          n++;
          setEncodePct(Math.min(0.99, n / frameCount));
        }
        if (n === 0) throw new Error("no-frames");
        decoded = true;
      } catch (e) {
        if (writtenFrames) throw e;
        console.warn("direct-decode-failed, falling back to seek loop", e);
        decoded = false;
      } finally {
        input.dispose();
      }

      // Fallback: pipeline seeks through the <video> element, one frame at a
      // time (while frame i is being encoded, frame i+1 is already seeking).
      if (!decoded) {
      let pending: Promise<void> | null = seekVideo(v, Math.min(target.start, maxT));
      for (let i = 0; i < frameCount; i++) {
        await pending;
        pending =
          i + 1 < frameCount
            ? seekVideo(v, Math.min(target.start + (i + 1) / fps, maxT))
            : null;
        drawFrame(v.videoWidth,v.videoHeight,i/fps,
          (x,y,w,h,dy,dh)=>ctx.drawImage(v,x,y,w,h,0,dy,width,dh));
        drawOverlay(i / fps);
        await videoSource.add(i / fps, 1 / fps);
        setEncodePct((i + 1) / frameCount);
      }
      if (pending) await pending;
      }

      if (audioSource && audioCut) await audioSource.add(audioCut);
      await output.finalize();
      const bytes = (output.target as BufferTarget).buffer;
      if (!bytes || !bytes.byteLength) throw new Error("empty_mp4");

      if (bundle) return new Uint8Array(bytes);
      const blob = new Blob([bytes], { type: "video/mp4" });
      const url = URL.createObjectURL(blob);
      setMp4Ext("mp4");
      setMp4Url(url);
      setExportedId(target.id);
      setEncodePct(1);
      // Hand the file over immediately: pressing the button produces a download.
      const a = document.createElement("a");
      a.href = url;
      a.download = "clip-01.mp4";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      console.error("export-failed", err);
      setEncodeNote(err instanceof Error && err.message === "audio_unavailable"
        ? "Audio could not be decoded or encoded. Check the audio track or try another browser."
        : C.exportFailed);
    } finally {
      if (!bundle) setEncoding(false);
    }
  }

  // Preserve completed renders in this tab when a later item fails.
  const partial=useRef(new Map<string,Uint8Array>());
  useEffect(()=>{ partial.current.clear(); },[file,brand,layout,offset,frames,resolution,candidates,sentences]);

  async function exportSelection() {
    if (!file || encoding || !batch.length) return;
    setEncoding(true);
    try {
      const { zipSync, strToU8 } = await import("fflate");
      const files: Record<string, Uint8Array> = {};
      let index = 0;
      for (const clip of candidates.filter(c => batch.includes(c.id))) {
        const bytes = partial.current.get(clip.id) ?? await exportMp4(clip, true);
        if (!bytes) {
          setEncodeNote(note=>note+" "+partial.current.size+" rendered. Retry the selection to resume, or uncheck the failed clip.");
          return;
        }
        partial.current.set(clip.id,bytes);
        const name = "clip-" + String(++index).padStart(2, "0");
        files[name + ".mp4"] = bytes;
        if (!clip.visual) files[name + ".srt"] = strToU8(clipSrt(clip, sentences));
      }
      if (!index) return;
      const zip = new Uint8Array(zipSync(files, { level: 0 }));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
      partial.current.clear();
      a.download = "clippingai.zip";
      a.dataset.shipsiteExport = "zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch {
      setEncodeNote(C.exportFailed);
    } finally {
      setEncoding(false);
    }
  }

  const specState = phase === "done" ? "result" : phase === "working" ? "working" : phase === "error" ? (notice === C.errNoInput ? "validation_error" : "error") : "idle";
  const notReady = !file && !transcript.trim();
  const primaryLabel = notReady
    ? C.primaryNotReady
    : phase === "done"
      ? C.primaryRerun
      : file
        ? C.primaryFromFile
        : C.primaryFromText;

  const totalSeconds = picked ? picked.end - picked.start : visibleDuration;

  return (
    <div className="tool-card" data-tool="ai-video-clip" data-state={phase}>
      <div className="tool-head">
        <p className="tool-title">{C.toolTitle}</p>
        <p className="tool-sub">{C.toolSub}</p>
      </div>

      <div className="tool-body">
        <div className="tool-flow">
          <ClipProjects draft={draft} open={openProject} busy={encoding || ranking || tracking!==null || phase==="working"}/>

          <div className="spec-holder" data-tool="transcribe-file" data-capability="transcribe-file" data-operation="tool-spec" data-state={specState}>
          <div className="step-block" data-tool-step="media">
            <div className="step-head">
              <span className="step-num">1</span>
              <span className="step-name">{C.step1}</span>
            </div>
            <div
              className={dragOver ? "drop is-over" : "drop"}
              data-state={file ? "ready" : "empty"}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const dropped = e.dataTransfer.files && e.dataTransfer.files[0];
                if (dropped) pickFile(dropped);
              }}
            >
              <svg className="drop-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path
                  d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <div className="drop-text">
                <p className="drop-title">{C.dropTitle}</p>
                <p className="drop-hint">{C.dropHint}</p>
                {file ? (
                  <p className="drop-file">
                    {C.filePicked}: {fileName} · {fileSizeText(fileSize)}
                  </p>
                ) : null}
              </div>
              <label className="drop-btn" htmlFor="bench-media">
                {C.chooseFile}
              </label>
              <input
                id="bench-media"
                ref={fileInput}
                className="drop-cover"
                type="file"
                accept="video/*,audio/*"
                data-tool-input="media"
                onChange={(e) => {
                  const next = e.target.files && e.target.files[0];
                  if (next) pickFile(next);
                }}
              />
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            data-tool-primary
            data-jtbd-action="start"
            data-state={phase === "working" ? "working" : notReady ? "not-ready" : "ready"}
            onClick={() => {
              if (phase === "working" || encoding) return;
              void run();
            }}
          >
            {phase === "working" ? stageText || C.workingProbe : primaryLabel}
          </button>

          {file?.type.startsWith("video/") && (
            <button type="button" className="btn btn-secondary" disabled={phase==="working" || encoding}
              onClick={() => {void run(true);}}>
              Find motion highlights &amp; sync to music
            </button>
          )}
          <CloudClip file={file} duration={duration} />
          {phase === "empty" && !showSteps ? (
            <div className="bench-example">
              <button
                type="button"
                className="btn-quiet"
                data-shipsite-example
                onClick={() => {
                  setTranscript(SAMPLE_TRANSCRIPT);
                  setShowSteps(true);
                }}
              >
                {C.exampleBtn}
              </button>
              <button
                type="button"
                className="btn-paste"
                onClick={() => setShowSteps(true)}
              >
                {C.pasteToggle}
              </button>
              <span className="bench-example-credit" data-shipsite-example-credit>
                {C.exampleCredit}
              </span>
            </div>
          ) : null}

          {phase === "working" ? (
            <div className="progress">
              <p className="progress-label">
                {stageText} · {Math.round(progress * 100)}%
              </p>
              <div
                className="progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
                aria-label={stageText}
              >
                <span className="progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <p className="field-hint">{C.workingHint}</p>
            </div>
          ) : null}

          {phase === "error" && notice ? (
            <p className="notice" data-state="error" data-tone="error" role="alert">
              {notice}
            </p>
          ) : null}

          {phase === "done" ? (
            <div className="spec-out" data-tool-output data-state="done">
              <div className="out-block" data-capability="transcribe-file" data-state="done">
                <div className="out-head">
                  <h3 className="out-title">{C.outMedia}</h3>
                </div>
                <p className="file-meta" data-jtbd-output="media">
                  {C.outDuration} {formatTimecode(visibleDuration)} · {C.outEstimate(estimateRunSeconds(visibleDuration))}
                  {sentences.length ? ` · ${C.outSentences(sentences.length)}` : ""}
                </p>
                {placeholder ? <p className="notice" data-tone="warn">{C.unreadable}</p> : null}
                {picked?.visual ? <p className="field-hint">
                  {asrNote && !picked.visual.silent ? "Speech recognition unavailable. " : ""}
                  Motion analysis · {picked.visual.silent ? "Silent video" : "Original soundtrack"} · No captions
                </p> : !sentences.length ? <p className="notice" data-tone="warn">{asrNote ? "Speech recognition could not run. Retry or paste a transcript below." : C.noSpeech}</p> : null}
                {sentences.length ? <p className="field-hint">{C.estimateNote} {sentences.every(s=>s.words?.length===s.text.trim().split(/\s+/).length) ? "Word timing from speech recognition." : "Lines without word timestamps use estimated timing."}</p> : null}
              </div>
            </div>
          ) : null}
          </div>

          {showSteps || phase !== "empty" ? (
          <>
          <div className="spec-holder" data-tool="score-highlights" data-capability="score-highlights" data-operation="tool-spec" data-state={specState}>
          <div className="step-block" data-tool-step="transcript">
            <div className="step-head">
              <span className="step-num">2</span>
              <span className="step-name">{picked?.visual ? "Review motion highlights" : C.step2}</span>
            </div>
            {picked?.visual && phase==="done" ? (
              <p className="field-hint">Ranked by movement and image detail. {picked.visual.bpm
                ? "The framing changes every four beats. The soundtrack stays continuous."
                : "Cuts follow movement only."}</p>
            ) : <div className="field">
              <label htmlFor="bench-transcript">{C.transcriptLabel}</label>
              <textarea
                id="bench-transcript"
                className="textarea"
                rows={4}
                data-tool-input="transcript"
                value={transcript}
                placeholder={C.transcriptPlaceholder}
                disabled={encoding || tracking!==null || phase==="working"}
                onChange={(e) => setTranscript(e.target.value)}
              />
              <p className="field-hint" data-transcript-hint>
                {cropPick ? C.transcriptHintReframe : C.transcriptHint}
              </p>
              <button
                type="button"
                className="btn-secondary step-run"
                data-tool-primary
                data-jtbd-action="start"
                data-state={phase === "working" ? "working" : "ready"}
                disabled={phase === "working"}
                onClick={() => void run()}
              >
                {C.scoreRun}
              </button>
            </div>}
          </div>
          {phase === "error" && notice ? (
            <p className="notice" data-state="error" data-tone="error" role="alert">
              {notice}
            </p>
          ) : null}
          {phase === "done" && candidates.length ? (
            <div className="spec-out" data-tool-output data-state="done">
              <div className="out-block" data-capability="score-highlights" data-state="done">
                <div className="out-head">
                  <h3 className="out-title">
                    {picked?.visual ? "Visual highlights" : C.scoreTotal + " " + candidates[0].total}
                  </h3>
                </div>
                {!picked?.visual && <h4 className="out-sub">{C.orderLabel}</h4>}
                {file && <div className="field">
                  <label htmlFor="bench-layout">Output framing</label>
                  <select className="select" id="bench-layout" value={layout} disabled={encoding || tracking!==null}
                    onChange={e=>void chooseLayout(e.target.value as Layout)}>
                    <option value="original">Original · keep full frame</option>
                    <option value="smart">9:16 · follow faces and fit groups</option>
                    <option value="fit">9:16 · keep slides and full frame</option>
                    <option value="split">9:16 · stack two faces</option>
                    <option value="speaker">9:16 · follow speaker (beta)</option>
                    <option value="manual">9:16 · fixed crop</option>
                  </select>
                  <p role="status" className="field-hint" data-framing={tracking!==null ? "loading" : layout}>
                    {tracking!==null ? "Tracking faces on this device… "+Math.round(tracking*100)+"%" :
                      layout==="original" ? "Landscape stays landscape. The original aspect ratio is preserved." :
                      layout==="fit" ? "Keep every edge of a slide or screen recording visible." :
                      trackingFailed ? "Face tracking unavailable. The full frame will be kept." :
                      layout==="split" ? "Check Preview & trim for the stacked view. Uncertain shots stay wide." :
                      layout==="speaker" ? (frames.some(f=>f.speaker!==undefined)
                        ? "Speech timing and lip motion suggest a speaker. Check two-person shots in Preview & trim."
                        : "No clear speaker in pairs. Auto keeps both visible. Choose a side in Preview & trim.") :
                      layout==="manual" ? "Adjust the position in step 3." :
                      "Single faces are followed. Group shots and uncertain frames stay wide with a blurred background."}
                  </p>
                </div>}
                {file && !picked?.visual && <div className="clip-controls">
                  <input value={find} placeholder="Find a name" aria-label="Find term" onChange={e=>setFind(e.target.value)}/>
                  <input value={replacement} placeholder="Replace with" aria-label="Replacement" onChange={e=>setReplacement(e.target.value)}/>
                  <button type="button" className="btn btn-secondary" disabled={encoding || !find.trim() || !replacement.trim() || !sentences.some(s=>s.text.includes(find.trim()))}
                    onClick={replaceTerms}>Replace all</button>
                </div>}
                {file && <div className="step-block">
                  <strong>Brand & captions</strong>
                  <div className="clip-controls">
                    {Object.entries(captionLooks).map(([look,style])=><button key={look} type="button" disabled={encoding}
                      aria-pressed={brand.look===look} className={brand.look===look?"btn btn-primary":"btn btn-secondary"}
                      onClick={()=>changeBrand({...brand,look:look as Brand["look"],accent:style.accent})}>{look}</button>)}
                    <label>Accent <input type="color" value={brand.accent} disabled={encoding} onChange={e=>changeBrand({...brand,accent:e.target.value})}/></label>
                    <input aria-label="Brand text" maxLength={32} placeholder="Brand text (optional)" value={brand.name} disabled={encoding} onChange={e=>changeBrand({...brand,name:e.target.value})}/>
                  </div>
                  <p className="field-hint">Check Preview &amp; trim. This style applies to every MP4. SRT files stay plain.</p>
                </div>}
                {!picked?.visual && candidates.length>1 && <div className="step-block">
                  <strong>Find clips by meaning · English</strong>
                  <div className="clip-controls">
                    <input aria-label="Topic" placeholder="Optional topic or question" maxLength={160} disabled={ranking} value={topic} onChange={e=>setTopic(e.target.value)}/>
                    <button className="btn btn-secondary" disabled={encoding||ranking} onClick={rank}>{ranking?"Ranking…":"Rank by meaning"}</button>
                    {rankedFor!==undefined && <button className="btn btn-secondary" disabled={encoding||ranking} onClick={()=>{setCandidates(publishOrder(candidates));setRankedFor(undefined);setRankError("");}}>Restore score order</button>}
                  </div>
                  <p role="status" className="field-hint">{rankError || (rankedFor===undefined ? "Downloads MiniLM once. Compares clips on this device. Leave blank for common themes." :
                    "Sorted by meaning and variety · "+(rankedFor || "common themes")+". Original scores shown.")}</p>
                </div>}
                <ol className="clip-list">
                  {candidates.map((clip, index) => (
                    <li
                      key={clip.id}
                      className={clip.id === picked?.id ? "clip is-picked" : "clip"}
                      data-jtbd-output={`clip-${String(index + 1).padStart(2, "0")}`}
                      data-state={clip.id === picked?.id ? "picked" : "idle"}
                    >
                      <div className="clip-head">
                        <span className="clip-tc">
                          {formatTimecode(clip.start)}–{formatTimecode(clip.end)}
                        </span>
                        {!clip.visual && <span className="clip-total">
                          {C.scoreTotal} {clip.total}
                        </span>}
                      </div>
                      <p className="clip-text">{clip.text}</p>
                      {file && mediaUrl && <button type="button" className="btn btn-secondary" disabled={encoding || tracking!==null}
                        aria-expanded={review===clip.id} onClick={()=>{
                          videoRef.current?.pause();
                          setPickedId(clip.id);
                          setReview(review===clip.id ? "" : clip.id);
                        }}>{review===clip.id ? "Close preview" : "Preview & trim"}</button>}
                      {review===clip.id && mediaUrl && <div className="clip-editor">
                        {layout==="speaker" && frames.some(f=>f.pair && f.time>=clip.start && f.time<clip.end) &&
                          <label className="field-hint">Two-person shots in this clip
                            <select className="select" aria-label="Two-person focus" disabled={encoding} value={clip.pairFocus ?? ""}
                              onChange={e=>revise(candidates.map(c=>c.id===clip.id?{...c,pairFocus:(e.target.value||undefined) as Candidate["pairFocus"]}:c))}>
                              <option value="">Auto · speech &amp; lip motion</option>
                              <option value="wide">Keep both visible</option>
                              <option value="left">Follow left person</option>
                              <option value="right">Follow right person</option>
                            </select>
                          </label>}
                        <ClipPreview brand={brand} clip={clip} url={mediaUrl} lines={sentences} layout={layout} frames={frames} center={track.centerPct} aspect={aspect} />
                        <div className="clip-controls">
                          {(["start","end"] as const).map(edge=><div key={edge}>
                            <strong>{edge==="start" ? "Start" : "End"} · {clip[edge].toFixed(2)}s</strong>
                            <div>{[-.5,.5].map(delta=>{
                              const start=edge==="start" ? Math.max(0,clip.start+delta) : clip.start;
                              const end=edge==="end" ? Math.min(duration,clip.end+delta) : clip.end;
                              return <button type="button" className="btn btn-secondary" key={delta}
                                aria-label={edge+(delta<0?" earlier":" later")} disabled={end-start<.5 || (start===clip.start && end===clip.end)}
                                onClick={()=>trim(clip,start,end)}>{delta<0?"−0.5":"+0.5"}</button>;
                            })}</div>
                          </div>)}
                          <button className="btn btn-secondary" type="button" disabled={!clip.original}
                            onClick={()=>clip.original && trim(clip,clip.original.start,clip.original.end)}>Reset trim</button>
                        </div>
                        {!clip.visual && sentences.filter(l=>l.end>clip.start && l.start<clip.end).map(l=>
                          <label key={l.id}>{formatTimecode(l.start)}
                            <textarea rows={2} value={l.text} onChange={e=>revise(candidates,sentences.map(s=>
                              s===l ? {...s,text:e.target.value.replace(/\n/g," ")} : s))}/>
                          </label>)}
                      </div>}
                      {file && <label className="field-hint">
                        <input type="checkbox" checked={batch.includes(clip.id)} disabled={encoding}
                          onChange={() => setBatch(ids => ids.includes(clip.id)
                            ? ids.filter(id => id !== clip.id) : [...ids, clip.id])} /> Include in ZIP
                      </label>}
                      {!clip.visual && <ul className="scores">
                        {SCORE_KEYS.map((key) => (
                          <li key={key} className="score">
                            <span className="score-key">{SCORE_LABELS[key]}</span>
                            <span className="score-val">{clip.scores[key]}</span>
                            <span className="score-bar" aria-hidden="true">
                              <span style={{ width: `${clip.scores[key]}%` }} />
                            </span>
                          </li>
                        ))}
                      </ul>}
                      <p className="clip-text">
                        {!clip.visual && C.scoreReason + ": "}{clip.reason}
                        {clip.caution ? ` · ${C.caution}: ${clip.caution}` : ""}
                      </p>
                      {!clip.visual && <p className="field-hint">{summariseScores(clip.scores)}</p>}
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={!file || encoding || tracking!==null}
                        onClick={() => {
                          if (!file) {
                            // No media file: no export can be produced, so the
                            // button must not flip to a "picked/exported" state.
                            setEncodeNote(C.needVideo);
                            return;
                          }
                          setPickedId(clip.id);
                          void exportMp4(clip);
                        }}
                      >
                        {clip.id === exportedId && mp4Url ? C.picked : C.pick}
                      </button>
                      {!file ? <p className="field-hint">{C.needVideo}</p> : null}
                    </li>
                  ))}
                </ol>
                {file && <button type="button" className="btn btn-secondary" disabled={!batch.length || encoding || tracking!==null}
                  onClick={() => void exportSelection()}>Download selected MP4{picked?.visual ? "" : " + SRT"} ({batch.length})</button>}
              </div>
            </div>
          ) : null}
          </div>

          <div className="spec-holder" data-tool="crop-portrait" data-capability="crop-portrait" data-operation="tool-spec" data-state={specState}>
          <div className="step-block" data-tool-step="frame">
            <div className="step-head">
              <span className="step-num">3</span>
              <span className="step-name">{C.step3}</span>
            </div>
            <div className="field">
              <label htmlFor="bench-crop-media">{C.cropMediaLabel}</label>
              {/* The native file input keeps its browser-language button and
                  "no file chosen" text, so it is covered here the way step 1's
                  drop zone is: an English label over a transparent input. */}
              <div className="input-pick">
                <label className="drop-btn" htmlFor="bench-crop-media">
                  {C.chooseFile}
                </label>
                <p className="input-pick-text">
                  {cropPick
                    ? `${C.filePicked}: ${cropPick}`
                    : file && fileName
                      ? `${C.cropSourceInherit}: ${fileName}`
                      : C.noFileChosen}
                </p>
                <input
                  id="bench-crop-media"
                  className="input-cover"
                  type="file"
                  accept="video/*"
                  data-tool-input="media"
                  onChange={(e) => {
                    const next = e.target.files && e.target.files[0];
                    if (next) pickFile(next, "crop");
                  }}
                />
              </div>
              <p className="field-hint">{C.cropMediaHint}</p>
            </div>
            {layout==="manual" && <div className="field">
              <label htmlFor="bench-offset">{C.offsetLabel}</label>
              <input
                id="bench-offset"
                className="scrub"
                type="range"
                min={28}
                max={72}
                step={1}
                value={offset}
                data-tool-input="offset"
                disabled={encoding}
                onChange={(e) => {setOffset(Number(e.target.value)); setMp4Url(null);}}
              />
              <p className="field-hint">
                <output htmlFor="bench-offset">
                  {C.offsetLabel} {Math.round(offset)}% · 9:16
                </output>
              </p>
            </div>}
            <button
              type="button"
              className="btn btn-secondary step-run"
              data-tool-primary
              data-jtbd-action="start"
              data-state={phase === "working" ? "working" : "ready"}
              disabled={phase==="working" || encoding || tracking!==null}
              onClick={() => picked && file ? seekTo(picked.start) : void run()}
            >
              {C.cropRun}
            </button>
          </div>
          {phase === "error" && notice ? (
            <p className="notice" data-state="error" data-tone="error" role="alert">
              {notice}
            </p>
          ) : null}
          {phase === "done" ? (
            <div className="spec-out" data-tool-output data-state="done">
              <div className="out-block" data-capability="crop-portrait" data-state="done">
                <div className="out-head">
                  <h3 className="out-title">{C.cropTitle}</h3>
                </div>
                <p className="file-meta" data-jtbd-output="crop-track">
                  {layout==="original" ? "Full source frame" : layout==="manual" ?
                    "Fixed center "+track.centerPct+"%" :
                    frames.filter(f=>f.mode==="face").length+" face samples · "+
                    frames.filter(f=>f.mode==="group").length+" group samples · other frames kept whole"}
                </p>
              </div>
            </div>
          ) : null}
          </div>

          <div className="spec-holder" data-tool="export-clips" data-capability="export-clips" data-operation="tool-spec" data-state={specState}>
          <div className="export-row">
            <div className="field">
              <label htmlFor="bench-resolution">{C.resolutionLabel}</label>
              <select
                id="bench-resolution"
                className="select"
                data-tool-input="resolution"
                value={resolution}
                disabled={encoding}
                onChange={(e) => {setMp4Url(null); setResolution(e.target.value);}}
              >
                <option value="720p">{C.res720}</option>
                <option value="1080p">{C.res1080}</option>
              </select>
              {resolution==="1080p" && <p className="field-hint">Lower-resolution footage is scaled to fit. Exporting at 1080p cannot restore missing detail.</p>}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              data-primary
              data-tool-primary
              data-jtbd-action="start"
              data-state={phase === "working" ? "working" : notReady ? "not-ready" : "ready"}
              onClick={() => {
                if (phase === "working" || encoding) return;
                void run();
              }}
            >
              {phase === "working" ? stageText || C.workingProbe : primaryLabel}
            </button>
          </div>


            {phase === "error" && notice ? (
              <p className="notice" data-state="error" data-tone="error" role="alert">
                {notice}
              </p>
            ) : null}



          {phase === "done" ? (
            <div className="spec-out" data-tool-output data-state="done">
              <div className="out-block" data-capability="export-clips" data-state="done">
                <div className="out-head">
                  <h3 className="out-title">{C.exportTitle}</h3>
                </div>
                <p className="file-meta" data-jtbd-output="export-files" hidden={false}>
                  <span>{picked ? `Clip ${formatTimecode(picked.start)}–${formatTimecode(picked.end)}` : ""}</span>
                </p>
                {mp4Url && <video style={frameStyle} className="clip-result" src={mp4Url} controls playsInline preload="metadata" aria-label="Exported clip" />}
                <ul className="files">
                  {srtText && <li className="file-row">
                    <span className="file-name">clip-01.srt</span>
                    <span className="file-meta">
                      {C.fileSrt} · {srtText ? `${srtText.length} characters` : C.noCues}
                    </span>
                    {srtUrl ? (
                      <a className="btn btn-secondary" href={srtUrl} download="clip-01.srt">
                        {C.downloadLabel}
                      </a>
                    ) : null}
                  </li>}
                  <li className="file-row">
                    <span className="file-name">clip-01.json</span>
                    <span className="file-meta">{C.fileJson}</span>
                    {jsonUrl ? (
                      <a className="btn btn-secondary" href={jsonUrl} download="clip-01.json">
                        {C.downloadLabel}
                      </a>
                    ) : null}
                  </li>
                  {encoding || mp4Url ? (
                  <li className="file-row" data-export-state={mp4Url ? "ready" : "encoding"}>
                    {mp4Url ? (
                      <span className="file-name">clip-01.{mp4Ext}</span>
                    ) : null}
                    <span className="file-meta">
                      {mp4Url
                        ? `${C.fileMp4} · ${resolution} · ${C.noWatermark}`
                        : `${C.encoding} ${Math.round(encodePct * 100)}%`}
                    </span>
                    {mp4Url ? (
                      <a className="btn btn-secondary" href={mp4Url} download={`clip-01.${mp4Ext}`}>
                        {C.download}
                      </a>
                    ) : (
                      <span className="file-meta" role="status">{C.encodingHint}</span>
                    )}
                  </li>
                  ) : (
                  <li className="file-row">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!picked || !file || tracking!==null || encoding || typeof window === "undefined" || typeof window.VideoEncoder === "undefined"}
                      onClick={() => void exportMp4()}
                    >
                      {encoding ? `${C.encodingHint} ${Math.round(encodePct * 100)}%` : C.exportMp4(resolution)}
                    </button>
                    <p className="field-hint">{C.aiLabelNote}</p>
                    {!file ? <p className="field-hint">{C.needVideo}</p> : null}
                  </li>
                  )}
                </ul>
                {!picked && <p className="notice" data-tone="warn">No highlight available. Check the source or add a transcript.</p>}
                {encodeNote ? <p className="notice" data-tone="warn">{encodeNote}</p> : null}
              </div>
            </div>
          ) : null}
            </div>
          </>
          ) : null}
          </div>

        {file ? (
        <aside className="stage" aria-label={C.stageTag}>
          <div style={frameStyle} className="stage-frame" data-state={mediaUrl ? "ready" : "empty"}>
            {mediaUrl ? (
              <video
                onLoadedMetadata={e => {const v=e.currentTarget; if(Number.isFinite(v.duration)) setDuration(v.duration); if(v.videoHeight) setAspect(v.videoWidth/v.videoHeight);}}
                ref={videoRef}
                src={mediaUrl}
                playsInline
                preload="metadata"
                style={{
                  objectFit: preserve ? "contain" : "cover",
                  objectPosition: `${track.cropWidthPct >= 100 ? 50 : (position-track.cropWidthPct/2)*100/(100-track.cropWidthPct)}% 50%`,
                  width: "100%",
                  height: "100%",
                }}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onEnded={() => setPlaying(false)}
              />
            ) : (
              <p className="stage-empty">{C.stageEmpty}</p>
            )}
            <span className="stage-tag">{C.stageTag} · {frameLabel}</span>
          </div>

          {mediaUrl ? (
            <div className="stage-bar">
              <button
                type="button"
                className="play"
                onClick={togglePlay}
                aria-label={playing ? C.pauseLabel : C.playLabel}
                aria-pressed={playing}
              >
                {playing ? C.pauseLabel : C.playLabel}
              </button>
              <input
                className="scrub"
                type="range"
                min={0}
                max={Math.max(1, Math.round(visibleDuration))}
                step={1}
                value={Math.min(currentTime, Math.max(1, Math.round(visibleDuration)))}
                aria-label={C.seekLabel}
                onChange={(e) => seekTo(Number(e.target.value))}
              />
              <span className="file-meta tab">
                {formatTimecode(currentTime)} / {formatTimecode(visibleDuration)}
              </span>
            </div>
          ) : null}

          <p className="stage-note">
            {picked
              ? `Clip ${formatTimecode(picked.start)}–${formatTimecode(picked.end)} · ${Math.round(totalSeconds)} s · ${resolution}`
              : C.stageNote}
          </p>
        </aside>
        ) : null}
      </div>
    </div>
  );
}

function useBlobUrl(text: string, type: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!text) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(new Blob([text], { type }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [text, type]);
  return url;
}
