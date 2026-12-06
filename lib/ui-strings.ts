// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.

/** Every string the site's code uses, in the primary language. */
const primary = {
  // First-screen tool
  dzTitle: "Drop your video here",
  dzSub: "MP4, MOV, WebM — up to 2 hours. The file stays on your device.",
  chooseVideo: "Choose video",
  changeVideo: "Choose a different video",
  clipLength: "Clip length",
  preset30: "30s",
  preset60: "60s",
  preset90: "90s",
  presetAuto: "Let the tool decide",
  btnIdle: "Choose a video first",
  btnReady: "Clip my video",
  fileChosen: "Video chosen",
  statusFree: "Free · no sign-up · no watermark · your file never uploads.",

  // Progress (named stages, one whole-job bar)
  progressLabel: "Clipping progress",
  stageDecode: "Reading your video",
  stageModel: "Getting the speech model",
  stageTranscribe: "Transcribing audio on your device",
  stageScore: "Finding the strongest moments",
  stageRender: "Rendering clips",
  stageCount: "{done} of {total}",
  modelCached: "The speech model downloads once, then stays cached in your browser.",
  firstPassDone: "Transcript ready. Clips appear here as each one finishes.",

  // Results
  resultsLabel: "Suggested clips",
  scoreLabel: "Score",
  scoreReasonHook: "Hook phrase",
  scoreReasonQuestion: "Question opener",
  scoreReasonPace: "Fast pacing",
  scoreReasonSteady: "Steady pace",
  scoreReasonList: "List hook",
  scoreReasonDensity: "Dense phrasing",
  downloadMp4: "Download MP4",
  renderingThis: "Rendering…",
  downloadSrt: "Captions (.srt)",
  trim: "Trim",
  trimStart: "Start",
  trimEnd: "End",
  subtitleStyle: "Captions style",
  subtitleStyleBold: "Bold boxed",
  subtitleStyleClean: "Clean line",
  subtitleStyleOff: "No captions",
  exportDone: "Saved",
  exportWorking: "Rendering clip…",

  // Errors
  errUnsupported: "That file type is not supported. Pick an MP4, WebM or MOV.",
  errDecode: "This browser could not read the video's audio. Try Chrome or Edge.",
  errModel: "The speech model could not load. Check your connection and try again.",
  errNoSpeech: "Almost no speech was found in this file, so clip picks will be thin.",
  errExport: "This clip could not be rendered. A recent desktop Chrome or Edge works best.",
  errModelCancelled: "Model download stopped. Press the button again to resume.",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code. Written for that
 * market, not translated word for word. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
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

/** A number as this language writes it. */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it. */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
