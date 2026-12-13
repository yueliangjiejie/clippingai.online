/**
 * Every word the site's own code writes for a visitor: tool labels, states,
 * errors, aria-labels and the chrome's words. Pages pass `uiStringsFor(language)`
 * to client tools as props; a client component never imports lib/site-config.
 */

export type UiStrings = Record<string, string>;

const EN: UiStrings = {
  // chrome
  skip: "Skip to content",
  chromeSkip: "Skip to main content",
  navLabel: "Main navigation",
  chromeNav: "Main navigation",
  navContact: "Contact",
  brandFallback: "ClippingAI",
  headerCta: "Start clipping",
  footerTitle: "ClippingAI",
  footerNote:
    "The free tier runs entirely in your browser; nothing is uploaded. Paid cloud plans are not on sale yet — see the pricing page for details.",
  freeStatusStrip:
    "Free tier: everything runs in this browser. Nothing is uploaded. No sign-up, no watermark, exports never expire.",
  footerLegal: "Policies & contact",
  footPolicies: "Policies & privacy",
  footCredit: "Built with Shipsite",

  // tool: card
  toolTitle: "In-browser clipping workbench",
  toolSub: "Long video → transcript → four scores → 9:16 framing → export",
  toolPrivacy: "Your file is processed on this device only. Nothing is uploaded.",
  rulerLabel: "Timecode ruler",

  // tool: steps
  step1: "Pick a file and transcribe",
  step2: "Transcript & highlight scores",
  step3: "Vertical reframing",
  step4: "Export clips",

  // tool: upload
  dropTitle: "Drag a long video here, or choose a file",
  dropHint: "MP4 / MOV / MP3 / WAV — up to about 20 minutes",
  chooseFile: "Choose file",
  fileInputLabel: "Choose the video or audio file to clip",

  // tool: actions
  actionTranscribe: "Transcribe",
  actionTranscribeWait: "Add a video first",
  actionScore: "Pick highlight clips",
  actionCrop: "Rebuild framing track",
  actionExport: "Export clips",

  // tool: fields
  transcriptLabel: "Sentence-by-sentence transcript",
  transcriptHint: "Each line starts with a timecode like 0:12.0; you can also paste your own transcript.",
  offsetLabel: "Subject center X (%)",
  offsetHint: "50 is the center of the frame; smaller numbers move the crop left.",
  resolutionLabel: "Output resolution",

  // tool: stage
  stageEmpty: "Pick a file to see the 9:16 vertical framing here",
  stageTag: "9:16",
  play: "Play",
  pause: "Pause",
  scrubLabel: "Playback position",

  // tool: working
  workingLoading: "Loading the in-browser speech model",
  workingTranscribing: "Transcribing on this device",
  workingScoring: "Splitting sentences and scoring",
  workingCrop: "Building the framing track",
  workingExport: "Preparing export files",

  // tool: results
  durationLabel: "Media length",
  estimateLabel: "Estimated time on this device",
  noSpeech: "No speech detected. You can paste your own transcript below.",
  transcribedLabel: "Transcribed",
  scoreTitle: "Candidate clips",
  scoreTotal: "Overall score",
  scoreHook: "Opening hook",
  scoreDensity: "Information density",
  scoreComplete: "Complete thought",
  scoreEmotion: "Emotional peak",
  orderLabel: "Publish order",
  pickClip: "Add to export",
  pickedLabel: "Added to export",
  clipUnit: "clips",
  cropTitle: "Framing track",
  cropNote: "Fixed horizontal crop at the value you set. It does not track faces frame by frame.",
  exportTitle: "Export files",
  exportEncoding: "Encoding the MP4 in your browser. The download appears here when it finishes.",
  exportReady: "MP4 ready",
  exportNoCodec: "This browser cannot encode MP4 locally. Subtitles and the clip list still download.",
  downloadLabel: "Download",
  fileSrt: "Subtitles",
  fileJson: "Clip list",
  aiLabelNote: "The exported MP4 carries an 'AI-generated' label — burned into the picture for the first 2 seconds of the clip and written into the file's metadata.",

  // tool: errors and states
  errNoFile: "Choose a video or audio file first.",
  errDecode: "This file could not be decoded. Try another MP4, MOV, MP3 or WAV.",
  errEmptyTranscript: "Add a sentence-by-sentence transcript first.",
  errNoClip: "Generate candidate clips first, then export.",
  errModel: "The in-browser speech model could not load (network or memory). You can paste a transcript below and keep scoring and exporting.",
  errEncode: "MP4 encoding failed. You can still download the subtitles and the clip list.",

  // contact form
  contactFormTitle: "Message",
  contactNameLabel: "Your name",
  contactEmailLabel: "Email for our reply",
  contactMessageLabel: "What you want to tell us",
  contactSend: "Send message",
  contactSending: "Sending",
  contactOk: "Message received. We reply to the email you gave.",
  contactFail: "The message could not be stored. Please try again later.",
  contactHint: "We store this message only in the site's message table, to reply to you.",
};

export function uiStringsFor(language?: string): UiStrings {
  void language;
  return EN;
}

export default EN;
