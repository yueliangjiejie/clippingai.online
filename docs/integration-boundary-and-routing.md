# WorkBuddy × Shipsite integration: file/service boundary diff and routing plan

Status: this document is the plan the 2026-12-10 owner instruction asks for
("先出两个分支的文件/服务边界差异与路由方案，PR 合入主仓库"). The merge itself is
the parent commit of this file (`Merge WorkBuddy engine (codex/workbuddy-engine-preserved)
into Shipsite main`), merging `codex/workbuddy-engine-preserved` (d9c3eec) into
`main`. Nothing in this document routes or deploys anything by itself.

## 1. The two branches as they stood

| | `main` (49f7099, Shipsite) | `codex/workbuddy-engine-preserved` (d9c3eec, WorkBuddy) |
|---|---|---|
| Product | Next.js static-export marketing site + in-browser free workbench (`components/native/StudioBench.tsx`, `lib/local-asr.ts`, whisper-base ONNX in the visitor's browser) | FastAPI engine: upload → ASR → clip candidates → burned-in captions → MP4/SRT/ZIP download |
| Runtime | Cloudflare Worker (`worker.mjs` + `backend/api.mjs`, `backend/cloud.mjs`) serving `dist/` assets and `/api/*` | Python container behind a Cloudflare Worker shim (`cloudflare/worker.js`, Durable Object `ClipRenderer`), ASR (`scripts/asr.py`), FFmpeg export, per-tool web pages (`web/tool-clipper.html`, `web/tool-captions.html`, `web/talk-tool.html`, …) |
| Storage | D1 (`site_events`, contact messages), KV, R2 via presign (`MEDIA` binding in `backend/cloud.mjs`) | Engine-side job store + R2 for finished clips; its own OpenAPI contract (`交接/openapi.json`) |
| Identity | No sign-in on this build (site launches free-first) | `access_control.py` PUBLIC/protected path boundary, login (`web_login.py`), `/clips` returns 401 without credentials |
| Pages at `/` | Shipsite English marketing site | Old FastAPI landing page; `/app` 404 |

The branches share a merge base (fc3c8ab) and did not touch each other's files,
so the merge is additive: main keeps its site (`worker.mjs`, `wrangler.toml`,
`app/`, `content/`, `lib/`, `components/`), the branch keeps its engine
(`scripts/`, `web/`, `交接/`, `cloudflare/`), and nothing was overwritten in
either direction.

## 2. Service boundary after the merge (single entry)

One public origin. The Shipsite production Worker answers the root domain's
pages and the site's `/api/*`. The engine loses its public landing role and is
reached only by the site's backend, through the claim contract
(`backend/cloud.mjs` → engine pull/claim endpoints, authenticated with
`CLOUD_ENGINE_API_KEY`); engine-side protected paths (`/clips`, `/jobs`, `/auth`,
downloads) stay behind `access_control.py`, and task ownership stays with the
signed job token issued at claim time.

```
visitor ── https://clippingai.online ──▶ Shipsite prod worker
            pages (Next.js dist/)          │  /api/cloud/* (paid lane, signed-in users)
            /api/_site/*, /api/pay/*       ▼
                                    engine worker (`clippingai`, container)
                                    claim/poll job → ASR → captions → MP4/SRT/ZIP → R2
```

## 3. Routing plan / DNS-Worker conflict

Current state (read-only audit, 2026-12): the zone `clippingai.online` is
active with only proxied AAAA `100::` placeholders; the hostname is attached as
a Workers **custom domain bound to the engine service `clippingai`**, so
https://clippingai.online serves the engine's FastAPI landing page and
`/app` is 404, while the Shipsite production worker serves its own
`*.workers.dev` host. That is the "two-worker routing conflict".

Resolution, in this order, each step verified before the next:

1. Merge the engine branch into `main` on the repository (done by this PR) so
   the repo holds one integrated tree — no site text change counts as this.
2. Re-deploy the Shipsite production worker from the integrated tree, then move
   the Workers custom domain `clippingai.online` from the engine service to the
   Shipsite production worker (apex and www). The engine keeps no public
   ingress; it is called only by the site's backend via the claim contract.
3. The engine's workers.dev host stays enabled for diagnostics only, never
   linked from the site, and never referenced by `NEXT_PUBLIC_SITE_URL`.
4. Retest from https://clippingai.online: pages, `/health`-equivalent status via
   the site's own API, and the old engine host behavior.

Nothing in this plan binds or overwrites the engine worker's code; only the
domain attachment moves. Any step past the owner's 2026-12-10 instruction still
waits for the owner's word.
