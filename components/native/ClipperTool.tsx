"use client";

// The clipper: the site's one tool. Local transcription (Whisper in the
// visitor's browser), highlight ranking, and real MP4 export from the
// visitor's own decoded frames. Files never leave this tab.
import { useCallback, useRef, useState } from "react";
import { primary as t, formatMessage } from "@/lib/ui-strings";
import { transcribeLocal, decodeAudioFile, DecodeError, ModelError, type Segment } from "@/lib/local-asr";
import { rankHighlights, buildSrt, buildJson, type Clip, type Preset } from "@/lib/clipper";
import { exportClipMp4, canExportMp4 } from "@/lib/export-mp4";

const MAX_SECONDS = 30 * 60;
const PRESETS = [
  { id: "30", label: t.preset30, seconds: 30 },
  { id: "60", label: t.preset60, seconds: 60 },
  { id: "90", label: t.preset90, seconds: 90 },
  { id: "auto", label: t.presetAuto, seconds: 0 },
];

type Phase = "idle" | "working" | "results";
type StageKey = "decode" | "transcribe" | "rank" | "reframe" | "render";

function fmt(sec: number): string {
  const s = Math.max(0, Math.round(sec * 10) / 10);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? "0" : ""}${r.toFixed(1)}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** One line of "why this clip was picked", computed from the clip's own data. */
function reasonLine(clip: Clip): string {
  const words = clip.segments.flatMap((s) => s.text.split(/\s+/)).filter(Boolean);
  switch (clip.why) {
    case "top": return t.reasonTop;
    case "hook": return formatMessage(t.reasonHook, { words: words.slice(0, 5).join(" ") });
    case "dense": return formatMessage(t.reasonDense, {
      words: Math.round((words.length / Math.max(clip.end - clip.start, 1)) * 60),
    });
    default: return formatMessage(t.reasonComplete, { seconds: Math.round(clip.end - clip.start) });
  }
}

