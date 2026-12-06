"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { WhisperTranscriber, decodeToMonoPcm } from "@/lib/clipping/asr";
import { buildTranscript, selectClips } from "@/lib/clipping/score";
import { clipSrt, exportClip } from "@/lib/clipping/export";
import type { Clip, ExportResult, PipelineStage, SubtitleStyle, Transcript } from "@/lib/clipping/types";

type Meta = { duration: number; width: number; height: number };
type Phase = "idle" | "running" | "ready" | "error";
type JobState = { stage: PipelineStage | "done"; percent: number; label: string };
type ExportState =
  | { percent: number }
  | { percent: 100; result: ExportResult; url: string };

const STAGE_CHIPS: { key: PipelineStage; label: string }[] = [
  { key: "reading", label: "Reading file" },
  { key: "transcribing", label: "Transcribing" },
  { key: "selecting", label: "Picking clips" },
];

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function rmsLevel(pcm: Float32Array): number {
  const step = Math.max(1, Math.floor(pcm.length / 200000));
  let sum = 0;
  let count = 0;
  for (let i = 0; i < pcm.length; i += step) {
    sum += pcm[i] * pcm[i];
    count++;
  }
  return Math.sqrt(sum / Math.max(1, count));
}

async function readMeta(file: File): Promise<Meta> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("This file cannot be played in this browser."));
    });
    return { duration: video.duration, width: video.videoWidth, height: video.videoHeight };
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

/** Speech is bursty: windows alternate loud and quiet. A steady tone or hiss is not speech. */
function hasSpeech(pcm: Float32Array): boolean {
  if (pcm.length < 8000) return false;
  const win = Math.max(1, Math.floor(pcm.length / 40));
  const levels: number[] = [];
  for (let i = 0; i < pcm.length; i += win) {
    let energy = 0;
    const n = Math.min(win, pcm.length - i);
    for (let j = i; j < i + n; j++) energy += pcm[j] * pcm[j];
    levels.push(Math.sqrt(energy / n));
  }
  const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
  if (mean < 0.004) return false;
  let max = 0;
  for (const level of levels) if (level > max) max = level;
  return max > mean * 2.5;
}

