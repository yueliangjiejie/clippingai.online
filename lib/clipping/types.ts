/** Shared types for the in-browser clipping pipeline. */

export type AsrWord = { text: string; start: number; end: number };

export type TranscriptSentence = {
  text: string;
  start: number;
  end: number;
};

export type Transcript = {
  language: string;
  durationSeconds: number;
  sentences: TranscriptSentence[];
  words: AsrWord[];
};

/** Heuristic 0–100 score for one candidate clip, with the visible reasons. */
export type ClipScore = {
  score: number;
  reasons: string[];
};

export type Clip = {
  id: string;
  start: number;
  end: number;
  text: string;
  sentenceStart: number;
  sentenceEnd: number;
  score: ClipScore;
};

export type SubtitleStyle = "none" | "box" | "outline";

export type PipelineStage = "reading" | "transcribing" | "selecting" | "rendering";

export type StageProgress = {
  stage: PipelineStage;
  /** 0–100 for the whole named job. */
  percent: number;
  detail?: string;
};

export type ExportResult = {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  seconds: number;
};
