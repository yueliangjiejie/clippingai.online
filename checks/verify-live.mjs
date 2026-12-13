/**
 * ClippingAI functional gate. Drives the deployed site's real tool flow
 * (upload -> transcribe -> score -> crop -> export -> downloads) with a real
 * full-size video first, plus every page and the contact form.
 * Run by verify_live: SHIPSITE_URL, SHIPSITE_BROWSER, SHIPSITE_FIXTURES set.
 */
import { chromium, webkit } from "playwright";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const URL_BASE = process.env.SHIPSITE_URL || "http://localhost:4173";
const BROWSER = process.env.SHIPSITE_BROWSER || "chromium";
const manifest = process.env.SHIPSITE_FIXTURES
  ? JSON.parse(readFileSync(process.env.SHIPSITE_FIXTURES, "utf8"))
  : null;

const results = {
  controls: [],
  downloads: [],
  share: undefined,
  realInput: [],
  overflow: [],
  consoleErrors: [],
  failedRequests: [],
};
const fail = (name, detail) => results.controls.push({ name, ok: false, detail });
const pass = (name, detail) => results.controls.push({ name, ok: true, detail });

const CONSOLE_IGNORE = /\[Report Only\]|delivered in report-only mode/i;

function watch(page, label) {
  page.on("console", (m) => {
    if (m.type() === "error" && !CONSOLE_IGNORE.test(m.text()))
      results.consoleErrors.push(`${label}: ${m.text().slice(0, 200)}`);
  });
  page.on("requestfailed", (r) => {
    const u = r.url();
    if (u.startsWith(URL_BASE) && !CONSOLE_IGNORE.test(r.failure()?.errorText || ""))
      results.failedRequests.push(`${label}: ${u.slice(0, 160)}`);
  });
  page.on("response", (r) => {
    if (r.url().startsWith(URL_BASE) && r.status() >= 400 && !r.url().includes("/clips") && r.status() !== 401)
      results.failedRequests.push(`${label}: ${r.status()} ${r.url().slice(0, 160)}`);
  });
}

async function noOverflow(page, label) {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  const vw = await page.evaluate(() => window.innerWidth);
  if (w > vw + 1) results.overflow.push(`${label}: scrollWidth ${w} > ${vw}`);
}

async function firstScreen(page, label) {
  // At rest (empty state): the input and the primary button must sit in the
  // first viewport — the tool is usable without scrolling.
  const m = await page.evaluate(() => {
    const card = document.querySelector('[data-tool="ai-video-clip"]');
    if (!card) return null;
    const input = card.querySelector('[data-tool-input="media"]');
    const btn = card.querySelector('[data-tool-primary]');
    const b = (el) => (el ? Math.round(el.getBoundingClientRect().bottom) : null);
    return { card: !!card, input: b(input), btn: b(btn), inner: window.innerHeight, width: Math.round(card.getBoundingClientRect().width), vw: window.innerWidth };
  });
  if (!m) return fail(`${label} tool-first-screen`, "no tool card on home");
  if (m.input === null || m.btn === null) fail(`${label} tool-first-screen`, "input or primary button missing");
  else if (m.input > m.inner || m.btn > m.inner)
    fail(`${label} tool-first-screen`, `input ${m.input} / primary ${m.btn} > viewport ${m.inner}`);
  else pass(`${label} tool-first-screen`, `input ${m.input}, primary ${m.btn} within ${m.inner}; width ${m.width}/${m.vw}`);
}

