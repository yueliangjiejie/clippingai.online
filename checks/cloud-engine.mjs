// Run from repository root with Node 22+. No account, R2 or network required.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { apiResponse } from "../backend/api.mjs";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0003_cloud_video_jobs.sql", "utf8"));
db.exec("CREATE TABLE shipsite_entitlements(customer_id TEXT, tier TEXT, status TEXT)");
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
  MEDIA: { head: key => files.get(key) },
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
for (const name of ["owner","other"]) db.prepare("INSERT INTO shipsite_entitlements VALUES (?, 'pro-monthly', 'active')").run(name);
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
