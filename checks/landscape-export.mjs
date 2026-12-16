// Usage: node checks/landscape-export.mjs <16:9 English multi-shot conversation> <private output folder>
// Runs the actual browser transcription, then exports every pick in both layouts.
import {chromium} from "playwright";
import {unzipSync} from "fflate";
import {mkdirSync, readFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";

const [, ,video,folder]=process.argv;
const live = process.env.CLIP_LIVE_VERSION;
const browser = await chromium.launch({channel:process.env.CLIP_BROWSER_CHANNEL || undefined});
mkdirSync(folder,{recursive:true});
try {
  const page = await browser.newPage(process.env.CLIP_MOBILE ? {
    viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
  } : {});
  page.on("pageerror",e=>console.error(e.message));
  page.on("console",msg=>{if(/Face analysis|export-failed|wasm|invalid/i.test(msg.text())) console.error(msg.text())});
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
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
  const button=page.locator('[data-tool="ai-video-clip"] [data-tool-primary]').first();
  await button.click();
  await page.locator('[data-tool="ai-video-clip"][data-state="done"], [data-tool="ai-video-clip"][data-state="error"]').waitFor({timeout:360000});
  const picks=page.locator(".clip-list");
  console.log("UI",await page.locator('[data-tone="warn"],[role="alert"]').allTextContents());
  await picks.screenshot({path:join(folder,"selection.png"),timeout:6000});
  async function save(button,name) {
    const pending=page.waitForEvent("download",{timeout:210000});
    await button.click();
    const file=await pending;
    await file.saveAs(join(folder,name));
    console.log("saved",name, new Date());
  }
  await save(page.locator('a[download$=".json"]'),"clip-01.json");
  const options=page.getByRole("checkbox",{name:"Include in ZIP"});
  const n=await options.count();
  console.log("candidates", n);
  assert.ok(n>0);
  for(let i=0;i<n;i++) await options.nth(i).check();
  await save(page.getByRole('button',{name:/Download selected/}),"clippingai.zip");
  console.log(Object.keys(unzipSync(readFileSync(join(folder,"clippingai.zip")))));
  const a=JSON.parse(readFileSync(join(folder,"clip-01.json")));
  console.log(a.dimensions,a.order.map(o=>[o.start,o.end]));
  assert.deepEqual(a.dimensions,[1280,720]);
  assert.ok(a.transcript && n>1);
  await page.locator("#bench-layout").selectOption("smart");
  await page.locator('[data-framing="smart"]').waitFor({timeout:160000});
  await save(page.locator('a[download$=".json"]'),"smart.json");
  const b=JSON.parse(readFileSync(join(folder,"smart.json")));
  console.log("modes",Object.fromEntries(["face","fit","group"].map(m=>[m,b.crop.keyframes.filter(k=>k.mode===m).length])));
  assert.ok(b.crop.keyframes.some(k=>k.mode==="face"));
  assert.ok(b.crop.keyframes.some(k=>k.mode==="group"));
  assert.deepEqual(b.dimensions,[720,1280]);
  assert.deepEqual(a.order,b.order);
  await save(page.getByRole('button',{name:/Download selected/}),"smart.zip");
  for (const name of ["smart.zip","clippingai.zip"]) {
    const files=unzipSync(readFileSync(join(folder,name)));
    for(let i=1;i<=n;i++) {
      const base="clip-"+String(i).padStart(2,"0");
      assert.ok(files[base+".mp4"].length && files[base+".srt"].length);
    }
  }
  await save(page.getByRole("button",{name:"Export this clip"}).first(),"single.mp4");
  await page.locator("video.clip-result").evaluate(async v=>{await v.play();v.pause()});
  await page.locator('video.clip-result').screenshot({path:join(folder,'preview.png')});
  console.log('PASS');
} finally { await browser.close(); }
