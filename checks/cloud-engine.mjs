// Run from repository root with Node 22+. No account, R2 or network required.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { apiResponse } from "../backend/api.mjs";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0003_cloud_video_jobs.sql", "utf8"));
db.exec(readFileSync("migrations/0005_payment_webhooks.sql","utf8"));
db.exec(readFileSync("migrations/0006_cloud_delivery.sql","utf8"));
const files = new Map();
const env = {
  DB: {
    prepare(sql) {
      const stmt = db.prepare(sql);
      const bound = (...args) => ({first: () => stmt.get(...args), run: () => stmt.run(...args)});
      return { ...bound(), bind: bound };
    },
    batch: queries => queries.map(q => q.run()),
  },
  MEDIA: { head: key => files.get(key), delete: key => files.delete(key) },
  R2_ACCOUNT_ID: "test", R2_ACCESS_KEY_ID: "local", R2_SECRET_ACCESS_KEY: "local",
  MEDIA_BUCKET_NAME: "test-bucket", CLOUD_ENGINE_TOKEN: "fixture",
  GOOGLE_CLIENT_ID: "dev", GOOGLE_CLIENT_SECRET: "local",
};
function session(email) {
  const data = Buffer.from(JSON.stringify({email, exp: Date.now()+60000})).toString("base64url");
  return data + "." + createHmac("sha256","local|dev").update(data).digest("base64url");
}
async function call(path, body, identity="owner", expected=200) {
  const url = new URL("/api/cloud/" + path, "https://example.invalid");
  const req = new Request(url, {
    method: body ? "POST" : "GET",
    headers: identity === "engine" ? {authorization:"Bearer fixture"} :
      {cookie:"shipsite_session=" + (identity === "invalid" ? "invalid" : session(identity))},
    body: JSON.stringify(body),
  });
  const res = await apiResponse(req, env, url);
  const data = await res.json();
  assert.equal(res.status, expected, path+" "+data.error);
  return data;
}
const source = {filename:"example.mp4", durationSeconds:19, sizeBytes:256};
await call("jobs",source,"invalid",401);
await call("jobs",source,"owner",401);
for (const name of ["owner","other"]) db.prepare("INSERT INTO shipsite_entitlements(customer_id,tier,status,updated_at,expires_at) VALUES (?, 'pro-monthly', 'active',datetime('now'),datetime('now','+1 month'))").run(name);
await call("jobs",source,"owner",503);
await call("engine/claim",{},"engine");
const { job } = await call("jobs",source);
const path = "jobs/" + job.id;
assert.equal(job.spec.language,"en");
assert.ok(new URL(job.upload.url).pathname.startsWith("/test-bucket/sources/"));
await call(path,undefined,"other",404);
await call(path+"/ready",{},"other",404);
await call(path+"/ready",{},"owner",409);
const row = db.prepare("SELECT * FROM cloud_video_jobs").get();
files.set(row.source_key, {size:256});
await call(path+"/ready",{});
await call("engine/claim",{},"other",401);
const claims = await Promise.all([1,2].map(() => call("engine/claim",{},"engine")));
assert.equal(claims.filter(c=>c.job).length,1);
const work = claims.find(c=>c.job).job;
assert.equal(work.id,job.id);
await call("engine/heartbeat",{jobId:job.id},"other",401);
await call("engine/heartbeat",{jobId:job.id},"engine");
assert.ok(work.source.url && work.output.put_url);
const done = {jobId:work.id,ok:true,outputSizeBytes:120};
await call("engine/complete",done,"engine",409);
files.set(row.output_key,{size:120});
await call("engine/complete",done,"engine");
await call("engine/complete",done,"engine",409);
assert.equal(db.prepare("SELECT count(*) AS n FROM cloud_minutes_ledger").get().n,1);
await call(path,undefined,"other",404);
assert.equal((await call(path)).job.download.size_bytes,120);
console.log("PASS signed identity, owner isolation, upload checks, atomic claim, output verification, single ledger entry, download");
// 30 minutes left. A failed reservation frees its minutes. The ledger stays intact.
db.prepare("INSERT INTO cloud_minutes_ledger(job_id,owner_email,minutes) VALUES ('prior','owner',269)").run();
const hour={...source,durationSeconds:3600};
const denied=await call("jobs",hour,"owner",409);
assert.deepEqual([denied.remaining,denied.required,denied.shortfall],[30,60,30]);
const half={...source,durationSeconds:1800};
const pending=await call("jobs",half);
await call("jobs",source,"owner",409);
db.prepare("UPDATE cloud_video_jobs SET created_at=datetime('now','-25 hours') WHERE id=?").run(pending.job.id);
await call("jobs/"+pending.job.id+"/ready",{},"owner",410);
const retry=await call("jobs",half);
db.prepare("UPDATE cloud_video_jobs SET status='processing' WHERE id=?").run(retry.job.id);
await call("engine/complete",{jobId:retry.job.id,ok:false},"engine");
await call("jobs",half);
await call("jobs",hour,"other");
assert.equal(db.prepare("SELECT sum(minutes) AS n FROM cloud_minutes_ledger").get().n,270);
console.log("PASS quota, pending uploads, expiry, release and isolation");
db.prepare("UPDATE shipsite_entitlements SET expires_at=datetime('now','-1 hour') WHERE customer_id='owner'").run();
assert.equal((await call("available")).available,false);
await call("jobs",source,"owner",401);
assert.equal((await call("available",undefined,"other")).remaining,240);
console.log("PASS expired entitlement locked and monthly balance includes reservations");

