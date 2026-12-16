// Input: a music-only vertical clip or a silent motion clip and an output directory.
// Never writes media to the site. The first ranked clip is exported without editing.
import {chromium} from "playwright";
import {unzipSync} from "fflate";
import {mkdirSync, readFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";

const [, ,video,folder]=process.argv;
const live = process.env.CLIP_LIVE_VERSION;
const silent = !!process.env.CLIP_SILENT;
const browser = await chromium.launch({channel:process.env.CLIP_BROWSER_CHANNEL || undefined});
mkdirSync(folder,{recursive:true});
try {
  const page = await browser.newPage(process.env.CLIP_MOBILE ? {
    viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
  } : {});
  page.on("pageerror",e=>console.error(e.message));
  page.on("console",msg=>{if(msg.text().includes("export-failed")) console.error(msg.text())});
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if (process.env.CLIP_STALL && url.hostname==="cdn.jsdelivr.net") return;
    const allowed=/^(127\.0\.0\.1|clippingai\.online|cdn\.jsdelivr\.net|(.+\.)?huggingface\.co|(.+\.)?hf\.co)$/.test(url.hostname);
    return (allowed || url.protocol==="blob:") && ["GET","HEAD","OPTIONS"].includes(route.request().method())
      ? route.continue() : route.abort();
  });
  const ready=page.waitForResponse(r=>r.url().endsWith("/api/cloud/available"));
  const res=await page.goto(live?"https://clippingai.online/":"http://127.0.0.1:8794/", {waitUntil:"domcontentloaded"});
  if(live) assert.equal(res.headers()["x-shipsite-worker-version"],live);
  await ready;
  await page.setInputFiles("#bench-media",video);
  await page.locator(".drop-file").waitFor({state:"attached"});
  const button=process.env.CLIP_DIRECT ? page.getByRole("button",{name:/Find motion highlights/})
    : page.locator('[data-tool="ai-video-clip"] [data-tool-primary]').first();
  await button.click();
  await page.locator('[data-tool="ai-video-clip"][data-state="done"], [data-tool="ai-video-clip"][data-state="error"]').waitFor({timeout:160000});
  if (process.env.CLIP_STALL) assert.ok(await page.getByText(/Speech recognition unavailable/).count());
  const picks=page.locator(".clip-list");
  console.log("UI",await picks.allInnerTexts(),await page.locator('[data-tone="warn"],[role="alert"]').allTextContents());
  await picks.screenshot({path:join(folder,"selection.png"),timeout:6000});
  assert.equal(await page.locator('a[download$=".srt"]').count(),0);
  if(process.env.CLIP_MOBILE) assert.ok(await page.evaluate(()=>document.body.scrollWidth<=document.documentElement.clientWidth));
  async function save(btn,name) {
    const pending=page.waitForEvent("download",{timeout:60000});
    await btn.click();
    await (await pending).saveAs(join(folder,name));
  }
  await save(page.locator('a[download$=".json"]'),"clip-01.json");
  const manifest=JSON.parse(readFileSync(join(folder,"clip-01.json")));
  const best=manifest.order[0];
  console.log(best);
  assert.ok(best.visual.activity>0 && best.end-best.start<manifest.durationSeconds);
  assert.equal(best.visual.silent,silent);
  if(!silent) assert.ok(best.visual.bpm);
  assert.equal(manifest.transcript,null);
  await save(page.locator('.out-block[data-capability="export-clips"] button').last(),"clip-01.mp4");
  const preview=page.locator("video.clip-result");
  await preview.waitFor();
  await preview.evaluate(async v=>{await v.play(); v.pause();});
  await preview.screenshot({path:join(folder,"preview.png")});
  const stream=JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-of","json",join(folder,"clip-01.mp4")])).streams;
  const v=stream.find(s=>s.codec_type==="video"), a=stream.find(s=>s.codec_type==="audio");
  assert.ok(manifest.layout==="original" && v.width===manifest.dimensions[0] && v.height===manifest.dimensions[1] && Math.abs(+v.duration-(best.end-best.start))<0.08);
  assert.ok(silent ? !a : a && Math.abs(+v.duration - +a.duration)<0.08);
  console.log("MP4",v.width,v.height,v.duration,a?.codec_name,a?.duration);
  await page.getByRole("checkbox",{name:"Include in ZIP"}).first().check();
  await save(page.getByRole("button",{name:/Download selected/}),"clippingai.zip");
  assert.deepEqual(Object.keys(unzipSync(readFileSync(join(folder,"clippingai.zip")))),["clip-01.mp4"]);
  console.log("PASS");
} finally {
  await browser.close();
}
