// Public marketing pages. Served directly by the Worker so they load without
// waking the container, and so a container rebuild is never needed to edit copy.

const SITE_CSS = `
:root{--bg:#070b12;--card:rgba(17,29,44,.72);--line:#1e3a5f;--cyan:#22d3ee;--blue:#5B6CF0;--fg:#e6edf5;--mut:#9fb3c8;--ok:#34d399}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}button{font:inherit;cursor:pointer}
.wrap{max-width:1120px;margin:auto;padding:0 24px}
header{position:sticky;top:0;z-index:10;background:rgba(7,11,18,.82);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.nav{display:flex;align-items:center;justify-content:space-between;height:68px}
.brand{display:flex;align-items:center;gap:10px;font-weight:600;font-size:17px;letter-spacing:-.3px}
.mark{width:30px;height:30px;border-radius:9px;border:1px solid var(--cyan);display:grid;place-items:center;color:var(--cyan);font-size:14px}
.links{display:flex;align-items:center;gap:28px;font-size:14px;color:var(--mut)}
.links a:hover{color:var(--fg)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 22px;border-radius:999px;border:1px solid var(--cyan);color:#031018;background:var(--cyan);font-weight:600;font-size:14px;transition:transform .15s,opacity .15s}
.btn:hover{transform:translateY(-1px);opacity:.9}
.btn.ghost{background:transparent;color:var(--fg);border-color:var(--line)}
.hero{padding:92px 0 64px;text-align:center;position:relative;overflow:hidden}
.hero:before{content:"";position:absolute;inset:0;background:radial-gradient(600px 300px at 50% 0%,rgba(34,211,238,.12),transparent 70%);pointer-events:none}
.eyebrow{display:inline-block;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:var(--cyan);border:1px solid var(--line);border-radius:999px;padding:6px 14px;margin-bottom:24px}
h1{font-size:clamp(36px,6vw,62px);line-height:1.12;letter-spacing:-2px;margin:0 auto 20px;max-width:900px;font-weight:700}
h1 em{font-style:normal;color:var(--cyan)}
.sub{font-size:18px;color:var(--mut);max-width:680px;margin:0 auto 34px}
.actions{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.trust{display:flex;gap:26px;justify-content:center;flex-wrap:wrap;margin-top:38px;font-size:13px;color:var(--mut)}
.trust span{display:flex;align-items:center;gap:7px}
.dot{width:6px;height:6px;border-radius:50%;background:var(--ok)}
.demo{margin:20px auto 0;max-width:820px;border:1px solid var(--line);border-radius:18px;background:var(--card);padding:22px;text-align:left}
.drop{border:1.5px dashed #2c5478;border-radius:12px;padding:30px;text-align:center;color:var(--mut);font-size:14px}
.drop b{display:block;color:var(--fg);font-size:15px;margin-bottom:4px}
.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:16px}
.step{border:1px solid var(--line);border-radius:12px;padding:16px;font-size:13px;color:var(--mut)}
.step b{display:block;color:var(--cyan);margin-bottom:6px;font-size:12px;letter-spacing:1px}
section{padding:72px 0;border-top:1px solid var(--line)}
h2{font-size:clamp(26px,4vw,38px);letter-spacing:-1px;margin:0 0 14px;font-weight:700}
.lead{color:var(--mut);max-width:640px;margin:0 0 40px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}
.card{border:1px solid var(--line);border-radius:14px;background:var(--card);padding:24px}
.card h3{margin:0 0 10px;font-size:16px;font-weight:600}
.card p{margin:0;color:var(--mut);font-size:14px}
.tag{display:inline-block;font-size:11px;color:var(--cyan);border:1px solid var(--line);border-radius:999px;padding:3px 10px;margin-bottom:14px}
.cta{text-align:center;padding:88px 0}
.cta h2{margin-bottom:26px}
footer{border-top:1px solid var(--line);padding:30px 0;color:var(--mut);font-size:13px}
.foot{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap}
.pricing{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;align-items:stretch}
.plan{border:1px solid var(--line);border-radius:16px;background:var(--card);padding:28px;display:flex;flex-direction:column}
.plan.hot{border-color:var(--cyan)}
.price{font-size:40px;font-weight:700;letter-spacing:-1px;margin:8px 0}
.price small{font-size:14px;color:var(--mut);font-weight:400}
.plan ul{list-style:none;padding:0;margin:20px 0;flex:1}
.plan li{padding:8px 0;font-size:14px;color:var(--mut);border-bottom:1px solid rgba(30,58,95,.5)}
.plan li:before{content:"✓";color:var(--cyan);margin-right:9px}
.soon{color:var(--mut);font-size:13px;margin:2px 0 10px}
.toggle{display:inline-flex;border:1px solid var(--line);border-radius:999px;padding:4px;margin:0 0 34px}
.toggle button{background:transparent;border:0;color:var(--mut);padding:8px 20px;border-radius:999px;font-size:13px}
.toggle button.on{background:var(--cyan);color:#031018;font-weight:600}
@media(max-width:760px){.links{display:none}.steps,.pricing{grid-template-columns:1fr}.hero{padding:64px 0 48px}}
`;

