# ClippingAI editing engine

GitHub `yueliangjiejie/clippingai.online` main is the integration source.
Keep the Shipsite app at the repository root and WorkBuddy in `engine/`.
Based on WorkBuddy 647c30f and the link import and service changes from
d9c3eec. The site also retains the live Shipsite changes from run_06f7291b-95e.
Rebase future Shipsite edits onto current main and review the diff before publishing.
Preserve the browser export path, cloud contracts, engine and regression checks.

## Local processing

With Python 3.11, FFmpeg and ffprobe installed, run from this directory.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-local.txt
python -m unittest test_sync
python scripts/verify_short_clip_delivery.py
python scripts/verify_link_import.py
python scripts/test_cloud_engine.py
```

For real speech, set `AI_CUT_ASR_MODEL` to the existing local faster-whisper
model directory or run `python scripts/setup_models.py` to download base.
For loopback development run
`AI_CUT_STORAGE=local AI_CUT_AUTH_MODE=local uvicorn app:app --host 127.0.0.1`.
Keep credentials, model weights and customer files out of Git.

## Site and release checks

From the repository root, use Node 22.13+ and npm ci.
Run `node checks/cloud-engine.mjs` for local queue and access checks.
Build with `NEXT_PUBLIC_BUILD_ENV=production NEXT_PUBLIC_SITE_URL=https://clippingai.online NEXT_PUBLIC_SHIPSITE_VERSION_ID=git-$(git rev-parse --short HEAD) npm run build -- --webpack`.
Use `npx wrangler dev --local --env preview --ip 127.0.0.1 --port 8794`
and, with Playwright and Chromium installed, run
`node checks/batch-clip.mjs /path/to/64-second-video-with-audio.mp4`.
Repeat with `CLIP_MOBILE=1` to exercise a phone viewport. This test supplies
a fixed transcript. Separately verify actual speech recognition using English audio.

The production target is project `prj_8769103f-79c`, Worker
`shipsite-site-prj-8769103f-79c-ai`. Check the deployment history for concurrent
changes first. Use Wrangler with `--env production --keep-vars --dry-run`
before an approved release. Verify both hosts and the Worker with
`node checks/verify-domain.mjs <deployed-worker-version-uuid>`.
Manage the domain through this Shipsite project only.

## Cloud delivery

The browser workflow stays on-device. Run migration 0006 after 0005 on
each separate D1 database. Bind a private MEDIA bucket and set seven-day
expiration for outputs/ and sources/. Signed-in uploads use 16 MiB parts.
An optional full set of S3 bindings selects direct transfers instead.

For a Linux renderer, install the engine and its Python 3.11 virtualenv under
`/opt/clippingai/engine`, FFmpeg with libass, ffprobe and fonts. Install the
local model files listed in `clippingai-render.service` read-only outside
the repository. Check disk, traffic allowance and existing workloads first.
Store only CLOUD_ENGINE_TOKEN in a root-owned 0600 file at
`/etc/clippingai/render.env`. Bind the same random secret to the matching
Worker through the secret manager. Use the service unit with systemd.
It polls outbound over HTTPS. No public Python port is required. Use a
separate test token and origin for preview. Verify the last heartbeat,
run an authorized sample and check the download and minute ledger.

## Waffo

Run `node checks/entitlement.mjs`, then verify a provider sandbox order
against the preview database. Test and live keys, stores, callback URLs
and entitlements must match their own environment. Set NEXT_PUBLIC_SITE_URL
to the canonical origin and register its /api/pay/webhook in raw HTTP mode.
Subscribe to the events in requiredEvents in backend/api.mjs. Bind
WAFFO_MERCHANT_ID, WAFFO_PRIVATE_KEY and WAFFO_STORE_ID. The production
WAFFO_PRICE_MAP in wrangler.toml maps tiers to the live subscription IDs.
Use a separate test map in preview. Check delivery there before starting the
production renderer. Its heartbeat can enable sales for matching products.
For example, use `{"pro-monthly":"PROD_replace_with_verified_id"}`.
Omitting the map disables new sales. The API also checks Waffo's catalog,
callback coverage, billing period, USD amount and live engine presence.
Pro monthly requires a USD 4 paid trial for 30 days and USD 9 monthly renewal.
Verify each enabled tier at /api/pay/plan. A success redirect never grants
minutes. The signed subscription event does. Confirm cancellation and full
refund behavior before enabling live sales.

## Clips without dialogue

The browser automatically falls back to visual ranking when it finds no usable
speech. For a song with recognizable vocals choose **Find motion highlights &
sync to music** to bypass recognition. The tool scores motion and detail across
sampled frames. When the pulse is consistent, both cut points follow the music
and the browser alternates a slight punch-in every four beats. It does not
recognize gestures, expressions or the meaning of events. No speech means no
automatic SRT. A source with no audio track stays silent.

For regression testing run `node --experimental-strip-types checks/visual.mjs`
and `python -m unittest test_motion` from the repo root and engine directory
respectively. With the local preview and Playwright available, run
`node checks/motion-export.mjs /path/to/motion-with-music.mp4 /tmp/clip-results`
from the root. Use a moving vertical clip with a steady beat and no speech.
The test exports the first suggestion without entering any text or timestamps.
Use CLIP_DIRECT=1 for the manual mode selection, CLIP_MOBILE=1 for a phone
viewport, or CLIP_SILENT=1 with a source without an audio track.

### Long recording regression

Use a real English talk of at least 20 minutes. Run
`CLIP_BROWSER_CHANNEL=chrome node checks/long-review.mjs /path/to/talk.mp4 /private/tmp/clip-review`
against the local Worker. Set `CLIP_LIVE_VERSION` to a verified Worker version UUID
to test the production domain. The check allows read-only requests for the site and model files.
It exercises on-device ASR, preview playback, trim/reset, term replacement, mobile width,
refresh with the same source, 1080p ZIP and closed cloud sales. Review the three MP4s and
SRTs locally. Stream durations alone cannot establish lip sync or subtitle accuracy.
Keep the media, manifests and temporary browser profile out of the repository.
