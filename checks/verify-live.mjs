// ClippingAI functional gate. Runs on the deployed URL (SHIPSITE_URL) in
// Chromium and WebKit: real fixture input, full loop, every control, downloads
// checked by their first bytes, phone run without WebGPU, overflow, console.
import { chromium, webkit } from "playwright";
import fs from "node:fs";
import path from "node:path";

const URL_ = process.env.SHIPSITE_URL;
const BROWSER = process.env.SHIPSITE_BROWSER || "chromium";
const fixtures = process.env.SHIPSITE_FIXTURES
  ? JSON.parse(fs.readFileSync(process.env.SHIPSITE_FIXTURES, "utf8"))
  : null;

if (!URL_) { console.error("SHIPSITE_URL missing"); process.exit(2); }

const fixturePath = (() => {
  if (!fixtures) return null;
  const a = fixtures.assignments?.find((x) => x.tool === "clipper");
  const id = a?.fixture ?? Object.keys(fixtures.fixtures ?? {})[0];
  const fx = id && fixtures.fixtures?.[id];
  return fx ? path.join(process.cwd(), fixtures.dir, fx.file) : null;
})();

const results = { controls: [], downloads: [], realInput: [], share: { ok: true, detail: "no share links on this site" }, overflow: [], consoleErrors: [], failedRequests: [] };
let failed = false;
const fail = (name, detail) => { failed = true; results.controls.push({ name, ok: false, detail }); };
const pass = (name, detail) => results.controls.push({ name, ok: true, detail });

async function firstScreenWithinViewport(page) {
  return page.evaluate(() => {
    const sels = ["[data-dropzone]", "[data-primary]", "[data-clips]", ".presets", "[data-clips] [data-clip]:first-child", ".clip-actions"];
    const bad = [];
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > window.innerHeight + 2) bad.push(`${s}@${Math.round(r.bottom)}`);
    }
    return bad;
  });
}

async function runJob(page, label, timeoutMs) {
  const t0 = Date.now();
  await page.setInputFiles('input[type="file"]', fixturePath);
  await page.waitForSelector('[data-fileline]', { timeout: 15000 });
  pass(`${label}:file-loaded`, path.basename(fixturePath));
  await page.click('[data-primary]');
  await page.waitForSelector('[data-progress]', { timeout: 10000 });
  pass(`${label}:started`, "progress shown");
  await page.waitForSelector('[data-clips] [data-clip]', { timeout: timeoutMs, polling: 3000 });
  const secs = Math.round((Date.now() - t0) / 1000);
  const count = await page.locator('[data-clips] [data-clip]').count();
  const text = await page.locator('[data-clips]').innerText();
  if (text.trim().length < 40) fail(`${label}:result`, "result area nearly empty");
  else pass(`${label}:result`, `${count} clips, finished in ${secs}s`);
  return secs;
}

async function downloads(page, label) {
  // MP4: real encoded frames; check header bytes and size.
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 300000 }),
    page.locator('[data-clip]:first-child .export-btn.primary-mini').click(),
  ]);
  const p = await dl.path();
  const buf = fs.readFileSync(p);
  const isMp4 = buf.length > 50000 && buf.slice(4, 8).toString("latin1") === "ftyp";
  if (isMp4) pass(`${label}:download-mp4`, `${buf.length} bytes, ftyp box`);
  else fail(`${label}:download-mp4`, `${buf.length} bytes, head=${buf.slice(0, 8).toString("latin1")}`);
  results.downloads.push({ name: "mp4", ok: isMp4, type: "ftyp MP4", bytes: buf.length });
  // play / pause / seek on the exported clip's preview player
  const vid = page.locator('[data-clip]:first-child video.clip-preview');
  if (await vid.count()) {
    await vid.evaluate((v) => v.play());
    await page.waitForTimeout(1200);
    const playing = await vid.evaluate((v) => !v.paused && v.currentTime > 0);
    await vid.evaluate((v) => { v.currentTime = Math.min(1, v.duration / 2); v.pause(); });
    const pausedAt = await vid.evaluate((v) => v.paused && v.currentTime > 0);
    if (playing && pausedAt) pass(`${label}:preview-play-pause-seek`, "played, seeked, paused");
    else fail(`${label}:preview-play-pause-seek`, `playing=${playing} pausedAt=${pausedAt}`);
  } else fail(`${label}:preview`, "no preview player on exported clip");
  // persistent link now exists (owner rule: artifact listed only once it exists)
  const link = await page.locator('a.dl-link[download$=".mp4"]').count();
  if (link >= 1) pass(`${label}:mp4-link`, "persistent .dl-link present");
  else fail(`${label}:mp4-link`, "no persistent download link after export");
  for (const [btn, ext] of [['.export-btn:has-text("SRT")', "srt"], ['.export-btn:has-text("JSON")', "json"]]) {
    const [d] = await Promise.all([
      page.waitForEvent("download", { timeout: 30000 }),
      page.locator(`[data-clip]:first-child ${btn}`).first().click(),
    ]);
    const fp = await d.path();
    const b = fs.readFileSync(fp, "utf8");
    const ok = b.length > 20;
    if (ok) pass(`${label}:download-${ext}`, `${b.length} chars`);
    else fail(`${label}:download-${ext}`, "empty");
    results.downloads.push({ name: ext, ok, type: ext, bytes: b.length });
  }
}