function shell(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · ClippingAI</title><meta name="description" content="Turn long videos into vertical shorts with local transcription, semantic clip suggestions and review-first export."><style>${SITE_CSS}</style></head><body>
<header><div class="wrap nav"><a class="brand" href="/"><span class="mark">✦</span>ClippingAI</a><nav class="links"><a href="/features">Features</a><a href="/#how">How it works</a><a href="/pricing">Pricing</a><a href="/privacy">Privacy</a></nav><a class="btn" href="/auth/login">Sign in free</a></div></header>
${body}
<footer><div class="wrap foot"><span>© ClippingAI · Review first, export second.</span><span><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/app">Workspace</a></span></div></footer>
</body></html>`;
}

export const HOME_HTML = shell("Long video to vertical shorts", `
<div class="wrap hero"><span class="eyebrow">Long video in · vertical shorts out</span>
<h1>Turn one long video into <em>scroll-stopping shorts</em></h1>
<p class="sub">Drop in a long video. ClippingAI transcribes it locally, suggests the moments worth keeping, and exports vertical clips with captions — always ready for your review, never published silently.</p>
<div class="actions"><a class="btn" href="/auth/login">Start clipping free →</a><a class="btn ghost" href="#how">See how it works</a></div>
<div class="trust"><span><i class="dot"></i>Local transcription</span><span><i class="dot"></i>Review before export</span><span><i class="dot"></i>Bring your own API key</span><span><i class="dot"></i>Private by default</span></div>
<div class="demo"><div class="drop"><b>Drop a long video to begin</b>MP4, MOV, WebM · up to 80 MB in private beta</div><div class="steps"><div class="step"><b>01 · UPLOAD</b>One source video, your rights confirmed.</div><div class="step"><b>02 · REVIEW</b>Pick from suggested moments.</div><div class="step"><b>03 · EXPORT</b>9:16 vertical cuts with captions.</div></div></div></div>
<section id="how"><div class="wrap"><h2>Three steps, nothing published silently</h2><p class="lead">You stay in control of what gets cut and what leaves your account.</p><div class="grid">
<div class="card"><span class="tag">Step 1</span><h3>Upload your long video</h3><p>Speech recognition runs locally on the video you provide. Rule-based suggestions never judge meaning; optional DeepSeek suggestions do.</p></div>
<div class="card"><span class="tag">Step 2</span><h3>Review the candidates</h3><p>Browse the suggested moments, read the transcript and decide which ones are worth keeping before anything is rendered.</p></div>
<div class="card"><span class="tag">Step 3</span><h3>Export vertical clips</h3><p>Generate 9:16 cuts with burned-in captions, then download them or the whole bundle. You approve each clip before export.</p></div>
</div></div></section>
<section><div class="wrap"><h2>Built for a careful workflow</h2><p class="lead">A small set of capabilities, each with a clear boundary.</p><div class="grid">
<div class="card"><h3>Semantic clip suggestions</h3><p>Optional DeepSeek analysis ranks transcript moments by meaning. Use the platform key with a daily allowance, or paste your own key — it is used for that job only and never stored.</p></div>
<div class="card"><h3>Local speech recognition</h3><p>Transcription happens on the media you upload. No third-party subtitle service is required for the base workflow.</p></div>
<div class="card"><h3>Private storage</h3><p>Uploads and results live in a private object store. Signed download links expire; there is no public gallery of customer videos.</p></div>
<div class="card"><h3>Plain-language limits</h3><p>80 MB per upload during the private beta, with a daily cap on platform-funded AI analysis. Bring your own key to remove that cap.</p></div>
</div></div></section>
<div class="wrap cta"><h2>Ready to try it on a real video?</h2><a class="btn" href="/auth/login">Open the workspace →</a></div>
`);

export const FEATURES_HTML = shell("Features", `
<div class="wrap hero" style="padding-bottom:24px"><span class="eyebrow">What it does</span><h1>Every feature has a <em>clear boundary</em></h1><p class="sub">ClippingAI is a review-first editor for turning long videos into vertical clips. Here is exactly what each part does.</p></div>
<section style="border-top:0"><div class="wrap"><div class="grid">
<div class="card"><span class="tag">Transcription</span><h3>Local speech recognition</h3><p>Video audio is transcribed locally into a timestamped transcript. If the local model is not ready, you can import a timestamped transcript yourself.</p></div>
<div class="card"><span class="tag">Suggestions</span><h3>Rule-based or semantic</h3><p>Conservative local rules find pauses and filler sounds without judging meaning. Optional DeepSeek semantic analysis ranks moments by significance.</p></div>
<div class="card"><span class="tag">API key</span><h3>Bring your own key</h3><p>Paste a DeepSeek key for a single job. It is held in memory only, discarded when analysis starts, and never written to a job, log or store.</p></div>
<div class="card"><span class="tag">Editing</span><h3>Review before export</h3><p>Candidates are suggestions, not auto-published clips. You choose which moments to render and can adjust word-level edits before export.</p></div>
<div class="card"><span class="tag">Output</span><h3>Vertical clips with captions</h3><p>Exports are 9:16 vertical videos at 720 × 1280 with optional burned-in captions. Download a single clip or the whole bundle.</p></div>
<div class="card"><span class="tag">Privacy</span><h3>Private by default</h3><p>Media stays in a private bucket with expiring signed links. There is no public profile, feed or sharing gallery.</p></div>
</div></div></section>
<section><div class="wrap"><h2>Honest limits</h2><p class="lead">Stated plainly so you can decide if the tool fits your workflow.</p><div class="grid">
<div class="card"><h3>80 MB per upload</h3><p>Private beta limit. Larger files are rejected before processing.</p></div>
<div class="card"><h3>Daily AI allowance</h3><p>Platform-funded semantic analysis is capped per UTC day. Bring your own key to continue past the cap.</p></div>
<div class="card"><h3>Human review required</h3><p>Automated suggestions can be wrong. Always review captions and cuts before publishing.</p></div>
</div></div></section>
<div class="wrap cta"><h2>See it on your own footage</h2><a class="btn" href="/auth/login">Open the workspace →</a></div>
`);

export const PRICING_HTML = shell("Pricing", `
<div class="wrap hero" style="padding-bottom:24px"><span class="eyebrow">Plans</span><h1>A free tier to start, <em>room to grow</em></h1><p class="sub">Start free with a daily allowance of platform-funded analysis. Bring your own API key at any time to remove that allowance.</p></div>
<section style="border-top:0"><div class="wrap" style="text-align:center">
<div class="toggle"><button class="on" type="button">Monthly</button><button type="button">Yearly</button></div>
<div class="pricing">
<div class="plan"><h3>Free</h3><div class="price">$0</div><p class="soon">Available now in private beta</p><a class="btn ghost" href="/auth/login">Get started</a><ul><li>Daily allowance of platform AI analysis</li><li>Unlimited rule-based suggestions</li><li>Bring your own DeepSeek key</li><li>Vertical 9:16 export with captions</li><li>80 MB per upload</li></ul></div>
<div class="plan hot"><h3>Pro</h3><div class="price">Coming soon</div><p class="soon">Higher limits and more control</p><a class="btn" href="mailto:hello@clippingai.online?subject=ClippingAI%20Pro">Join the waitlist</a><ul><li>Everything in Free</li><li>Higher platform AI daily allowance</li><li>Larger uploads and longer videos</li><li>Priority processing</li><li>Team-shared workspaces</li></ul></div>
<div class="plan"><h3>Team</h3><div class="price">Coming soon</div><p class="soon">For agencies and small studios</p><a class="btn ghost" href="mailto:hello@clippingai.online?subject=ClippingAI%20Team">Contact us</a><ul><li>Everything in Pro</li><li>Multiple seats and roles</li><li>Shared asset library</li><li>Usage controls per member</li><li>Custom retention options</li></ul></div>
</div></div></section>
<section><div class="wrap"><h2>Why a daily allowance</h2><p class="lead">Semantic analysis uses a paid model. A per-day cap keeps the free tier usable for everyone without a surprise bill. Your own key is always exempt.</p></div></section>
`);