// An R2 binding alone supports authenticated part uploads. No second key pair is required.
delete env.R2_ACCESS_KEY_ID;
const uploads=[];
env.MEDIA.createMultipartUpload=async()=>({uploadId:"upload"});
env.MEDIA.resumeMultipartUpload=(key,uploadId)=>({
  async uploadPart(n,body) {
    assert.equal(uploadId,"upload");
    uploads.push((await new Response(body).arrayBuffer()).byteLength);
    return {partNumber:n,etag:"part-"+n};
  },
  async complete(parts) {
    assert.equal(parts.length,2);
    files.set(key,{size:uploads.reduce((a,b)=>a+b,0)});
  }
});
const big=await call("jobs",{...source,sizeBytes:16*1024**2+11},"other");
const parts=[];
async function put(n,size,user,expect) {
  const url=new URL(big.job.upload.url+"?part="+n,"https://example.invalid");
  const req=new Request(url,{method:"PUT",headers:{cookie:"shipsite_session="+session(user),"content-length":String(size)},body:new Uint8Array(size)});
  const reply=await apiResponse(req,env,url);
  assert.equal(reply.status,expect);
  return reply.json();
}
db.prepare("UPDATE shipsite_entitlements SET expires_at=datetime('now','+1 hour') WHERE customer_id='owner'").run();
await put(2,11,"owner",404);
await put(2,12,"other",400);
parts.push(await put(1,big.job.upload.part_bytes,"other",200));
const ready="jobs/"+big.job.id+"/ready";
await call(ready,{parts},"other",400);
parts.push(await put(2,11,"other",200));
await call(ready,{parts},"other");
const task=await call("engine/claim",{},"engine");
const bad=new URL(task.job.source.url);
bad.searchParams.set("key","other");
assert.equal((await apiResponse(new Request(bad),env,bad)).status,403);
db.prepare("UPDATE cloud_video_jobs SET updated_at=datetime('now','-15 minutes') WHERE id=?").run(big.job.id);
await call("engine/claim",{},"engine");
assert.equal((await call("jobs/"+big.job.id,undefined,"other")).job.status,"failed");
console.log("PASS native multipart, part ownership, signed links, interrupted engine recovery");