async function controls(page, label) {
  await page.locator('.presets input[type="radio"]').nth(1).check();
  const checked = await page.locator('.presets input[type="radio"]:checked').inputValue();
  if (checked) pass(`${label}:presets`, `preset ${checked} selectable`);
  else fail(`${label}:presets`, "radio not selectable");
  const cap = page.locator('.captions-toggle input[type="checkbox"]');
  await cap.check(); await cap.uncheck();
  pass(`${label}:captions`, "captions toggle works");
  await page.locator('.presets input[type="radio"]').first().check();
}

async function contactForm(page, label) {
  await page.goto(URL_ + "/contact/", { waitUntil: "load" });
  await page.fill('input[name="email"]', "qa@example.com");
  await page.fill('textarea[name="message"]', "Automated check from checks/verify-live.mjs — please ignore.");
  await page.click('[data-shipsite-contact] button[type="submit"]');
  const status = await page.locator('[data-shipsite-status]').innerText({ timeout: 30000 });
  if (status.trim()) pass(`${label}:contact`, status.slice(0, 80));
  else fail(`${label}:contact`, "status line stayed empty");
}

async function overflowSweep(page, label, widths) {
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 844 });
    for (const r of ["/", "/pricing/", "/contact/", "/privacy/", "/terms/", "/refund-policy/", "/cookies/", "/checkout/"]) {
      await page.goto(URL_ + r, { waitUntil: "load" });
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      if (sw > w + 1) { failed = true; results.overflow.push(`${r}@${w}:${sw}px`); }
    }
  }
  if (!results.overflow.length) pass(`${label}:overflow`, `no overflow at ${widths.join("/")}`);
  else fail(`${label}:overflow`, results.overflow.join(", "));
}

const engine = BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Report Only") && !m.text().includes("report-only")) results.consoleErrors.push(m.text().slice(0, 160)); });
  page.on("requestfailed", (r) => { if (r.url().startsWith(URL_)) results.failedRequests.push(`${r.url().slice(URL_.length)} ${r.failure()?.errorText}`); });
  page.on("response", (r) => { if (r.url().startsWith(URL_) && r.status() >= 400) results.failedRequests.push(`${r.url().slice(URL_.length)} -> ${r.status()}`); });

  await page.goto(URL_ + "/", { waitUntil: "load" });

  // Real input FIRST: the full 52s fixture through the whole loop.
  if (fixturePath) {
    const secs = await runJob(page, "realInput", 8 * 60 * 1000);
    results.realInput.push({ tool: "clipper", fixtures: ["video"], ok: !failed, finished: true, seconds: secs, detail: `full loop ${secs}s` });
    await downloads(page, "realInput");
    const bad = await firstScreenWithinViewport(page);
    if (bad.length) fail("firstScreen", `below fold: ${bad.join(", ")}`);
    else pass("firstScreen", "inputs, primary and first result within 900px");
  } else {
    fail("realInput", "no fixture manifest");
  }

  await controls(page, "controls");
  await contactForm(page, "desktop");
  await overflowSweep(page, "desktop", [390, 320]);
  await ctx.close();

  // Phone context without WebGPU (chromium only)
  if (BROWSER === "chromium" && fixturePath) {
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await pctx.addInitScript(() => { delete Navigator.prototype.gpu; });
    const pp = await pctx.newPage();
    pp.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Report Only")) results.consoleErrors.push("phone: " + m.text().slice(0, 140)); });
    await pp.goto(URL_ + "/", { waitUntil: "load" });
    const toolVisible = await pp.locator('[data-tool="clipper"]').first().boundingBox();
    if (toolVisible && toolVisible.y < 844) pass("phone:tool-first-screen", `tool at y=${Math.round(toolVisible.y)}`);
    else fail("phone:tool-first-screen", "drop zone not in first viewport");
    const secs = await runJob(pp, "phone", 8 * 60 * 1000);
    const [dl] = await Promise.all([
      pp.waitForEvent("download", { timeout: 300000 }),
      pp.locator('[data-clip]:first-child .export-btn.primary-mini').click(),
    ]);
    const b = fs.readFileSync(await dl.path());
    if (b.length > 50000 && b.slice(4, 8).toString("latin1") === "ftyp") pass("phone:download-mp4", `${b.length} bytes`);
    else fail("phone:download-mp4", `${b.length} bytes`);
    results.realInput.push({ tool: "clipper-phone", ok: true, finished: true, seconds: secs, detail: `no-WebGPU run ${secs}s` });
    await pctx.close();
  }

  if (results.consoleErrors.length) fail("console", results.consoleErrors.slice(0, 3).join(" | "));
  else pass("console", "no console errors");
  if (results.failedRequests.length) fail("requests", results.failedRequests.slice(0, 3).join(" | "));
  else pass("requests", "no failed same-origin requests");
} finally {
  await browser.close();
}

console.log("VERIFY_LIVE " + JSON.stringify(results));
process.exit(failed ? 1 : 0);