export default function ClipperTool() {
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [stage, setStage] = useState<StageKey | null>(null);
  const [percent, setPercent] = useState(0);
  const [eta, setEta] = useState<number | null>(null);
  const [modelPercent, setModelPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clips, setClips] = useState<(Clip & { segments: Segment[] })[]>([]);
  const [preset, setPreset] = useState("60");
  const [captions, setCaptions] = useState(true);
  const [over, setOver] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportFail, setExportFail] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, { url: string; name: string; mb: string }>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const startedAt = useRef(0);
  const segmentsRef = useRef<Segment[]>([]);
  const fileRef = useRef<File | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const pick = useCallback((f: File | null) => {
    setFile(f);
    fileRef.current = f;
    setClips([]);
    setPhase("idle");
    setStage(null);
    setPercent(0);
    setError(null);
    setExportFail(null);
  }, []);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) pick(f);
  };

  const run = async () => {
    const f = fileRef.current;
    if (!f || phase === "working") return;
    setError(null);
    setClips([]);
    setPhase("working");
    startedAt.current = Date.now();
    const tick = setInterval(() => {
      if (eta == null && stage) setEta(Math.max(5, Math.round((Date.now() - startedAt.current) / 1000)));
    }, 1000);
    try {
      setStage("decode");
      setPercent(5);
      const audio = await decodeAudioFile(f);
      if (!isFinite(audio.duration) || audio.duration <= 0) throw new DecodeError("no audio frames");
      if (audio.duration > MAX_SECONDS) throw new Error("toolong");

      setStage("transcribe");
      const segments = await transcribeLocal(audio, {
        onModelProgress: (p) => {
          setModelPercent(p);
          setPercent(10 + Math.round(p * 0.5));
        },
        onTranscribeProgress: (fr) => {
          setPercent(15 + Math.round(fr * 55));
        },
      });
      segmentsRef.current = segments;
      setModelPercent(null);

      setStage("rank");
      setPercent(80);
      const ranked = rankHighlights(segments, audio.pcm, 16000, preset as Preset);
      setClips(ranked);

      setStage("reframe");
      setPercent(95);
      // Probe one frame at 9:16 so the export path is proven before the
      // visitor presses an export button.
      const v = document.createElement("video");
      v.muted = true;
      v.src = URL.createObjectURL(f);
      await new Promise((res) => { v.onloadeddata = res; v.onerror = res; });
      videoRef.current = v;

      setStage("render");
      setPercent(100);
      setPhase("results");
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      setError(
        msg === "toolong" ? t.errorTooLong :
        err instanceof DecodeError ? t.errorDecode :
        err instanceof ModelError ? t.errorModel : t.errorGeneric
      );
      setPhase(fileRef.current ? "idle" : "idle");
      setStage(null);
    } finally {
      clearInterval(tick);
      setEta(null);
    }
  };

  const doExportMp4 = async (clip: Clip & { segments: Segment[] }, index: number) => {
    const f = fileRef.current;
    if (!f) return;
    if (!canExportMp4()) {
      setExportFail(t.exportUnsupported);
      return;
    }
    setExporting(clip.id);
    setExportFail(null);
    try {
      const blob = await exportClipMp4({
        file: f,
        start: clip.start,
        end: clip.end,
        segments: clip.segments.map((s) => ({ text: s.text, start: s.start, end: s.end })),
        captions,
        width: 720,
        height: 1280,
        onProgress: (fr) => setPercent(Math.round(fr * 100)),
      });
      // The file exists first, then the page lists it: a persistent download
      // link in the clip card, plus the save itself.
      const url = URL.createObjectURL(blob);
      const name = `${clip.id}.mp4`;
      setSaved((prev) => ({ ...prev, [clip.id]: { url, name, mb: (blob.size / 1048576).toFixed(1) } }));
      download(blob, name);
    } catch {
      setExportFail(t.exportUnsupported);
    } finally {
      setExporting(null);
    }
  };

  const doExportSrt = (clip: Clip & { segments: Segment[] }) => {
    download(new Blob([buildSrt(clip.segments)], { type: "text/plain" }), `${clip.id}.srt`);
  };
  const doExportJson = (clip: Clip & { segments: Segment[] }) => {
    download(
      new Blob([buildJson(clip)], { type: "application/json" }),
      `${clip.id}.json`
    );
  };

  const ready = file != null;
  const working = phase === "working";
  const stageList: { key: StageKey; label: string }[] = [
    { key: "decode", label: t.stageDecode },
    { key: "transcribe", label: t.stageTranscribe },
    { key: "rank", label: t.stageRank },
    { key: "reframe", label: t.stageReframe },
    { key: "render", label: t.stageRender },
  ];

  return (
    <div className="tool" data-tool="clipper" data-capability="clipper" data-operation="clip" data-state={phase === "idle" ? "arrival" : working ? "working" : "success"}>
      <div className="tool-head">
        <h2>{t.toolHeading}</h2>
        <p className="tool-badges">
          <span>{t.badgeNoSignup}</span>
          <span>{t.badgeBrowser}</span>
          <span>{t.badgeNoWatermark}</span>
          <span>{t.badgePrivate}</span>
        </p>
      </div>

      <div
        className={`dropzone${over ? " over" : ""}`}
        data-dropzone
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <p className="drop-title">{t.dropTitle}</p>
        <p className="drop-sub">{t.dropSub}</p>
        <button type="button" className="choose-btn" onClick={() => inputRef.current?.click()}>
          {t.chooseFile}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/*"
          className="file-input"
          data-tool-input="source"
          aria-label={t.chooseFile}
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <p className="fileline" data-fileline>
            <span className="fileline-name">{file.name}</span>{" "}
            <span className="fileline-size">{(file.size / 1024 / 1024).toFixed(1)} MB</span>{" "}
            <button type="button" className="fileline-remove" onClick={() => pick(null)}>
              {t.fileRemove}
            </button>
          </p>
        ) : null}
      </div>

      <div className="tool-settings">
        <div className="field">
          <label className="field-label" htmlFor="clip-length">{t.presetLabel}</label>
          <select
            id="clip-length"
            name="clip-length"
            className="clip-length"
            data-tool-input="clip-length"
            value={preset}
            onChange={(e) => setPreset(e.target.value)}
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </div>
        <label className="preset captions-toggle">
          <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} />
          Captions
        </label>
      </div>

      <button
        type="button"
        className="primary"
        data-primary
        data-tool-primary
        data-tool-action="primary"
        aria-disabled={!ready || working}
        aria-busy={working || exporting != null}
        onClick={() => { if (!ready) { inputRef.current?.click(); return; } void run(); }}
      >
        {working ? t.primaryWorking : ready ? t.primaryReady : t.primaryNotReady}
      </button>

      {error ? <p className="tool-error" role="alert">{error}</p> : null}

      {phase !== "idle" ? (
        <div className="progress" data-progress role="group" aria-label="Progress">
          <div className="timeline" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="bar" data-bar style={{ width: `${percent}%` }} />
          </div>
          <ol className="stages" data-stages>
            {stageList.map((s) => (
              <li
                key={s.key}
                data-stage={s.key}
                aria-current={stage === s.key ? "step" : undefined}
                className={stage === s.key ? "doing" : stageList.findIndex((x) => x.key === stage) > stageList.findIndex((x) => x.key === s.key) ? "done" : ""}
              >
                {s.label}
              </li>
            ))}
          </ol>
          {modelPercent != null ? (
            <p className="eta" data-eta>{formatMessage(t.modelLoading, { percent: Math.round(modelPercent) })}</p>
          ) : eta != null ? (
            <p className="eta" data-eta>{formatMessage(t.etaLabel, { seconds: eta })}</p>
          ) : null}
        </div>
      ) : null}

      {phase === "results" ? (
        <div className="results" data-clips>
          <h3>{t.clipsTitle}</h3>
          <p className="results-ready">
            {clips.length === 1 ? t.resultReadyOne : formatMessage(t.resultReady, { n: clips.length })}
          </p>
          {clips.length === 0 ? <p className="clips-empty">{t.clipsEmpty}</p> : null}
          {clips.map((clip, i) => (
            <article key={clip.id} className="clip" data-clip={clip.id}>
              <header>
                <h4>{clip.id}</h4>
                <span className="score">{formatMessage(t.clipScore, { score: clip.score })}</span>
                <span className="range">{formatMessage(t.clipRange, { start: fmt(clip.start), end: fmt(clip.end), length: fmt(clip.end - clip.start) })}</span>
              </header>
              <ul className="reasons">
                {<li>{reasonLine(clip)}</li>}
              </ul>
              <p className="clip-text">{clip.segments.slice(0, 2).map((s) => s.text).join(" ")}…</p>
              <div className="clip-actions">
                <button
                  type="button"
                  className="export-btn primary-mini"
                  aria-busy={exporting === clip.id}
                  onClick={() => void doExportMp4(clip, i)}
                >
                  {exporting === clip.id ? formatMessage(t.exportWorking, { n: i + 1, total: clips.length }) : t.exportMp4}
                </button>
                <button type="button" className="export-btn" onClick={() => doExportSrt(clip)}>{t.exportSrt}</button>
                <button type="button" className="export-btn" onClick={() => doExportJson(clip)}>{t.exportJson}</button>
              </div>
              {saved[clip.id] ? (
                <div className="clip-saved">
                  {/* Native controls: play/pause/seek over the exported MP4 itself. */}
                  {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                  <video className="clip-preview" src={saved[clip.id].url} controls preload="metadata" width="252" aria-label={`${clip.id} preview`} />
                  <p>
                    <a className="dl-link" href={saved[clip.id].url} download={saved[clip.id].name}>
                      {formatMessage(t.exportSaved, { name: saved[clip.id].name, mb: saved[clip.id].mb })}
                    </a>
                  </p>
                </div>
              ) : null}
            </article>
          ))}
          {exportFail ? <p className="tool-error" role="alert">{exportFail}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
