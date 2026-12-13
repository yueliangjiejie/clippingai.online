/**
 * The site's stylesheet. The design stage settled the tokens; every page, the
 * header and the footer are written from them here. The build extracts this
 * string literal into a hashed stylesheet, so it must stay one plain template
 * literal (no interpolation).
 */
export const recipeStyles: string = `
:root{
  --ground:#1B3B5F;
  --head:#183A5E;
  --card:#234A74;
  --raise:#2A5482;
  --raise-2:#2F6193;
  --ink:#F4F1E8;
  --ink-dim:rgba(244,241,232,.76);
  --ink-faint:rgba(244,241,232,.58);
  --accent:#F5C84B;
  --accent-hover:#FFD873;
  --accent-press:#D8A62F;
  --on-accent:#12253C;
  --steel:#8FC3D9;
  --deep:#14263C;
  --line:rgba(244,241,232,.14);
  --r-card:18px;
  --r-ctrl:10px;
  --r-img:16px;
  --s1:4px;--s2:8px;--s3:12px;--s4:16px;--s5:24px;--s6:32px;--s7:48px;--s8:72px;
  --t-display:clamp(30px,3.4vw,46px);
  --t-h2:clamp(22px,2.1vw,28px);
  --t-h3:18px;
  --t-body:17px;
  --t-small:14px;
  --measure:72ch;
  --page:1200px;
  --font:system-ui,-apple-system,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace;
}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--ground);color:var(--ink);font-family:var(--font);font-size:var(--t-body);line-height:1.65;-webkit-font-smoothing:antialiased}
h1,h2,h3,h4{margin:0;font-weight:600;line-height:1.26;letter-spacing:-.01em;text-wrap:balance}
p{margin:0;text-wrap:pretty}
ul,ol{margin:0;padding:0;list-style:none}
img{display:block;max-width:100%}
a{color:inherit}
button,input,select,textarea{font:inherit;color:inherit}
:focus-visible{outline:3px solid var(--steel);outline-offset:2px;border-radius:4px}
::selection{background:var(--accent);color:var(--deep)}
.skip{position:fixed;left:var(--s3);top:var(--s3);z-index:30;padding:10px 18px;background:var(--accent);color:var(--deep);border-radius:var(--r-ctrl);text-decoration:none;transform:translateY(-250%)}
.skip:focus-visible{transform:none}
.wrap{width:100%;max-width:var(--page);margin-inline:auto;padding-inline:clamp(16px,4vw,32px)}
.mono,.tab{font-variant-numeric:tabular-nums}
.small{font-size:var(--t-small)}
.dim{color:var(--ink-dim)}

/* header */
.site-head{background:var(--head)}
.bar{display:flex;align-items:center;gap:var(--s5);min-height:72px}
.brand{display:inline-flex;align-items:center;gap:10px;font-size:18px;font-weight:600;text-decoration:none;white-space:nowrap}
.brand-mark{width:26px;height:26px;flex:none}
.nav{display:flex;align-items:center;gap:var(--s5);margin-inline-start:var(--s4);min-width:0;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.nav::-webkit-scrollbar{display:none}
.nav a{font-size:16px;color:var(--ink-dim);text-decoration:none;padding:10px 2px;border-radius:6px;white-space:nowrap;flex:none}
.nav a:hover{color:var(--ink)}
.nav a[aria-current="page"]{color:var(--ink);text-decoration:underline;text-decoration-color:var(--accent);text-decoration-thickness:2px;text-underline-offset:7px}
.head-actions{margin-inline-start:auto}
.head-cta{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:var(--r-ctrl);border:2px solid var(--ink);color:var(--ink);font-size:16px;font-weight:600;text-decoration:none;background:transparent}
.head-cta:hover{background:rgba(244,241,232,.1)}
.head-cta:active{background:rgba(244,241,232,.18)}

/* footer */
.site-foot{margin-top:var(--s8);background:var(--head);padding-block:var(--s7) var(--s5)}
.foot-grid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,2fr);gap:var(--s7)}
.foot-brand{display:flex;flex-direction:column;gap:var(--s3);max-width:36ch}
.foot-name{display:inline-flex;align-items:center;gap:10px;font-size:17px;font-weight:600}
.foot-note{margin:0;font-size:var(--t-small);color:var(--ink-dim);line-height:1.6}
.foot-groups{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--s6)}
.foot-group h2{margin:0 0 var(--s3);font-size:var(--t-small);font-weight:600;color:var(--ink)}
.foot-group ul{display:flex;flex-direction:column;gap:10px}
.foot-group a{font-size:15px;color:var(--ink-dim);text-decoration:none;display:inline-block;padding:3px 0}
.foot-group a:hover{color:var(--ink);text-decoration:underline;text-underline-offset:4px}
.foot-small{margin-top:var(--s6);font-size:13px;color:var(--ink-faint);display:flex;flex-wrap:wrap;gap:var(--s2) var(--s5)}

/* page frame */
.page{padding-top:var(--s6)}
.hero{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:var(--s6);align-items:start;padding-top:var(--s5)}
.home-stage{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);grid-template-areas:"title title" "tool tool" "lede figure";gap:var(--s4) var(--s6);align-items:start;padding-top:var(--s4)}
.home-title{grid-area:title;min-width:0}
.home-lede{grid-area:lede;min-width:0}
.home-tool{grid-area:tool;min-width:0;margin-top:var(--s2)}
.home-tool .tool-card{margin-top:0}
.hero-title{font-size:var(--t-display);font-weight:600;line-height:1.24;max-width:20ch}
.hero-lede{margin-top:0;font-size:19px;line-height:1.6;color:var(--ink-dim);max-width:72ch}
.hero-links{margin-top:var(--s4);display:flex;flex-wrap:wrap;gap:var(--s5);font-size:15px}
.hero-links a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--steel);text-underline-offset:5px;padding:6px 0}
.hero-figure{margin:0}
.hero-figure img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:var(--r-img);filter:saturate(.84) brightness(.95)}
.hero-cap{margin-top:var(--s2);font-size:var(--t-small);color:var(--ink-faint);max-width:34ch}
.page-head{padding-top:var(--s5);max-width:56ch}
.page-title{font-size:clamp(28px,3vw,40px);line-height:1.24}
.page-lede{margin-top:var(--s3);font-size:18px;line-height:1.6;color:var(--ink-dim)}
.page-ctas{margin-top:var(--s5);display:flex;flex-wrap:wrap;gap:var(--s3)}

/* buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--s2);min-height:48px;padding:0 22px;border-radius:var(--r-ctrl);border:2px solid transparent;font-size:var(--t-body);font-weight:600;text-decoration:none;cursor:pointer;transition:background-color .16s ease,color .16s ease,border-color .16s ease,transform .12s ease}
.btn-primary{background:var(--accent);border-color:var(--accent);color:var(--deep)}
.btn-primary:hover{background:var(--accent-hover);border-color:var(--accent-hover)}
.btn-primary:active{background:var(--accent-press);border-color:var(--accent-press);transform:translateY(1px)}
.btn-primary[aria-disabled="true"]{background:var(--raise);border-color:var(--steel);color:#D9E2EA;cursor:pointer;transform:none}
.btn-primary[data-state="not-ready"]{background:var(--accent);border-color:var(--accent);color:var(--deep);cursor:pointer;transform:none}
.btn-primary[data-state="working"]{cursor:progress;transform:none}
.btn-secondary{background:transparent;border-color:var(--ink);color:var(--ink)}
.btn-secondary:hover{background:rgba(244,241,232,.1)}
.btn-secondary:active{background:rgba(244,241,232,.18)}
.btn-quiet{display:inline-flex;align-items:center;min-height:24px;padding:0;background:none;border:0;color:var(--ink);font-size:15px;text-decoration:underline;text-decoration-color:var(--steel);text-underline-offset:4px;cursor:pointer}
.btn-quiet:hover{color:var(--accent-hover)}

/* tool card */
.tool-card{margin-top:var(--s5);background:var(--card);border:1px solid rgba(143,195,217,.55);box-shadow:0 2px 10px rgba(11,27,46,.35);border-radius:var(--r-card);padding:var(--s5)}
.tool-head{display:flex;align-items:baseline;justify-content:space-between;gap:var(--s4);flex-wrap:wrap}
.tool-title{font-size:var(--t-h3);font-weight:600}
.tool-sub{font-size:var(--t-small);color:var(--ink-dim)}
.ruler{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin:var(--s3) 0 var(--s4)}
.ruler span{height:6px;border-radius:3px;background:rgba(244,241,232,.18);font-size:0}
.ruler span[data-on="true"]{background:var(--accent)}
.tool-body{display:grid;grid-template-columns:minmax(0,1fr) 236px;gap:var(--s5);align-items:start}
.tool-flow{display:grid;gap:var(--s4);min-width:0}
/* The two settings steps sit side by side on a desktop so the whole loop —
   the input, the settings, the start and the result — stays in one screen. */
@media (min-width:721px){
  .tool-flow{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}
  .tool-flow > [data-tool-step="media"],.tool-flow > .spec,.tool-flow > .spec-out{grid-column:1/-1}
}
@media (min-width:1100px){
  .tool-flow{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr) minmax(0,1fr)}
  .tool-flow > [data-tool-step="media"]{grid-column:auto}
  .tool-flow > .spec,.tool-flow > .spec-out{grid-column:1/-1}
}
.step-block{min-width:0}
.step-head{display:flex;align-items:center;gap:var(--s2);margin-bottom:var(--s2)}
.step-num{font-variant-numeric:tabular-nums;color:var(--steel);font-size:var(--t-small);font-weight:600}
.step-name{font-size:var(--t-small);font-weight:600;color:var(--ink-dim)}
.tool-sub-grid{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:var(--s4)}
.field{display:flex;flex-direction:column;gap:var(--s2);min-width:0}
.field label{font-size:var(--t-small);font-weight:600;color:var(--ink)}
.field-hint{font-size:13px;color:var(--ink-dim);line-height:1.5}
.input,.textarea,.select{width:100%;background:var(--raise);border:2px solid var(--steel);border-radius:var(--r-ctrl);color:var(--ink);min-height:48px;padding:0 14px;font-size:var(--t-body)}
.textarea{min-height:80px;padding:10px 14px;line-height:1.55;resize:vertical}
.select{appearance:none;background-image:linear-gradient(45deg,transparent 50%,var(--ink) 50%),linear-gradient(135deg,var(--ink) 50%,transparent 50%);background-position:calc(100% - 20px) 22px,calc(100% - 14px) 22px;background-size:6px 6px,6px 6px;background-repeat:no-repeat;padding-right:40px}
.input:hover,.textarea:hover,.select:hover{border-color:#BFE0EC}
.input:focus,.textarea:focus,.select:focus{border-color:var(--accent)}
.drop{display:flex;align-items:center;gap:var(--s4);border:2px dashed var(--steel);border-radius:14px;background:var(--raise);padding:var(--s4);position:relative}
.drop-cover{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;z-index:1}
.spec-holder{display:contents}
.drop[data-over="true"],.drop.is-over{border-color:var(--accent);background:var(--raise-2)}
.drop-icon{flex:none;width:36px;height:36px;color:var(--steel)}
.drop-text{min-width:0;flex:1}
.drop-title{font-size:var(--t-body);font-weight:600}
.drop-hint{font-size:13px;color:var(--ink-dim);margin-top:2px}
.drop-file{font-size:var(--t-small);color:var(--ink);margin-top:var(--s2);word-break:break-all}
.drop-btn{flex:none;min-height:44px;padding:0 16px;border-radius:var(--r-ctrl);border:2px solid var(--ink);background:var(--card);color:var(--ink);font-size:15px;font-weight:600;cursor:pointer}
.drop-btn:hover{background:var(--raise-2)}
.drop-btn:active{background:var(--raise)}
/* No .input-file rules: a bare native file input shows browser-language
   chrome (选择文件 / No file chosen). Every file input is covered by an
   English label via .input-pick / .input-cover below. */
.input-pick{position:relative;display:flex;align-items:center;gap:var(--s3);min-height:48px;width:100%;max-width:100%;padding:6px 14px 6px 8px;background:var(--raise);border:2px solid var(--steel);border-radius:var(--r-ctrl);cursor:pointer}
.input-pick-text{min-width:0;flex:1;font-size:var(--t-body);color:var(--ink-dim);overflow-wrap:anywhere}
.input-pick:focus-within{border-color:var(--accent);outline:2px solid var(--accent);outline-offset:2px}
.input-cover-wrap{position:relative}
.reframe-video{display:block;width:100%;max-height:180px;border-radius:12px;margin-top:var(--s3);background:#0B1B2E}
.input-cover{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;z-index:1}
.export-row{display:flex;align-items:flex-end;gap:var(--s4);flex-wrap:wrap;grid-column:1/-1}
.export-row .field{flex:1 1 180px;min-width:0}
.export-row .btn{min-width:160px}
.drop input[type="file"]{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;clip:rect(0 0 0 0)}
.spec{display:flex;flex-direction:column;align-items:flex-start;gap:var(--s3);margin-top:var(--s3);min-width:0}
.spec-out{width:100%;font-size:var(--t-small);color:var(--ink);line-height:1.55;min-width:0}
.spec-out[data-empty="true"]{display:none}
.notice{margin-top:var(--s2);padding:10px 12px;border-radius:var(--r-ctrl);background:var(--raise);font-size:var(--t-small);line-height:1.55}
.notice[data-tone="error"]{background:#5A2A32;color:#FFE4E0}
.notice[data-tone="warn"]{background:#4A3D19;color:#FFEFC4}
.progress{height:8px;border-radius:4px;background:rgba(244,241,232,.2);overflow:hidden}
.progress span{display:block;height:100%;background:var(--accent);transition:width .3s ease}
.stage{position:relative}
.stage-frame{position:relative;width:100%;aspect-ratio:9/16;border-radius:14px;overflow:hidden;background:#0B1B2E;display:flex;align-items:center;justify-content:center}
.stage-frame video{width:100%;height:100%;object-fit:cover;transform-origin:center}
.stage-empty{position:absolute;inset:0;display:grid;place-items:center;padding:var(--s4);text-align:center;font-size:13px;color:var(--ink-faint);line-height:1.5}
.stage-tag{position:absolute;left:8px;top:8px;padding:2px 8px;border-radius:6px;background:rgba(11,27,46,.72);color:var(--ink);font-size:12px;font-variant-numeric:tabular-nums}
.stage-bar{display:flex;align-items:center;gap:8px;margin-top:var(--s3)}
.play{flex:none;width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;border:2px solid var(--steel);background:var(--raise);color:var(--ink);cursor:pointer}
.play:hover{background:var(--raise-2);border-color:var(--ink)}
.play:active{background:var(--raise)}
.play[data-playing="true"]{background:var(--accent);border-color:var(--accent);color:var(--deep)}
.scrub{flex:1;min-width:0;appearance:none;height:6px;border-radius:3px;background:rgba(244,241,232,.28);cursor:pointer}
.scrub::-webkit-slider-thumb{appearance:none;width:16px;height:16px;border-radius:50%;background:var(--accent);border:2px solid var(--deep)}
.scrub::-moz-range-thumb{width:14px;height:14px;border:2px solid var(--deep);border-radius:50%;background:var(--accent)}
.stage-note{margin-top:var(--s3);font-size:13px;color:var(--ink-faint);line-height:1.5}

/* results */
.clip-list{display:grid;gap:var(--s3);margin-top:var(--s2)}
.clip{background:var(--raise);border-radius:12px;padding:var(--s3) var(--s4)}
.clip-head{display:flex;align-items:baseline;justify-content:space-between;gap:var(--s3);flex-wrap:wrap}
.clip-tc{font-variant-numeric:tabular-nums;font-weight:600}
.clip-total{font-variant-numeric:tabular-nums;color:var(--accent);font-weight:600}
.clip-text{margin-top:6px;font-size:var(--t-small);color:var(--ink-dim);line-height:1.5}
.scores{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--s2);margin-top:var(--s2)}
.score{display:flex;flex-direction:column;gap:2px}
.score-key{font-size:12px;color:var(--ink-faint)}
.score-val{font-size:var(--t-small);font-variant-numeric:tabular-nums;font-weight:600}
.score-bar{height:5px;border-radius:3px;background:rgba(244,241,232,.2);overflow:hidden;margin-top:2px}
.score-bar span{display:block;height:100%;background:var(--steel)}
.clip-pick{margin-top:var(--s2);background:none;border:0;padding:0;color:var(--accent);font-size:13px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.files{display:grid;gap:var(--s2);margin-top:var(--s2)}
.file-row{display:flex;align-items:center;justify-content:space-between;gap:var(--s3);background:var(--raise);border-radius:10px;padding:10px 12px;text-decoration:none;min-height:44px}
.file-row:hover{background:var(--raise-2)}
.file-name{font-size:var(--t-small);font-weight:600;word-break:break-all}
.file-meta{font-size:12px;color:var(--ink-faint);white-space:nowrap}
.out-head{display:flex;align-items:baseline;gap:var(--s3);flex-wrap:wrap}
.out-total{font-size:22px;font-variant-numeric:tabular-nums;font-weight:600;color:var(--accent)}

/* sections */
.section{padding-block:var(--s7)}
.section + .section{padding-top:0}
.section-head{max-width:64ch}
.section-title{font-size:var(--t-h2)}
.section-body{margin-top:var(--s3);font-size:var(--t-body);line-height:1.7;color:var(--ink-dim)}
.section-body a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--steel);text-underline-offset:4px}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s4);margin-top:var(--s5)}
.card{background:var(--card);border-radius:var(--r-card);padding:var(--s5);min-width:0}
.card-title{font-size:var(--t-h3);font-weight:600}
.card-body{margin-top:var(--s2);font-size:15px;line-height:1.65;color:var(--ink-dim)}
.cards[data-count="2"]{grid-template-columns:repeat(2,minmax(0,1fr))}
.steps{display:grid;gap:var(--s5);margin-top:var(--s5);max-width:74ch}
.step-item{display:grid;grid-template-columns:28px minmax(0,1fr);gap:var(--s3)}
.step-index{font-variant-numeric:tabular-nums;font-weight:600;color:var(--steel)}
.step-title{font-size:var(--t-h3);font-weight:600}
.step-body{margin-top:6px;color:var(--ink-dim);line-height:1.65}
.table-wrap{margin-top:var(--s5);overflow-x:auto}
.data-table{width:100%;border-collapse:collapse;font-size:15px}
.data-table caption{text-align:left;font-size:var(--t-small);color:var(--ink-dim);padding-bottom:var(--s3)}
.data-table th,.data-table td{text-align:left;padding:12px 14px;vertical-align:top}
.data-table thead th{background:var(--raise);font-weight:600;font-size:var(--t-small);color:var(--ink)}
.data-table tbody tr{background:var(--card)}
.data-table tbody tr:nth-child(even){background:var(--raise)}
.data-table tbody th{font-weight:600;color:var(--ink)}
.table-note{margin-top:var(--s3);font-size:13px;color:var(--ink-faint)}
.faq{margin-top:var(--s5);max-width:74ch;display:grid;gap:var(--s5)}
.faq-item h3{font-size:var(--t-body);font-weight:600}
.faq-item p{margin-top:6px;color:var(--ink-dim);line-height:1.65}
.faq-item a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--steel);text-underline-offset:4px}
.cta-band{margin-top:var(--s6);background:var(--card);border-radius:var(--r-card);padding:var(--s6);display:flex;align-items:center;justify-content:space-between;gap:var(--s5);flex-wrap:wrap}
.cta-band h2{font-size:var(--t-h3)}
.cta-band p{margin-top:6px;color:var(--ink-dim);font-size:15px;max-width:52ch}

/* pricing */
.plans{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s4);margin-top:var(--s5)}
.plan{background:var(--card);border-radius:var(--r-card);padding:var(--s5);display:flex;flex-direction:column;gap:var(--s3);min-width:0}
.plan[data-featured="true"]{background:var(--raise)}
.plan-name{display:flex;align-items:center;gap:var(--s2);font-size:var(--t-h3);font-weight:600}
.plan-flag{font-size:12px;font-weight:600;padding:2px 8px;border-radius:6px;background:var(--accent);color:var(--deep)}
.plan-price{display:flex;align-items:baseline;gap:var(--s2);flex-wrap:wrap}
.plan-figure{font-size:40px;line-height:1.1;font-weight:600;font-variant-numeric:tabular-nums}
.plan-unit{font-size:var(--t-small);color:var(--ink-dim)}
.plan-then{font-size:var(--t-small);color:var(--ink-dim)}
.plan-list{display:grid;gap:10px;font-size:15px;color:var(--ink-dim)}
.plan-list li{display:grid;grid-template-columns:18px minmax(0,1fr);gap:8px;line-height:1.55}
.plan-tick{color:var(--steel)}
.plan-cta{margin-top:auto}

/* contact */
.contact-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:var(--s6);margin-top:var(--s5);align-items:start}
.contact-form{background:var(--card);border-radius:var(--r-card);padding:var(--s5);display:grid;gap:var(--s4)}
.form-row{display:grid;gap:var(--s2)}
.form-status{margin:0;font-size:var(--t-small);line-height:1.55;color:var(--ink-dim)}
.form-status[data-tone="ok"]{color:#B9F0C8}
.form-status[data-tone="error"]{color:#FFC9C2}
.aside{background:var(--card);border-radius:var(--r-card);padding:var(--s5)}
.aside h2{font-size:var(--t-h3)}
.aside ul{margin-top:var(--s3);display:grid;gap:10px;font-size:15px;color:var(--ink-dim)}
.aside a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--steel);text-underline-offset:4px}

/* documents */
.doc-grid{display:grid;grid-template-columns:220px minmax(0,1fr);gap:var(--s7);margin-top:var(--s6);align-items:start}
.doc-toc{position:sticky;top:var(--s5)}
.doc-toc h2{font-size:var(--t-small);color:var(--ink-dim);font-weight:600}
.doc-toc ul{margin-top:var(--s3);display:grid;gap:8px}
.doc-toc a{font-size:15px;color:var(--ink-dim);text-decoration:none;display:block;padding:4px 0}
.doc-toc a:hover{color:var(--ink);text-decoration:underline;text-underline-offset:4px}
.doc-body{max-width:72ch}
.doc-section + .doc-section{margin-top:var(--s6)}
.doc-section h2{font-size:var(--t-h3);font-weight:600}
.doc-section p{margin-top:var(--s3);line-height:1.7;color:var(--ink-dim)}
.doc-section ul{margin-top:var(--s3);display:grid;gap:10px}
.doc-section li{line-height:1.65;color:var(--ink-dim)}
.doc-section a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--steel);text-underline-offset:4px}
.doc-item{margin-top:var(--s4)}
.doc-item h3{font-size:var(--t-body);font-weight:600}
.doc-item p{margin-top:4px}
.doc-meta{margin-top:var(--s5);font-size:var(--t-small);color:var(--ink-faint)}
.doc-meta a{color:var(--ink);text-decoration:underline;text-underline-offset:4px}

/* motion */
@keyframes rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.rise{animation:rise .24s ease-out both}
@media (prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  .rise{animation:none}
  .btn,.play,.progress span{transition:none}
}

/* responsive */
@media (max-width:1000px){
  .hero{grid-template-columns:minmax(0,1fr)}
  /* Phone and tablet: the meter leads, the workbench comes next, the long lede
     and the launch photo wait below it — the tool's first action stays on the
     first screen. */
  .home-stage{grid-template-columns:minmax(0,1fr);grid-template-areas:"title" "tool" "lede" "figure";gap:var(--s4)}
  .home-tool{margin-top:var(--s2)}
  .hero-figure img{aspect-ratio:16/9}
  .tool-body{grid-template-columns:minmax(0,1fr)}
  /* The 9:16 preview follows the inputs on a phone: the file input and the start
     button stay in the first screen. */
  .stage{order:2;max-width:260px}
  .cards,.plans{grid-template-columns:repeat(2,minmax(0,1fr))}
  .contact-grid{grid-template-columns:minmax(0,1fr)}
  .doc-grid{grid-template-columns:minmax(0,1fr)}
  .doc-toc{position:static}
  .foot-grid{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:720px){
  :root{--t-body:17px}
  .nav{gap:var(--s4);margin-inline-start:var(--s3)}
  .head-cta{display:none}
  .brand{font-size:16px}
  .bar{min-height:64px;gap:var(--s3)}
  .hero-title{max-width:100%}
  .hero-lede{font-size:17px}
  .tool-card{padding:var(--s4)}
  .cards,.plans{grid-template-columns:minmax(0,1fr)}
  .tool-sub-grid{grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:10px}
  .hero-title{font-size:30px}
  .stage{max-width:240px;margin-inline:auto}
  .drop{flex-wrap:wrap;gap:var(--s3);padding:var(--s3)}
  .drop-icon{display:none}
  .tool-flow{gap:10px}
  .step-head{margin-bottom:6px}
  .drop .drop-btn{width:100%}
  .input-pick{flex-wrap:wrap}
  .textarea{height:62px;min-height:62px;padding-block:10px}
  .home-stage{gap:12px}
  .home-tool{margin-top:0}
  .spec{margin-top:8px}
  .tool-head{margin:0 0 8px}
  .data-table{font-size:14px}
  .data-table th,.data-table td{padding:10px 8px}
  .foot-groups{grid-template-columns:minmax(0,1fr);gap:var(--s5)}
  .scores{grid-template-columns:repeat(2,minmax(0,1fr))}
  .cta-band{padding:var(--s5)}
}
`;
export default recipeStyles;