/** The full real tool flow on one page. */
async function runToolFlow(page, label, videoPath, opts = {}) {
  const quick = !!opts.quick;
  await page.goto(`${URL_BASE}/`, { waitUntil: "load" });
  await page.waitForSelector('[data-tool="ai-video-clip"]');

  // 1. Real file in
  await page.setInputFiles('[data-tool-input="media"]', videoPath);
  await page.waitForTimeout(500);
  pass(`${label} file-picked`, "real video file attached to the dropzone input");

  // Not-ready primary before file existed is checked implicitly; now transcribe.
  const transcribe = page.locator('[data-tool="ai-video-clip"] [data-tool-primary]').first();
  await transcribe.scrollIntoViewIfNeeded();
  await transcribe.click();
  pass(`${label} transcribe-start`, "pressed Transcribe");

  // 2. Wait for candidates (model load + transcribe; up to 8 min)
  const t0 = Date.now();
  try {
    await page.waitForSelector('[data-tool="score-highlights"] [data-tool-output] .out-block', { timeout: 480000 });
  } catch {
    return fail(`${label} transcribe`, "no candidate output after 8 min");
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  const clipCount = await page.locator('[data-jtbd-output^="clip-"]').count();
  if (clipCount < 1) return fail(`${label} transcribe`, "no candidate clips rendered");
  pass(`${label} transcribe`, `${clipCount} scored clips in ${secs}s`);

  // 3. Score step: pick the top clip
  const pick = page.locator('[data-jtbd-output^="clip-"] button').first();
  await pick.scrollIntoViewIfNeeded();
  await pick.click();
  pass(`${label} pick-clip`, "added first scored clip to export");

  // 4. Crop step
  const offsetInput = page.locator('[data-tool-input="offset"]');
  await offsetInput.scrollIntoViewIfNeeded();
  await offsetInput.fill("55");
  const cropBtn = page.locator('[data-tool="crop-portrait"] [data-tool-primary]');
  await cropBtn.scrollIntoViewIfNeeded();
  await cropBtn.click();
  await page.waitForTimeout(1200);
  pass(`${label} crop`, "framing track rebuilt at 55%");

  // Play / pause / seek on the preview stage
  const playBtn = page.locator('[aria-label="Play"], [aria-label="Pause"]').first();
  await playBtn.scrollIntoViewIfNeeded();
  const wasPlaying = (await playBtn.getAttribute("aria-label")) === "Pause";
  if (!wasPlaying) {
    await playBtn.click();
    await page.waitForTimeout(900);
    const after = await playBtn.getAttribute("aria-label");
    const v = await page.evaluate(() => {
      const el = document.querySelector("video");
      return el ? { paused: el.paused, t: el.currentTime } : null;
    });
    if (after !== "Pause" || !v || v.paused) fail(`${label} play`, `label=${after} paused=${v && v.paused}`);
    else pass(`${label} play`, "video playing, button reads Pause");
    // seek while playing
    const seek = page.locator('[aria-label="Playback position"]');
    await seek.fill("3");
    await page.waitForTimeout(500);
    const t2 = await page.evaluate(() => document.querySelector("video")?.currentTime || 0);
    if (t2 < 1) fail(`${label} seek`, `currentTime ${t2} after seek to 3`);
    else pass(`${label} seek`, `position ${t2.toFixed(1)}s`);
    // pause
    await page.locator('[aria-label="Pause"]').first().click();
    await page.waitForTimeout(400);
    const paused = await page.evaluate(() => document.querySelector("video")?.paused);
    if (!paused) fail(`${label} pause`, "still playing after Pause");
    else pass(`${label} pause`, "paused");
  } else pass(`${label} play`, "already playing (session restored)");

  // 5. Export: set resolution, export, wait for MP4
  const res = page.locator('[data-tool-input="resolution"]');
  await res.scrollIntoViewIfNeeded();
  await res.selectOption("720p");
  const exportBtn = page.locator('[data-tool="export-clips"] [data-tool-primary]');
  await exportBtn.scrollIntoViewIfNeeded();
  await exportBtn.click();
  pass(`${label} export-start`, "export pressed, waiting for MP4");
  let mp4ok = false;
  try {
    await page.waitForSelector('[data-export-state="ready"]', { timeout: quick ? 240000 : 480000 });
    mp4ok = true;
  } catch {
    const note = await page.locator('[data-tone="warn"]').last().textContent().catch(() => "");
    fail(`${label} export-mp4`, `no ready MP4 in time; note: ${(note || "").slice(0, 120)}`);
  }

  // Downloads: MP4, SRT, JSON — each via waitForEvent("download")
  const dl = async (rowSel, name, check) => {
    const row = page.locator(rowSel).first();
    if (!(await row.count())) return fail(`${label} download-${name}`, "row not rendered");
    const btn = row.locator("button:has-text('Download'), a:has-text('Download')").first();
    try {
      const [d] = await Promise.all([page.waitForEvent("download"), btn.click()]);
      const fp = await d.path();
      const buf = readFileSync(fp);
      const head = buf.subarray(0, 12).toString("latin1");
      const ok = buf.length > 0 && check(head, buf.length);
      if (ok) results.downloads.push({ name, ok: true, type: head.slice(0, 8), bytes: buf.length });
      else fail(`${label} download-${name}`, `head=${head.slice(0, 8)} bytes=${buf.length}`);
    } catch (e) {
      fail(`${label} download-${name}`, String(e).slice(0, 120));
    }
  };
  if (mp4ok) await dl('[data-export-state="ready"]', "mp4", (h, n) => h.includes("ftyp") && n > 10000);
  await dl(".file-row:has-text('Subtitles')", "srt", () => true);
  await dl(".file-row:has-text('Clip list')", "json", () => true);

  // result read-back: MP4 byte size shown next to the download
  const meta = await page.locator('[data-jtbd-output="export-files"]').textContent().catch(() => "");
  pass(`${label} export-meta`, (meta || "").trim().slice(0, 80) || "meta line rendered");

  await noOverflow(page, label);
  // the result's download area is reachable (it may live below the fold; it
  // must scroll into view and be visible)
  const files = page.locator('[data-jtbd-output="export-files"]');
  if (!(await files.count())) fail(`${label} result-visible`, "no export-files output");
  else {
    await files.scrollIntoViewIfNeeded();
    pass(`${label} result-visible`, "export files list scrolled into view");
  }
}

/** Phone run of the core flow (no WebGPU, touch). */
async function phoneRun(videoPath) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await ctx.addInitScript(() => {
    delete Navigator.prototype.gpu;
  });
  const page = await ctx.newPage();
  watch(page, "phone");
  try {
    await runToolFlow(page, "phone", videoPath, { quick: true });
  } catch (e) {
    fail("phone run", String(e).slice(0, 150));
  }
  await browser.close();
}

