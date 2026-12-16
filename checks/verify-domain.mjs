// The same Cloudflare release must serve the apex, www and the ClippingAI Worker.
import assert from "node:assert/strict";

const hosts = ["clippingai.online", "www.clippingai.online",
  "shipsite-site-prj-8769103f-79c-ai.yueliangjiejie520.workers.dev"];
let version = process.argv[2];
for (const host of hosts) {
  const response = await fetch("https://" + host + "/?clip_check=" + Date.now(), {
    redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "Cache-Control": "no-cache" }
  });
  if (host.endsWith(".workers.dev") && response.status === 301) {
    assert.equal(new URL(response.headers.get("location")).hostname, hosts[0]);
    const ping = await fetch("https://" + host + "/api/cloud/available");
    assert.equal(ping.headers.get("x-shipsite-worker-version"), version);
    continue;
  }
  assert.equal(response.status, 200, host);
  const html = await response.text();
  assert.match(html, /<title>[^<]*AI Video Clipper/i);
  assert.match(html, /rel="canonical" href="https:\/\/clippingai\.online\/"/);
  assert.ok(html.includes('id="bench-media"'), "clipper missing on " + host);
  const actual = response.headers.get("x-shipsite-worker-version");
  assert.ok(actual, "Worker version missing on " + host);
  version ??= actual;
  assert.equal(actual, version, "Worker mismatch on " + host);
  console.log(host, actual);
}
