// Usage: node checks/long-review.mjs <20+ minute English talk> <private output folder>
// CLIP_PROJECT_TEST=1 also accepts a 90+ second talk. Use CLIP_MOBILE=1 for touch emulation.
// No upload, pasted text, mock model or injected timestamps.
import {execFileSync} from "node:child_process";
import {chromium} from "playwright";
import {unzipSync} from "fflate";
import {mkdirSync, writeFileSync, readFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";

const [, ,video,folder]=process.argv;
const projects=process.env.CLIP_PROJECT_TEST==="1";
const count=projects?2:3;
const live = process.env.CLIP_LIVE_VERSION;
const browser = await chromium.launchPersistentContext(process.env.CLIP_PROFILE || "",{
  ...(process.env.CLIP_MOBILE ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true} : {}),
  channel:process.env.CLIP_BROWSER_CHANNEL || undefined, headless:true
});
mkdirSync(folder,{recursive:true});
try {
  let page = await browser.newPage();
  const errors=[];
  browser.on("page",p=>p.on("pageerror",e=>errors.push(e.message)));
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",msg=>{if(/Face analysis|export-failed|wasm|invalid/i.test(msg.text())) console.error(msg.text())});
  await browser.route("**/*",route=>{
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
  const analyze=page.locator('[data-tool="ai-video-clip"] [data-tool-primary]').first();
  await analyze.click();
  await page.locator('[data-tool="ai-video-clip"][data-state="done"], [data-tool="ai-video-clip"][data-state="error"]').waitFor({timeout:1200000});
  const picks=page.locator(".clip-list");
  console.log("UI",await page.locator('[data-tone="warn"],[role="alert"]').allTextContents());
  await picks.waitFor();
  async function download(button) {
    const pending=page.waitForEvent("download",{timeout:240000});
    await button.click();
    const file=await pending;
    const data=readFileSync(await file.path());
    await file.delete();
    return data;
  }
  const manifest=async()=>JSON.parse(await download(page.locator('a[download$=".json"]')));
  const original=await manifest();
  assert.ok(original.durationSeconds>=(projects?90:1200) && original.wordTimestamps>(projects?40:500) && original.order.length>=count);
  console.log(original.durationSeconds,original.wordTimestamps,original.order.slice(0,3).map(c=>[c.start,c.end,c.text.slice(0,55)]));
  writeFileSync(join(folder,"selection.json"),JSON.stringify(original,null,2));
  const button=name=>page.getByRole("button",{name,exact:true}).first();
  await button("Preview & trim").click();
  await button("Play on loop").click();
  await button("Pause preview").waitFor();
  await page.waitForFunction(start=>document.querySelector(".clip-editor video").currentTime>start+.2,original.order[0].start);
  await button("Pause preview").click();
  await button("end earlier").click();
  const edited=await manifest();
  assert.ok(Math.abs(edited.order[0].end-original.order[0].end+.5)<.02);
  assert.deepEqual(edited.order.slice(1),original.order.slice(1));
  await button("Reset trim").click();
  const term=original.order[0].text.match(/[A-Za-z]{4,}/)[0];
  await page.getByLabel("Find term").fill(term);
  await page.getByLabel("Replacement").fill("QAcheck");
  await button("Replace all").click();
  assert.ok((await manifest()).order[0].text.includes("QAcheck"));
  if (projects) {
    await button("end earlier").click();
    await page.locator("#bench-layout").selectOption("speaker");
    await page.locator('[data-framing="speaker"]').waitFor({timeout:180000});
    const frames=(await manifest()).crop.keyframes;
    assert.ok(frames.length>20);
    console.log("tracking samples / pairs / speaker",frames.length,frames.filter(f=>f.pair).length,frames.filter(f=>f.speaker!==undefined).length);
    const pairIndex=original.order.findIndex(c=>frames.some(f=>f.pair && f.time>=c.start && f.time<c.end));
    if (pairIndex>=0) {
      if (pairIndex!==0) await page.locator(".clip-list .clip").nth(pairIndex).getByText("Preview & trim").click();
      const focus=page.getByLabel("Two-person focus");
      await focus.selectOption("right");
      assert.equal((await manifest()).order[pairIndex].pairFocus,"right");
      const row=page.locator(".clip-list .clip").nth(pairIndex);
      const sample=frames.find(f=>f.pair && f.time>=original.order[pairIndex].start && f.time<original.order[pairIndex].end);
      const stamp=(sample.time-original.order[pairIndex].start+.07).toFixed(3);
      const crops=[];
      for (const side of ["right","left"]) {
        await focus.selectOption(side);
        const path=join(folder,side+".mp4");
        writeFileSync(path,await download(row.getByRole("button",{name:/Export this clip|Selected/})));
        const image=execFileSync("ffmpeg",["-v","error","-ss",stamp,"-i",path,"-frames:v","1","-vf","scale=126:224","-f","image2pipe","-vcodec","mjpeg","-"]);
        assert.ok(image.length>0);
        crops.push(image);
        writeFileSync(join(folder,side+".jpg"),image);
        await row.getByText("Preview & trim").click();
      }
      assert.ok(!crops[0].equals(crops[1]));
      await focus.selectOption("");
      if (pairIndex!==0) await page.locator(".clip-list .clip").first().getByText("Preview & trim").click();
    }
    await page.locator("#bench-layout").selectOption("original");
    await button("Studio").click();
    await page.getByLabel("Brand text").fill("Field Notes");
    await page.getByLabel("Topic",{exact:true}).fill("business");
    await button("Rank by meaning").click();
    await button("Restore score order").click({timeout:120000});
    await page.locator("summary").filter({hasText:"Local projects"}).click();
    await page.getByLabel("Project name").fill("Review");
    await button("Save project").click();
    await page.getByText("Saved on this device.").waitFor();
    const before=await manifest();
    assert.equal(before.brand.look,"Studio");
    assert.equal(before.brand.name,"Field Notes");
    assert.equal(before.order[0].end,edited.order[0].end);
    await page.close();
    page=await browser.newPage();
    await page.setViewportSize({width:390,height:844});
    await page.goto(res.url(),{waitUntil:"domcontentloaded"});
    await page.locator("summary").filter({hasText:"Local projects"}).click();
    await button("Open").click();
    await page.setInputFiles("#bench-media",video);
    await page.locator(".drop-file").waitFor({state:"attached"});
    const after=await manifest();
    assert.deepEqual(after.order,before.order);
    assert.deepEqual(after.brand,before.brand);
    await page.getByLabel("Project name").fill("Renamed");
    await button("Rename").click();
    await page.getByText(/Renamed ·/).waitFor();
    page.once("dialog",d=>d.accept());
    await button("Delete").click();
    await page.getByText("Deleted.",{exact:true}).waitFor();
    await button("Preview & trim").click();
    await button("Reset trim").click();
    console.log("PASS brand, semantic, close/reopen, rename/delete, trim and caption recovery");
  }
  await page.getByLabel("Find term").fill("QAcheck");
  await page.getByLabel("Replacement").fill(term);
  await button("Replace all").click();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if (!process.env.CLIP_MOBILE) await page.setViewportSize({width:1280,height:900});
  await page.locator("#bench-resolution").selectOption("1080p");
  const options=page.getByRole("checkbox",{name:"Include in ZIP"});
  for(let i=0;i<count;i++) await options.nth(i).check();
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator(".clip-list").waitFor();
  await page.setInputFiles("#bench-media",video);
  await options.first().waitFor();
  assert.equal(await options.nth(count-1).isChecked(),true);
  const saved=await manifest();
  assert.equal(saved.resolution,"1080p");
  assert.deepEqual(saved.order.map(c=>[c.start,c.end]),original.order.map(c=>[c.start,c.end]));
  const files=unzipSync(await download(page.getByRole("button",{name:/Download selected/})));
  assert.equal(Object.keys(files).length,count*2);
  for (let i=0;i<count;i++) {
    const name="clip-0"+(i+1),path=join(folder,name+".mp4");
    const srt=new TextDecoder().decode(files[name+".srt"]);
    assert.ok(srt.includes("-->") && !srt.includes("QAcheck"));
    writeFileSync(path,files[name+".mp4"]);
    writeFileSync(join(folder,name+".srt"),srt);
    const {streams}=JSON.parse(execFileSync("ffprobe",["-v","error","-show_entries","stream=codec_type,duration,width,height","-of","json",path]));
    const v=streams.find(s=>s.codec_type==="video"),a=streams.find(s=>s.codec_type==="audio");
    assert.ok(v && a && Math.min(v.width,v.height)===1080);
    assert.ok(Math.abs(+v.duration-a.duration)<.1);
    assert.ok(Math.abs(+v.duration-(saved.order[i].end-saved.order[i].start))<.15);
    console.log(name,v.width,v.height,v.duration,a.duration);
  }
  await page.goto(new URL("/pricing/",res.url()).href);
  const sales=await (await page.request.get(new URL("/api/pay/plan",res.url()).href)).json();
  const monthly=(sales.available_tiers || []).filter(id=>id.endsWith("-monthly"));
  for (const id of monthly) await page.locator('a[href="/api/pay/checkout?tier='+id+'"]').waitFor();
  assert.equal(await page.locator('a[href*="/api/pay/checkout"]').count(),monthly.length);
  assert.equal(sales.sales_open,sales.available_tiers.length>0);
  assert.deepEqual(errors,[]);
  console.log("PASS");
} finally { await browser.close(); }