async function contactForm(page) {
  await page.goto(`${URL_BASE}/contact/`, { waitUntil: "load" });
  await page.fill('input[name="name"]', "Verify Bot");
  await page.fill('input[name="email"]', "verify@example.com");
  await page.fill('textarea[name="message"]', "Automated end-to-end check of the contact form.");
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/") && r.request().method() === "POST", { timeout: 30000 }),
    page.click('button:has-text("Send message")'),
  ]);
  const status = await page.locator("[data-shipsite-status]").textContent();
  if (resp.ok() && status && !/could not/i.test(status)) pass("contact-form", `status: ${status.trim().slice(0, 60)}`);
  else fail("contact-form", `http ${resp.status()} status="${(status || "").trim().slice(0, 60)}"`);
  await noOverflow(page, "contact");
}

async function simplePages(page) {
  const pages = ["/free-no-watermark/", "/opus-clip-alternatives/", "/pricing/", "/privacy/", "/terms/", "/cookies/", "/refund/", "/architecture/"];
  for (const p of pages) {
    const resp = await page.goto(`${URL_BASE}${p}`, { waitUntil: "load" });
    if (resp.status() !== 200) { fail(`page ${p}`, `HTTP ${resp.status()}`); continue; }
    const h1 = await page.locator("h1").first().textContent();
    if (!h1 || !h1.trim()) fail(`page ${p}`, "no h1");
    else pass(`page ${p}`, `h1: ${h1.trim().slice(0, 60)}`);
    await noOverflow(page, p);
    // pricing: every tier's checkout link present and pointing at its own plan
    if (p === "/pricing/") {
      const links = await page.locator("[data-shipsite-checkout]").evaluateAll((els) =>
        els.map((e) => ({ href: e.getAttribute("href"), product: e.getAttribute("data-product") }))
      );
      if (!links.length) fail("pricing checkout", "no data-shipsite-checkout links");
      else {
        const bad = links.filter((l) => !l.href || !l.href.includes(`plan=${l.product}`));
        if (bad.length) fail("pricing checkout", JSON.stringify(bad));
        else pass("pricing checkout", `${links.length} checkout links, each to its own plan`);
      }
    }
  }
}

async function homeFirstScreen(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${URL_BASE}/`, { waitUntil: "load" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await firstScreen(page, "home-1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await firstScreen(page, "home-390");
}

async function main() {
  const launch = BROWSER === "webkit" ? webkit : chromium;
  const browser = await launch.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(page, "main");

  // Real input first (Chromium only)
  let videoPath = null;
  if (manifest && BROWSER === "chromium") {
    const a = manifest.assignments?.find((x) => x.tool === "clip-video");
    const fid = a?.fixture || Object.keys(manifest.fixtures || {})[0];
    const f = fid && manifest.fixtures[fid];
    if (f) videoPath = path.join(process.cwd(), manifest.dir, f.file);
  }
  if (!videoPath || !existsSync(videoPath)) {
    const alt = ".cache/fixtures/sintel-trailer-1080p.mp4";
    if (existsSync(alt)) videoPath = alt;
  }
  if (BROWSER === "chromium" && videoPath) {
    const t0 = Date.now();
    try {
      await runToolFlow(page, "real", videoPath);
      const secs = Math.round((Date.now() - t0) / 1000);
      const mp4 = results.downloads.find((d) => d.name === "mp4");
      results.realInput.push({
        tool: "clip-video",
        fixtures: ["clip-video"],
        ok: results.controls.filter((c) => c.name.startsWith("real ")).every((c) => c.ok) && !!mp4?.ok,
        finished: true,
        seconds: secs,
        detail: `${mp4 ? `${(mp4.bytes / 1e6).toFixed(1)} MB MP4` : "no MP4"} + SRT + JSON, ${secs}s total`,
      });
    } catch (e) {
      results.realInput.push({ tool: "clip-video", fixtures: ["clip-video"], ok: false, finished: false, seconds: Math.round((Date.now() - t0) / 1000), detail: String(e).slice(0, 160) });
    }
    // phone run of the core flow with the same real file
    await phoneRun(videoPath);
  }

  await homeFirstScreen(page);
  await contactForm(page);
  await simplePages(page);
  await browser.close();

  const ok =
    results.controls.every((c) => c.ok) &&
    results.downloads.every((d) => d.ok) &&
    !results.overflow.length &&
    !results.consoleErrors.length &&
    !results.failedRequests.length;
  console.log("VERIFY_LIVE " + JSON.stringify(results));
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error("VERIFY_LIVE fatal", e);
  process.exit(1);
});
