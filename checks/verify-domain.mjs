// The same Cloudflare release must serve the apex, www and the ClippingAI Worker.
import assert from "node:assert/strict";

const hosts = ["clippingai.online", "www.clippingai.online",
  "shipsite-site-prj-8769103f-79c-ai.yueliangjiejie520.workers.dev"];
let version = process.argv[2];
for (const host of hosts) {
  const path = "/?clip_check=" + Date.now();
  const response = await fetch("https://" + host + path, {
    redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "Cache-Control": "no-cache" }
  });
  if (host !== hosts[0]) {
    assert.equal(response.status, 301, host);
    assert.equal(response.headers.get("location"), "https://" + hosts[0] + path);
    const ping = await fetch("https://" + host + "/api/cloud/available");
    assert.equal(ping.headers.get("x-shipsite-worker-version"), version);
    continue;
  }
  assert.equal(response.status, 200, host);
  const html = await response.text();
  assert.match(html, /<title>[^<]*AI Video Clipper/i);
  assert.match(html, /rel="canonical" href="https:\/\/clippingai\.online\/"/);
  assert.doesNotMatch(html, /<meta name="robots"[^>]*noindex/i);
  assert.doesNotMatch(response.headers.get("x-robots-tag") ?? "", /noindex/i);
  assert.ok(html.includes('id="bench-media"'), "clipper missing on " + host);
  const actual = response.headers.get("x-shipsite-worker-version");
  assert.ok(actual, "Worker version missing on " + host);
  version ??= actual;
  assert.equal(actual, version, "Worker mismatch on " + host);
  console.log(host, actual);
}
