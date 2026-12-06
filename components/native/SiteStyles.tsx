/** The site's own stylesheet, injected once per page next to the chrome.
 *  Tokens fall back to the approved palette so the page never renders unstyled. */

export const SITE_CSS = `
:root {
  /* Ground and shared palette tokens are owned by the compiled recipe sheet
   * (components/native/recipe-styles.ts), which loads before this sheet; only
   * additions live here, so no token is re-tuned against a moved ground. */
  --card: #234a74;
  --text-muted: rgba(233, 237, 242, 0.85);
  --line: rgba(233, 237, 242, 0.16);
  --hero: #1b3b5f;
}
* { box-sizing: border-box; }
body { background: var(--background); color: var(--text); font-family: var(--font, system-ui, -apple-system, "Segoe UI", sans-serif); margin: 0; }
a { color: var(--accent); }
img { max-width: 100%; }
.skip-link { position: absolute; left: 12px; top: -48px; z-index: 40; background: var(--accent); color: #1a1206; padding: 10px 16px; border-radius: 8px; font-weight: 600; text-decoration: none; transition: top .15s; }
.skip-link:focus { top: 12px; }

/* Chrome */
.chrome-header { background: var(--surface); }
.chrome-header-row { display: flex; align-items: center; gap: 18px; min-height: 56px; max-width: 1180px; margin: 0 auto; padding: 8px 20px; flex-wrap: wrap; }
.chrome-brand { display: inline-flex; align-items: center; gap: 9px; font-weight: 700; font-size: 17px; color: var(--text); text-decoration: none; }
.brand-logo { width: 26px; height: 26px; border-radius: 6px; }
.chrome-nav { display: flex; gap: 4px; }
.chrome-nav a { color: var(--text-muted); text-decoration: none; padding: 6px 11px; border-radius: 7px; font-size: 15px; }
.chrome-nav a:hover { color: var(--text); background: rgba(233, 237, 242, 0.08); }
.chrome-nav a[aria-current="page"] { color: var(--accent); font-weight: 600; }
.chrome-tag { margin-left: auto; font-size: 13px; color: var(--text-muted); }
.chrome-footer { background: var(--surface); margin-top: 64px; padding: 44px 20px 26px; }
.chrome-footer-grid { display: grid; gap: 32px; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); max-width: 1180px; margin: 0 auto; }
.chrome-footer-group h2 { font-size: 14.5px; font-weight: 700; color: var(--text); margin: 0 0 12px; }
.chrome-footer-group ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.chrome-footer-group a { color: var(--text-muted); text-decoration: none; font-size: 14.5px; }
.chrome-footer-group a:hover { color: var(--accent); }
.chrome-smallprint { max-width: 1180px; margin: 28px auto 0; color: var(--text-muted); font-size: 13px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
@media (max-width: 719px) { .chrome-tag { display: none; } .chrome-smallprint { flex-direction: column; } }

/* Page scaffolding */
.page-hero { background: var(--hero); padding: 46px 20px 40px; }
.page-hero-inner { max-width: 1180px; margin: 0 auto; }
.eyebrow { font-size: 13.5px; font-weight: 700; color: var(--accent); margin: 0 0 12px; }
.page-hero h1 { font-size: clamp(30px, 4.6vw, 44px); line-height: 1.12; margin: 0 0 14px; }
.page-hero .lead { font-size: 17px; line-height: 1.55; color: var(--text-muted); max-width: 62ch; margin: 0 0 20px; }
.cta-row { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
.cta-soon { color: var(--text-muted); font-size: 14px; border: 1px dashed var(--line); border-radius: 8px; padding: 9px 14px; }

.page-body { max-width: 1180px; margin: 0 auto; padding: 36px 20px 8px; display: grid; gap: 44px; grid-template-columns: minmax(0, 1fr); }
.page-body > * { min-width: 0; max-width: 100%; }
.section-body, .faq dd, .card p, .card h3, .page-table td { overflow-wrap: anywhere; }
.page-section h2 { font-size: clamp(22px, 3vw, 28px); margin: 0 0 8px; }
.page-section .section-body { font-size: 16px; line-height: 1.6; color: var(--text-muted); margin: 0 0 16px; max-width: 70ch; }
.card-grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); }
.card-grid > * { min-width: 0; }
.lead a, .section-body a, .faq dd a, .card-grid a, .page-table a, .steps a { text-decoration: underline; }
.card { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; }
.card h3 { margin: 0 0 8px; font-size: 16.5px; }
.card p { margin: 0; font-size: 14.5px; line-height: 1.55; color: var(--text-muted); }
.plan-chip { display: inline-block; margin-top: 12px; font-size: 13px; font-weight: 700; padding: 5px 10px; border-radius: 999px; background: rgba(232, 163, 60, 0.14); color: var(--accent); }
.plan-chip[data-free] { background: rgba(80, 200, 120, 0.14); color: #6fd598; }
.steps { counter-reset: step; list-style: none; margin: 0; padding: 0; display: grid; gap: 14px; }
.steps li { counter-increment: step; display: grid; grid-template-columns: 34px 1fr; gap: 12px; align-items: start; }
.steps li::before { content: counter(step); display: grid; place-items: center; width: 30px; height: 30px; border-radius: 999px; background: var(--accent); color: #1a1206; font-weight: 800; font-size: 15px; }
.steps strong { display: block; margin-bottom: 3px; }
.steps span { color: var(--text-muted); font-size: 14.5px; line-height: 1.55; }
.table-wrap { overflow-x: auto; }
table.page-table { border-collapse: collapse; width: 100%; font-size: 14px; }
.page-table caption { text-align: left; color: var(--text-muted); font-size: 13px; padding-bottom: 10px; }
.page-table th, .page-table td { border: 1px solid var(--line); padding: 9px 12px; text-align: left; vertical-align: top; }
.page-table th { background: var(--surface); }
.faq { display: grid; gap: 18px; max-width: 72ch; }
.faq dt { font-weight: 700; font-size: 16px; }
.faq dd { margin: 6px 0 0; color: var(--text-muted); line-height: 1.6; font-size: 15px; }

/* Workbench */
.wb-card { background: var(--card); border: 2px solid rgba(143, 195, 217, 0.35); border-radius: 16px; padding: 18px 20px 20px; max-width: 1180px; margin: 24px auto 0; position: relative; box-shadow: 0 18px 44px rgba(4, 8, 14, 0.45); }
.wb-ruler { position: relative; height: 26px; border-radius: 6px; background: repeating-linear-gradient(90deg, rgba(217, 226, 234, 0.35) 0 1px, transparent 1px 10%), rgba(11, 26, 43, 0.55); overflow: hidden; }
.wb-ruler span { position: absolute; top: 0; bottom: 0; background: rgba(232, 163, 60, 0.55); border-inline: 2px solid var(--accent); }
.wb-row { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; margin-top: 14px; }
.wb-file-label { font-weight: 700; font-size: 14.5px; color: var(--text); display: inline-flex; align-items: center; gap: 8px; cursor: pointer; background: rgba(11, 26, 43, 0.5); border: 1px dashed rgba(143, 195, 217, 0.55); border-radius: 10px; padding: 10px 16px; min-width: 0; }
.wb-file-label:focus-within { outline: 2px solid var(--accent); }
.wb-file-label input { display: block; width: min(180px, 44vw); min-width: 0; max-width: 44vw; font-size: 13px; color: var(--text); }
#source { display: block; width: min(240px, 66vw); min-width: 0; max-width: 66vw; margin-top: 8px; font-size: 13px; color: var(--text); }
.btn { display: inline-flex; align-items: center; gap: 8px; border-radius: 10px; padding: 11px 20px; font-size: 15px; font-weight: 700; text-decoration: none; cursor: pointer; border: 1px solid transparent; }
.btn-primary { background: var(--accent); color: #1a1206; }
.btn-primary:hover:not(:disabled) { filter: brightness(1.07); }
.btn-primary:disabled { background: #2a5482; border: 2px solid #8fc3d9; color: #d9e2ea; cursor: not-allowed; font-weight: 600; }
.wb-meta { margin: 0; font-size: 14px; color: var(--text-muted); }
.wb-meta strong { color: var(--text); font-variant-numeric: tabular-nums; }
.wb-note { margin: 10px 0 0; font-size: 13px; color: var(--text-muted); }
.wb-progress { margin-top: 16px; border-top: 1px solid rgba(143, 195, 217, 0.25); padding-top: 14px; }
.wb-stage { font-weight: 700; margin: 0 0 10px; font-size: 15px; }
.wb-bar { height: 8px; border-radius: 999px; background: rgba(11, 26, 43, 0.6); overflow: hidden; }
.wb-bar div { height: 100%; background: var(--accent); transition: width .2s; }
.wb-chips { list-style: none; display: flex; gap: 8px; margin: 12px 0 0; padding: 0; flex-wrap: wrap; }
.wb-chips li { font-size: 13px; padding: 4px 11px; border-radius: 999px; background: rgba(42, 84, 130, 0.55); color: #d9e2ea; }
.wb-chips li[data-done] { background: rgba(80, 200, 120, 0.18); color: #6fd598; }
.wb-chips li[data-now] { outline: 2px solid var(--accent); color: var(--text); }
.wb-status { margin: 12px 0 0; font-size: 14px; }
.wb-status[data-warn] { color: #f3c67e; }
.wb-status[data-error] { color: #ff9d9d; }
.clip-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); margin-top: 16px; }
.clip-card { background: rgba(11, 26, 43, 0.45); border: 1px solid rgba(143, 195, 217, 0.3); border-radius: 12px; padding: 14px 16px; }
.clip-card h3 { margin: 0 0 6px; font-size: 15px; display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.clip-ratio { font-size: 13px; font-weight: 800; color: var(--accent); border: 1px solid var(--accent); border-radius: 6px; padding: 2px 7px; }
.clip-time { font-variant-numeric: tabular-nums; color: var(--text-muted); font-size: 13px; margin: 0 0 8px; }
.clip-score { font-size: 13px; color: var(--text-muted); margin: 0 0 8px; }
.clip-score strong { color: var(--text); font-size: 15px; }
.clip-text { font-size: 13.5px; line-height: 1.5; color: var(--text-muted); margin: 0 0 10px; }
.clip-actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.clip-actions .btn { padding: 8px 14px; font-size: 14px; }
.clip-progress { flex: 1; min-width: 120px; }
.wb-style { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; color: var(--text-muted); margin-left: auto; }
.wb-style select { background: rgba(11, 26, 43, 0.6); color: var(--text); border: 1px solid rgba(143, 195, 217, 0.4); border-radius: 8px; padding: 7px 10px; font-size: 14px; }
.transcript { margin-top: 16px; background: rgba(11, 26, 43, 0.45); border: 1px solid rgba(143, 195, 217, 0.3); border-radius: 12px; padding: 14px 16px; max-height: 260px; overflow: auto; }
.transcript h3 { margin: 0 0 10px; font-size: 14.5px; }
.transcript p { margin: 0 0 6px; font-size: 13.5px; color: var(--text-muted); }
.transcript time { font-variant-numeric: tabular-nums; color: var(--accent); font-size: 13px; margin-right: 8px; }

/* Contact */
.contact-form { display: grid; gap: 16px; background: var(--surface); border-radius: 14px; padding: 22px; max-width: 640px; }
.contact-form label { display: grid; gap: 6px; font-weight: 600; font-size: 14.5px; }
.contact-form input, .contact-form select, .contact-form textarea { background: rgba(11, 26, 43, 0.6); border: none; border-radius: 8px; color: var(--text); padding: 10px 12px; font-size: 15px; font-family: inherit; }
.contact-form .field-error { color: #ff9d9d; font-size: 13px; font-weight: 400; }
.contact-form .form-status { font-size: 14.5px; }
.contact-form .form-status[data-error] { color: #ff9d9d; }
.contact-form .form-status[data-ok] { color: #6fd598; }
`;