/** Even segments used when the video carries no spoken audio at all. */
function evenClips(duration: number): Clip[] {
  if (!Number.isFinite(duration) || duration < 1) return [];
  const count = duration <= 30 ? 1 : Math.min(4, Math.round(duration / 30));
  const length = duration / count;
  return Array.from({ length: count }, (_, i) => ({
    id: `clip-${String(i + 1).padStart(2, "0")}`,
    start: i * length,
    end: (i + 1) * length,
    text: "",
    sentenceStart: 0,
    sentenceEnd: 0,
    score: { score: 60, reasons: ["No spoken audio — an even segment of the video, reframed to 9:16"] },
  }));
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function ClippingWorkbench() {
  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [job, setJob] = useState<JobState | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [noSpeech, setNoSpeech] = useState(false);
  const [clips, setClips] = useState<Clip[]>([]);
  const [runError, setRunError] = useState<string | null>(null);
  const [exports, setExports] = useState<Record<string, ExportState>>({});
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>("outline");

  const transcriberRef = useRef<WhisperTranscriber | null>(null);
  const fileRef = useRef<File | null>(null);
  const metaRef = useRef<Meta | null>(null);
  const styleRef = useRef<SubtitleStyle>("outline");
  styleRef.current = subtitleStyle;
  metaRef.current = meta;
  fileRef.current = file;

  useEffect(() => () => transcriberRef.current?.dispose(), []);

  const pickFile = useCallback(async (chosen: File | null) => {
    setFile(chosen);
    setMetaError(null);
    setRunError(null);
    setMeta(null);
    setPhase("idle");
    setJob(null);
    setClips([]);
    setTranscript(null);
    setNoSpeech(false);
    setExports({});
    if (!chosen) return;
    try {
      setMeta(await readMeta(chosen));
    } catch (error) {
      setMetaError(error instanceof Error ? error.message : "This file cannot be read in this browser.");
    }
  }, []);

  const exportOne = useCallback(async (
    clip: Clip,
    transcriptOverride?: Transcript | null,
    whenDone?: (result: ExportResult) => void,
  ) => {
    const currentFile = fileRef.current;
    if (!currentFile) return;
    setExports((prev) => ({ ...prev, [clip.id]: { percent: 0 } }));
    try {
      const result = await exportClip({
        file: currentFile,
        clip,
        subtitleStyle: styleRef.current,
        trimStart: 0,
        trimEnd: 0,
        transcript: (transcriptOverride ?? transcript) ?? undefined,
        onProgress: (percent) => setExports((prev) => ({ ...prev, [clip.id]: { percent } })),
      });
      setExports((prev) => ({ ...prev, [clip.id]: { percent: 100, result, url: URL.createObjectURL(result.blob) } }));
      whenDone?.(result);
    } catch (error) {
      setExports((prev) => {
        const next = { ...prev };
        delete next[clip.id];
        return next;
      });
      setRunError(error instanceof Error ? error.message : "Export failed in this browser.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transcript]);

  const run = useCallback(async () => {
    const currentFile = fileRef.current;
    const currentMeta = metaRef.current;
    if (!currentFile || !currentMeta || phase === "running") return;
    const transcriber = (transcriberRef.current ??= new WhisperTranscriber());
    setPhase("running");
    setRunError(null);
    setClips([]);
    setTranscript(null);
    setNoSpeech(false);
    setExports({});
    setJob({ stage: "reading", percent: 5, label: "Reading the file on your device…" });
    try {
      let pcm: Float32Array | null = null;
      try {
        pcm = await decodeToMonoPcm(currentFile);
      } catch {
        pcm = null; // no audio track at all
      }
      let nextTranscript: Transcript | null = null;
      let nextClips: Clip[];
      if (pcm && hasSpeech(pcm)) {
        setJob({ stage: "transcribing", percent: 12, label: "Loading whisper-base…" });
        const words = await transcriber.transcribe(currentFile, (stage, percent, detail) => {
          const whole = stage === "download" ? 12 + percent * 0.45 : 57 + percent * 0.28;
          setJob({
            stage: "transcribing",
            percent: Math.round(whole),
            label: stage === "download"
              ? `Downloading whisper-base — ${percent}%`
              : detail
                ? `Transcribing — ${detail}`
                : "Transcribing with whisper-base…",
          });
        });
        nextTranscript = buildTranscript(words.words, Math.max(words.duration, currentMeta.duration));
        setJob({ stage: "selecting", percent: 90, label: "Scoring sentences and picking clips…" });
        nextClips = selectClips(nextTranscript, 30, 6);
      } else {
        setNoSpeech(true);
        setJob({ stage: "selecting", percent: 88, label: "No spoken audio — preparing clips from the video itself…" });
        nextClips = evenClips(currentMeta.duration);
      }
      if (!nextClips.length) throw new Error("This video is too short to clip.");
      setTranscript(nextTranscript);
      setClips(nextClips);
      setJob({ stage: "rendering", percent: 96, label: "Rendering the top clip to 9:16…" });
      setPhase("ready");
      setJob({ stage: "done", percent: 100, label: "Done — clips are ready." });
      void exportOne(nextClips[0], nextTranscript);
    } catch (error) {
      transcriberRef.current?.dispose();
      transcriberRef.current = null;
      setPhase("error");
      setJob(null);
      setRunError(error instanceof Error ? error.message : "Something went wrong while clipping.");
    }
  }, [phase, exportOne]);

  const running = phase === "running";

  return (
    <div
      className="wb-card"
      data-capability="clip-decode"
      data-operation="decode"
      data-state={metaError ? "runtime_error" : meta ? "result" : "idle"}
    >
      <div className="wb-ruler" data-clips={clips.length || undefined} aria-hidden="true">
        {clips.map((clip) => (
          <span
            key={clip.id}
            className="wb-ruler-clip"
            style={{
              left: `${(clip.start / Math.max(0.1, meta?.duration ?? 1)) * 100}%`,
              width: `${((clip.end - clip.start) / Math.max(0.1, meta?.duration ?? 1)) * 100}%`,
            }}
          />
        ))}
      </div>

      <div
        className="wb-input-row"
        data-capability="transcribe-score"
        data-operation="transcribe"
        data-state={phase === "ready" ? "result" : phase === "error" ? "runtime_error" : "idle"}
      >
        <div className="wb-file" data-tool-output>
          <label htmlFor="source">Choose a video</label>
          <input
            id="source"
            data-tool-input="source"
            type="file"
            name="source"
            accept="video/*,audio/*"
            onChange={(event) => void pickFile(event.target.files?.[0] ?? null)}
          />
          {meta ? (
            <p className="wb-filemeta">
              Duration <strong>{formatClock(meta.duration)}</strong> · <strong>{meta.width}</strong> × {meta.height} px
              {file ? <> · {file.name}</> : null}
            </p>
          ) : null}
          {metaError ? <p className="wb-error" role="alert">{metaError}</p> : null}
          {noSpeech && phase !== "running" ? (
            <p className="wb-notice" role="status">No spoken audio detected in this file — clips below come from the video itself.</p>
          ) : null}
        </div>
        <div className="wb-actions">
          <button
            type="button"
            className="btn btn-primary"
            data-operation="primary"
            data-capability="transcribe-score"
            data-jtbd-action=""
            onClick={() => void run()}
            disabled={!file || !meta || running}
          >
            {running ? "Working…" : "Generate clips"}
          </button>
          <p className="wb-hint">Runs locally in your browser — your file never leaves your device.</p>
        </div>
        <div className="wb-style">
          <label htmlFor="subtitle-style">Captions</label>
          <select
            id="subtitle-style"
            value={subtitleStyle}
            onChange={(event) => setSubtitleStyle(event.target.value as SubtitleStyle)}
          >
            <option value="outline">Outlined</option>
            <option value="box">Boxed</option>
            <option value="none">None</option>
          </select>
        </div>
      </div>

      {job && running ? (
        <div className="wb-progress" role="status">
          <p className="wb-stage-label">{job.label}</p>
          <div
            className="wb-bar"
            role="progressbar"
            aria-label="Overall progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={job.percent}
          >
            <span style={{ width: `${job.percent}%` }} />
          </div>
          <ol className="wb-chips">
            {STAGE_CHIPS.map((chip) => {
              const order = STAGE_CHIPS.findIndex((c) => c.key === job.stage);
              const index = STAGE_CHIPS.findIndex((c) => c.key === chip.key);
              const state = index < order || job.stage === "done" ? "done" : index === order ? "current" : "todo";
              return (
                <li key={chip.key} className="wb-chip" data-state={state}>
                  {chip.label}{state === "done" ? " ✓" : ""}
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}

      {runError ? <p className="wb-error" role="alert">{runError}</p> : null}

      {clips.length ? (
        <ul className="wb-clips" aria-label="Suggested clips">
          {clips.map((clip) => {
            const state = exports[clip.id];
            return (
              <li key={clip.id} className="wb-clip">
                <div className="wb-clip-head">
                  <h3>{clip.id === "clip-01" ? "Clip 01" : `Clip ${clip.id.slice(-2)}`} · 9:16</h3>
                  <span className="wb-score">{clip.score.score}/100</span>
                </div>
                <p className="wb-clip-time">
                  {clip.start.toFixed(1)}s – {clip.end.toFixed(1)}s · 720×1280 · {Math.max(1, Math.round(clip.end - clip.start))}s
                </p>
                {clip.text ? <p className="wb-clip-text">“{clip.text}”</p> : null}
                <ul className="wb-reasons">
                  {clip.score.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                </ul>
                <div className="wb-clip-actions">
                  {state && "result" in state && state.result ? (
                    <a className="btn btn-primary" href={state.url} download={state.result.filename}>
                      Download MP4
                    </a>
                  ) : state ? (
                    <span className="wb-exporting">Rendering… {state.percent}%</span>
                  ) : (
                    <button type="button" className="btn" onClick={() => void exportOne(clip)}>
                      Export MP4
                    </button>
                  )}
                  {transcript ? (
                    <button
                      type="button"
                      className="btn wb-srt"
                      onClick={() => downloadBlob(new Blob([clipSrt(clip, transcript, 0, 0)], { type: "text/plain" }), `${clip.id}.srt`)}
                    >
                      Captions (.srt)
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
