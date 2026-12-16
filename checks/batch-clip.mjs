// Deterministic offline export regression. Uses a transcription fixture;
// Whisper and the API are tested separately from the browser muxer.
import {chromium} from "playwright";
import {unzipSync, strFromU8} from "fflate";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from "node:fs";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";

const browser = await chromium.launch({channel: process.env.CLIP_BROWSER_CHANNEL || undefined});
const temp = mkdtempSync(join(tmpdir(), "clip-qa-"));
try {
  const page = await browser.newPage(process.env.CLIP_MOBILE ? {
    viewport: {width:390, height:844}, isMobile:true, hasTouch:true,
  } : {});
  page.on("pageerror", error => console.error(error.message));
  page.on("console", msg => { if (msg.text().includes("export-failed")) console.error(msg.text()); });
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  const hydrated = page.waitForResponse(r => r.url().endsWith("/api/cloud/available"));
  await page.goto("http://127.0.0.1:8794/", {waitUntil:"domcontentloaded"});
  await hydrated;
  await page.setInputFiles("#bench-media", process.argv[2]);
  await page.locator(".drop-file").waitFor({state:"attached"});
  await page.locator(".btn-paste").click();
  const sentences = ["How do you make a short clip from one long video?",
    "Start by choosing just one idea to share with your viewers.",
    "Read the captions and listen to the speaker before you export.",
    "The final step is to check the sound and picture together."];
  await page.locator("#bench-transcript").fill([...sentences, ...sentences, ...sentences].join("\n"));
  await page.locator('[data-tool="score-highlights"] [data-jtbd-action="start"]').click();
  const options = page.getByRole("checkbox", {name:"Include in ZIP"});
  await options.first().waitFor();
  if (process.env.CLIP_MOBILE) {
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= document.documentElement.clientWidth));
  }
  assert.equal(await page.locator("#bench-layout").inputValue(),"original");
  const n = Math.min(2, await options.count());
  assert.equal(n, 2);
  for (let i=0; i<n; i++) await options.nth(i).check();
  const pending = page.waitForEvent("download", {timeout:120000});
  await page.getByRole("button", {name:/Download selected/}).click();
  const files = unzipSync(readFileSync(await (await pending).path()));
  for (let i=1;i<=n;i++) {
    const name = "clip-0"+i;
    assert.match(strFromU8(files[name+".srt"]), /^1\n00:00:00,000 -->/);
    const mp4 = files[name+".mp4"];
    const file = join(temp, name+".mp4");
    writeFileSync(file, mp4);
    const streams = JSON.parse(execFileSync("ffprobe", ["-v","error","-show_entries","stream=codec_type,duration,width,height","-of","json",file])).streams;
    assert.equal(streams.length, 2);
    assert.deepEqual(streams.map(s=>s.codec_type).sort(), ["audio","video"]);
    const video = streams.find(s=>s.codec_type === "video");
    const src=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=width,height","-of","json",process.argv[2]])).streams[0];
    assert.ok(Math.abs(video.width/video.height-src.width/src.height)<.003);
    assert.ok(+video.duration >= 11.9);
    assert.ok(Math.abs(+streams[0].duration - +streams[1].duration) < 0.1);
    console.log(name, mp4.length, streams);
  }
} finally {
  rmSync(temp, {recursive:true});
  await browser.close();
}
