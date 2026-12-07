// The words the site's own code writes, in every language the site serves.
// Page copy lives in content/*.json. Everything else a visitor reads — the
// tool's labels, states, errors and aria-labels, the header's and footer's
// own words — comes from here. A component never writes a sentence inline.

/** Every string the site's code uses, in the primary language. */
export const primary = {
  skipToContent: "Skip to content",
  menuOpen: "Open menu",
  menuClose: "Close menu",

  toolLabel: "AI clip maker",
  toolHeading: "Make vertical clips from your long video",
  dropTitle: "Drop your video here",
  dropSub: "or choose a file — MP4, MOV or WebM, up to 30 minutes. Your file never leaves this tab.",
  chooseFile: "Choose file",
  badgeNoSignup: "No sign-up",
  badgeBrowser: "Runs in your browser",
  badgeNoWatermark: "No watermark",
  badgePrivate: "Your file stays on your device",
  fileRemove: "Remove file",
  presetLabel: "Clip length",
  preset30: "30 seconds",
  preset60: "60 seconds",
  preset90: "90 seconds",
  presetAuto: "Let AI decide",
  primaryNotReady: "Add a video to start",
  primaryReady: "Find the best clips",
  primaryWorking: "Finding the best clips…",
  stageDecode: "Decoding audio",
  stageTranscribe: "Transcribing speech",
  stageRank: "Ranking highlights",
  stageReframe: "Reframing to 9:16",
  stageRender: "Rendering exports",
  modelLoading: "Loading the speech model ({percent}%)",
  etaLabel: "About {seconds} left",
  errorDecode: "This file couldn't be read as a video with sound. Try an MP4, MOV or WebM that has an audio track.",
  errorTooLong: "This video is longer than 30 minutes. Trim it first, then bring it back.",
  errorModel: "The speech model couldn't load. Check your connection and try again.",
  errorGeneric: "Something went wrong while processing this video. Try again.",
  clipsTitle: "Ranked highlights",
  clipsEmpty: "No highlights scored high enough to clip. Try a different clip length.",
  clipScore: "Score {score}/100",
  clipRange: "{start}–{end} · {length}",
  reasonHook: "Opens with a hook: “{words}”",
  reasonComplete: "A complete idea in {seconds}s",
  reasonDense: "Dense speech — {words} words per minute",
  reasonEnergy: "Loudest passage of the video",
  reasonTop: "Highest score of the batch",
  exportMp4: "Export 720p MP4",
  exportSrt: "SRT",
  exportJson: "JSON",  exportAll: "Export all clips (MP4)",
  exportWorking: "Rendering clip {n} of {total}…",
  exportSaved: "Download {name} · {mb} MB",
  exportUnsupported: "MP4 export needs WebCodecs (Chrome, Edge, or Safari 17+). SRT and JSON captions still download here.",
  exportDone: "Saved {name}",
  resultReady: "{n} clips ready — no watermark, no upload, no sign-up.",
  resultReadyOne: "1 clip ready — no watermark, no upload, no sign-up.",
  sampleStripTitle: "What comes out",
  sampleNote: "Example of the result layout. Your own clips appear here after you run the tool.",
  contactSubject: "Topic",
  contactStatusSending: "Sending…",
  contactStatusStored: "Thanks — your message was received and stored.",
  contactStatusFailed: "Your message couldn't be sent. Try again in a moment.",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code. The site is English-only. */
const translations: Record<string, Partial<UiStrings>> = {};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
