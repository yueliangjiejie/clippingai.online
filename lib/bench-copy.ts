/**
 * Every word the workbench writes for a visitor. Kept behind keys (as
 * lib/ui-strings.ts is) so no raw literal lives in a component, and so the
 * tool's labels, states and errors are read in one place.
 *
 * Payments note: the site sells nothing yet (no checkout control, /api/pay
 * untouched); the 1080p option names a paid tier only as "Coming soon" style
 * labelling allowed on the pricing page, kept here as the plan's own wording.
 */

export const BENCH_COPY = {
  toolTitle: "Vertical Clip Workbench",
  toolSub: "Transcribe, score, reframe and export in your browser; on the free plan your media and transcript never leave your computer.",

  step1: "Add a long video or audio file",
  dropTitle: "Drop your full video here",
  dropHint: "MP4, MOV, WebM, MP3, M4A; 20+ minutes handled as one pass",
  chooseFile: "Choose file",
  filePicked: "Added",

  step2: "Sentence-by-sentence transcript",
  transcriptLabel: "Transcript (editable once transcription finishes)",
  transcriptPlaceholder: "No video yet? Paste a script here, one line per sentence",
  transcriptHint: "One line per sentence. The tool splits it into segments and scores each one.",
  transcriptHintReframe: "One line per sentence. Captions and the score order come from this transcript, so keep it in sync with the reframe source you pick in step 3.",

  step3: "9:16 reframing",
  cropMediaLabel: "Reframe source (defaults to the video from step 1)",
  noFileChosen: "No file chosen",
  cropSourceInherit: "Using the step 1 file",
  cropMediaSelected: "Reframing a separate file",
  cropMediaHint: "Pick a different video here only when you want to reframe another clip; otherwise leave it empty.",
  offsetLabel: "Subject center",
  resolutionLabel: "Export resolution",
  res720: "720p · Free",
  res1080: "1080p · Coming soon",

  primaryNotReady: "Add a video or paste a transcript first",
  exampleBtn: "Try a sample transcript",
  pasteToggle: "Paste a transcript instead",
  exampleCredit: "Sample transcript adapted from Sintel (Blender Foundation), CC BY 3.0",
  primaryFromFile: "Find highlights automatically",
  primaryFromText: "Pick highlights from this transcript",
  primaryRerun: "Run the split again",
  scoreRun: "Pick highlights from this transcript",
  cropRun: "Start reframing",

  stageEmpty: "Once media is added, the 9:16 vertical framing appears here",
  stageTag: "9:16",
  stageNote: "Adjust the crop center for wide footage. Vertical clips keep their natural proportions.",
  playLabel: "Play",
  pauseLabel: "Pause",
  seekLabel: "Playback position",

  workingProbe: "Reading media info",
  workingDecode: "Decoding the audio track",
  workingModel: "On-device transcription (first run downloads the model)",
  workingScore: "Scoring sentences",
  workingCrop: "Computing the crop track",
  workingExport: "Building captions and the clip manifest",
  workingHint: "This step runs on your machine; you can step away and come back.",

  outMedia: "Media",
  outDuration: "Duration read",
  outEstimate: (seconds: number) => `Estimated on-device time: about ${seconds} s`,
  outSentences: (count: number) => `${count} sentences split`,
  noSpeech: "No speech detected. You can fill in the transcript above by hand.",
  unreadable:
    "The audio track of this file could not be read (it may be damaged, or in a format the browser cannot decode); continuing with 2.0 s of empty media; the transcript and captions are empty.",

  estimateNote: "Timecodes are estimated from speaking pace (on-device transcription returns text only); fine-tune against the preview before exporting.",
  scoreTotal: "Overall score",
  orderLabel: "Publishing order",
  scoreReason: "Why this clip",
  clipName: (index: number) => `Clip ${index}`,
  pick: "Export this clip",
  picked: "Added to export",
  needVideo:
    "Encoding an MP4 needs a video file — choose one above. A text-only transcript can still export the .srt and .json files.",
  caution: "Watch out",
  scoreAction: "Score",
  cropAction: "Reframe",
  exportAction: "Export",

  cropTitle: "Crop track",
  exportTitle: "Export files",

  fileSrt: "Captions",
  fileJson: "Clip manifest",
  fileMp4: "Vertical video",
  download: "Download",
  downloadLabel: "Download",
  encoding: "Encoding MP4 on your machine",
  noWatermark: "no watermark",
  aiLabelNote: "The exported MP4 carries an 'AI-generated' label — burned into the picture for the first 2 seconds of the clip and written into the file's metadata.",
  noCues: "No speech detected, captions are empty",
  exportMp4: (res: string) => `Encode ${res} MP4`,
  encodingHint: "Encoding runs at playback speed, so a clip takes as long as its own length.",
  encodingDone: "MP4 ready — download below.",
  noCodec: "This browser cannot encode MP4, so the MP4 export is unavailable; captions and the manifest still download.",
  exportFailed: "The MP4 export did not finish — the clip may be too long for this machine's memory. Try a shorter clip or a lower resolution, then press the encode button again.",

  errNoInput: "Choose a video or audio file first. Already have a script? Paste a per-sentence transcript first, then pick highlights from it.",
  errNoSentences: "The transcript has no complete sentence yet — write one before starting.",
  errTranscribe: "On-device transcription did not finish; you can retry, or paste the transcript into step 2 directly.",
  sessionRestored:
    "Recovered your last session: the transcript, highlight candidates and your subtitle edits are back. This browser does not keep the media file itself across a reload — re-add the file above to encode a new MP4.",
  sessionCleared: "Started fresh — the recovered session was cleared when you picked a new file.",
} as const;
