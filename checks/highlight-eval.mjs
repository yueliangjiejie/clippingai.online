// Node 22.15+ and Chrome. Use the private FOSDEM selection manifest, never upload it.
import {chromium} from "playwright";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import assert from "node:assert/strict";

const {order}=JSON.parse(readFileSync(process.argv[2],"utf8"));
const cases=[
  ["Examples of personally identifiable information",199.12],
  ["Company privacy policies and compliance audits",597.92],
  ["Censorship and surveillance on social networks",794.34],
  ["The right to erase data from storage",459.4],
  ["How does technology change what lawmakers should do?",1134.88],
  ["Who has power, the platform or its users?",862.8],
];
for (const [,start] of cases) assert.ok(order.some(c=>c.start===start));
const source=stripTypeScriptTypes(readFileSync("lib/semantic-rank.ts","utf8"));
const browser=await chromium.launchPersistentContext(process.env.CLIP_PROFILE || "",{channel:"chrome",headless:true});
try {
  const page=await browser.newPage();
  await page.route("**/*",r=>{
    const u=new URL(r.request().url());
    return ["GET","HEAD","OPTIONS"].includes(r.request().method()) &&
      /^(127\.0\.0\.1|cdn\.jsdelivr\.net|(.+\.)?huggingface\.co|(.+\.)?hf\.co)$/.test(u.hostname)
      ? r.continue() : r.abort();
  });
  await page.goto("http://127.0.0.1:8794/");
  const results=await page.evaluate(async ({order,cases,source})=>{
    const {rankByMeaning}=await import(URL.createObjectURL(new Blob([source],{type:"text/javascript"})));
    const rows=[];
    for (const [topic,start] of cases) {
      const ranked=await rankByMeaning(order,topic);
      rows.push({topic,baseline:order.findIndex(c=>c.start===start)+1,rank:ranked.findIndex(c=>c.start===start)+1});
    }
    return rows;
  },{order,cases,source});
  console.table(results);
  for (const field of ["baseline","rank"]) {
    console.log(field,"hit@3",results.filter(r=>r[field]<=3).length,"/",cases.length,
      "MRR",(results.reduce((n,r)=>n+1/r[field],0)/cases.length).toFixed(3));
  }
  assert.ok(results.every(r=>r.rank>0));
  assert.ok(results.filter(r=>r.rank<=3).length>=5,"expected at least five reference moments in the top three");
} finally {await browser.close();}
