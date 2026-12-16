// The paid cloud video lane (owner decision 2026-12, supersedes the old
// "audio-only upload" contract): the visitor's whole video goes to R2 by a
// presigned direct PUT (bypassing the ~100 MB Worker body limit — a 90-minute
// source is 5-8 GB), a cloud engine (WorkBuddy) claims the job, pulls the
// source from R2, runs the ffmpeg pipeline (decode, ASR-based segment
// selection, 9:16 reframe with face/subject tracking, burned-in subtitles,
// real H.264 MP4 encode), stores the finished clip back to R2, and the job
// hands the visitor a presigned download link. Cloud minutes are metered
// server-side as ceil(input duration / 60) — a 45-minute source costs 45
// minutes, same allowance as /api/pay/plan publishes.
//
// Routes (all under /api/cloud):
//   POST /api/cloud/jobs                    create a job; returns presigned upload URL
//   POST /api/cloud/jobs/:id/ready          confirm the upload finished; queue it
//   GET  /api/cloud/jobs/:id                status; when done, download link
//   POST /api/cloud/engine/claim            engine: next queued job + presigned GET/PUT
//   POST /api/cloud/engine/complete         engine: report result; minutes metered
//   GET  /api/cloud/engine/ping             engine: credential check
//
// Until sign-in and checkout are connected this lane never sells and never
// runs for a visitor: job creation requires an authenticated paid account and
// answers 401 sign_in_required. The engine routes are the only way a job
// moves, and they are guarded by the CLOUD_ENGINE_TOKEN secret.

const MAX_INPUT_MINUTES = 90; // 站主决策: 每条视频 ≤ 90 分钟
const MAX_INPUT_BYTES = 8 * 1024 * 1024 * 1024; // a 90-minute source is 5-8 GB
const UPLOAD_URL_TTL = 60 * 60 * 24; // 24 h to finish a multi-GB direct upload
const DOWNLOAD_URL_TTL = 60 * 60 * 24 * 7; // finished clips are kept 7 days

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function readJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

export function cloudLaneConfigured(env) {
  return Boolean(
    env.DB && env.MEDIA && env.MEDIA_BUCKET_NAME && env.CLOUD_ENGINE_TOKEN && env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY
  );
}

// ---------------------------------------------------------------------------
// AWS SigV4 query presigning against R2's S3 endpoint. No SDK: the Worker
// signs the URLs itself with the R2 token's S3 credentials.
// ---------------------------------------------------------------------------

const enc = new TextEncoder();

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes instanceof Uint8Array ? keyBytes : enc.encode(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function hex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(data) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(data))));
}

function awsUriEncode(value, encodeSlash = true) {
  let out = "";
  for (const ch of String(value)) {
    if (/[A-Za-z0-9\-._~]/.test(ch)) out += ch;
    else out += [...new TextEncoder().encode(ch)].map((b) => `%${b.toString(16).toUpperCase().padStart(2, "0")}`).join("");
  }
  return encodeSlash ? out : out.replace(/%2F/g, "/");
}

async function presignUrl(method, r2Key, expires, env, now = new Date()) {
  const host = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const bucket = env.MEDIA_BUCKET_NAME;
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); // YYYYMMDDTHHMMSSZ
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const credential = `${env.R2_ACCESS_KEY_ID}/${scope}`;

  const query = new Map([
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", credential],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "host"],
  ]);
  const canonicalQuery = [...query.keys()]
    .sort()
    .map((k) => `${awsUriEncode(k)}=${awsUriEncode(query.get(k))}`)
    .join("&");
  const canonicalUri = `/${bucket}/${r2Key.split("/").map((p) => awsUriEncode(p)).join("/")}`;
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  let signingKey = enc.encode("AWS4" + env.R2_SECRET_ACCESS_KEY);
  for (const part of [dateStamp, "auto", "s3", "aws4_request"]) {
    signingKey = await hmac(signingKey, part);
  }
  const signature = hex(await hmac(signingKey, stringToSign));

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

// ---------------------------------------------------------------------------
// Job handlers
// ---------------------------------------------------------------------------

function laneNotConnected() {
  return json(
    {
      ok: false,
      error: "cloud_lane_not_connected",
      message:
        "The cloud lane is not connected yet: uploading a long video needs a paid account. The on-device lane is free and works now.",
    },
    503
  );
}

function jobSpec(language) {
  return {
    aspect: "9:16",
    reframing: "face_or_subject_tracking",
    per_segment_center_pct_adjustable: false,
    subtitles: "burn_in",
    resolution: "1080p",
    container: "mp4",
    language,
  };
}

function sourceKeyFor(id, filename) {
  const safe = String(filename).replace(/[^\w.\-]+/g, "_").slice(-120) || "source.mp4";
  return `sources/${id}/${safe}`;
}

function outputKeyFor(id) {
  return `outputs/${id}/clip-01-9x16.mp4`;
}

async function createJob(request, env, account) {
  const body = await readJson(request);
  if (!body || !body.filename || !Number.isFinite(+body.sizeBytes) || !Number.isFinite(+body.durationSeconds)) {
    return json({ ok: false, error: "invalid_request", message: "filename, sizeBytes and durationSeconds are required" }, 400);
  }
  const language = body.language || "en";
  if (!["en", "zh"].includes(language)) return json({ ok: false, error: "unsupported_language" }, 422);
  const durationSeconds = +body.durationSeconds;
  const sizeBytes = +body.sizeBytes;
  if (durationSeconds <= 0 || durationSeconds > MAX_INPUT_MINUTES * 60) {
    return json(
      {
        ok: false,
        error: "input_too_long",
        message: `The cloud lane handles videos up to ${MAX_INPUT_MINUTES} minutes each.`,
        max_input_minutes_per_video: MAX_INPUT_MINUTES,
      },
      422
    );
  }
  if (sizeBytes <= 0 || sizeBytes > MAX_INPUT_BYTES) {
    return json({ ok: false, error: "file_too_large", message: "The file is over the 8 GB limit." }, 422);
  }
  const id = crypto.randomUUID();
  const sourceKey = sourceKeyFor(id, body.filename);
  const outputKey = outputKeyFor(id);
  const uploadUrl = await presignUrl("PUT", sourceKey, UPLOAD_URL_TTL, env);
  const required = Math.ceil(durationSeconds / 60);
  // Count settled minutes for the UTC month and reserve every pending job.
  // Test and reserve in a single statement so parallel uploads cannot overspend.
  const balance = `SELECT ?
    - COALESCE((SELECT SUM(minutes) FROM cloud_minutes_ledger
      WHERE owner_email = ? AND created_at >= datetime('now','start of month')),0)
    - COALESCE((SELECT SUM(CAST(duration_seconds/60 AS INTEGER) + (duration_seconds > CAST(duration_seconds/60 AS INTEGER)*60))
      FROM cloud_video_jobs WHERE owner_email = ? AND (status IN ('queued','processing')
        OR (status='awaiting_upload' AND created_at > datetime('now','-24 hours')))),0) AS remaining`;
  const args = [account.minutes, account.email, account.email];
  const inserted = await env.DB.prepare(
    `INSERT INTO cloud_video_jobs (id, status, owner_email, tier_id, filename, size_bytes, duration_seconds, language, source_key, output_key)
     SELECT ?, 'awaiting_upload', ?, ?, ?, ?, ?, ?, ?, ? FROM (${balance}) WHERE remaining >= ? RETURNING id`
  ).bind(id, account.email, account.tier, String(body.filename), Math.round(sizeBytes), durationSeconds, language,
    sourceKey, outputKey, ...args, required).first();
  if (!inserted) {
    const remaining = Math.max(0, (await env.DB.prepare(balance).bind(...args).first()).remaining);
    return json({ok:false, error:"insufficient_minutes", required, remaining, shortfall:Math.max(0,required-remaining),
      message:`This video needs ${required} minutes. You have ${remaining} available. No charge. Try a shorter video or process locally.`},409);
  }
  return json({
    ok: true,
    job: {
      id,
      status: "awaiting_upload",
      max_input_minutes_per_video: MAX_INPUT_MINUTES,
      spec: jobSpec(language),
      upload: { method: "PUT", url: uploadUrl, expires_in: UPLOAD_URL_TTL, bytes: Math.round(sizeBytes) },
      ready_url: `/api/cloud/jobs/${id}/ready`,
    },
  });
}

async function markReady(request, env, id, account) {
  const row = await env.DB.prepare(`SELECT id, status, source_key, size_bytes, created_at <= datetime('now','-24 hours') AS expired FROM cloud_video_jobs WHERE id = ? AND owner_email = ?`).bind(id, account.email).first();
  if (!row) return json({ ok: false, error: "not_found" }, 404);
  if (row.status !== "awaiting_upload") return json({ ok: false, error: "invalid_state", status: row.status }, 409);
  if (row.expired) return json({ok:false,error:"upload_expired"},410);
  const object = await env.MEDIA.head(row.source_key);
  if (!object || object.size !== row.size_bytes) return json({ ok: false, error: "upload_incomplete" }, 409);
  const queued = await env.DB.prepare(`UPDATE cloud_video_jobs SET status = 'queued', updated_at = datetime('now')
    WHERE id = ? AND owner_email = ? AND status = 'awaiting_upload' AND created_at > datetime('now','-24 hours') RETURNING id`).bind(id, account.email).first();
  if (!queued) return json({ ok: false, error: "invalid_state" }, 409);
  return json({ ok: true, id, status: "queued" });
}

async function getJob(request, env, id, account) {
  const row = await env.DB.prepare(`SELECT * FROM cloud_video_jobs WHERE id = ? AND owner_email = ?`).bind(id, account.email).first();
  if (!row) return json({ ok: false, error: "not_found" }, 404);
  const out = {
    ok: true,
    job: {
      id: row.id,
      status: row.status,
      filename: row.filename,
      duration_seconds: row.duration_seconds,
      billed_minutes: row.billed_minutes,
      error: row.error,
      spec: jobSpec(row.language),
    },
  };
  if (row.status === "done" && row.output_key) {
    out.job.download = {
      filename: "clip-01-9x16.mp4",
      url: await presignUrl("GET", row.output_key, DOWNLOAD_URL_TTL, env),
      expires_in: DOWNLOAD_URL_TTL,
      size_bytes: row.output_size_bytes,
      retention_days: 7,
    };
  }
  return json(out);
}

function engineAuthorized(request, env) {
  const token = String(env.CLOUD_ENGINE_TOKEN || "");
  if (!token) return false;
  const auth = request.headers.get("Authorization") || "";
  return auth === `Bearer ${token}`;
}

async function engineClaim(request, env) {
  if (!cloudLaneConfigured(env)) return laneNotConnected();
  if (!engineAuthorized(request, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const row = await env.DB.prepare(
    `UPDATE cloud_video_jobs SET status = 'processing', updated_at = datetime('now')
     WHERE id = (SELECT id FROM cloud_video_jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1)
       AND status = 'queued' RETURNING *`
  ).first();
  if (!row) return json({ ok: true, job: null });

  return json({
    ok: true,
    job: {
      id: row.id,
      language: row.language,
      duration_seconds: row.duration_seconds,
      spec: jobSpec(row.language),
      source: { key: row.source_key, url: await presignUrl("GET", row.source_key, UPLOAD_URL_TTL, env) },
      output: { key: row.output_key, put_url: await presignUrl("PUT", row.output_key, UPLOAD_URL_TTL, env) },
    },
  });
}

async function engineComplete(request, env) {
  if (!cloudLaneConfigured(env)) return laneNotConnected();
  if (!engineAuthorized(request, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const body = await readJson(request);
  if (!body || !body.jobId) return json({ ok: false, error: "invalid_request" }, 400);
  const row = await env.DB.prepare(`SELECT * FROM cloud_video_jobs WHERE id = ?`).bind(body.jobId).first();
  if (!row) return json({ ok: false, error: "not_found" }, 404);
  if (row.status !== "processing") return json({ ok: false, error: "invalid_state", status: row.status }, 409);

  // Billing caliber: minutes follow the input video's duration, rounded up.
  const billedMinutes = Math.ceil(row.duration_seconds / 60);

  if (body.ok) {
    if (!Number.isFinite(+body.outputSizeBytes) || +body.outputSizeBytes <= 0) {
      return json({ ok: false, error: "invalid_request", message: "ok=true requires outputSizeBytes" }, 400);
    }
    const object = await env.MEDIA.head(row.output_key);
    if (!object || object.size !== +body.outputSizeBytes) return json({ ok: false, error: "missing_output" }, 409);
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE cloud_video_jobs SET status = 'done', output_size_bytes = ?, billed_minutes = ?, error = NULL, updated_at = datetime('now') WHERE id = ? AND status = 'processing'`
      ).bind(Math.round(+body.outputSizeBytes), billedMinutes, row.id),
      env.DB.prepare(
        `INSERT INTO cloud_minutes_ledger (job_id, owner_email, tier_id, minutes) SELECT ?, ?, ?, ? WHERE changes() = 1`
      ).bind(row.id, row.owner_email, row.tier_id, billedMinutes),
    ]);
    return json({ ok: true, id: row.id, status: "done", billed_minutes: billedMinutes });
  }

  await env.DB.prepare(
    `UPDATE cloud_video_jobs SET status = 'failed', error = ?, updated_at = datetime('now') WHERE id = ? AND status = 'processing'`
  ).bind(String(body.error || "engine_failed").slice(0, 500), row.id).run();
  return json({ ok: true, id: row.id, status: "failed", billed_minutes: 0 });
}

export async function cloudApiResponse(request, env, path, method, identify) {
  if (!path.startsWith("/api/cloud/")) return null;

  let account;
  if (path === "/api/cloud/jobs" || path.startsWith("/api/cloud/jobs/") || path === "/api/cloud/available") {
    if (cloudLaneConfigured(env)) account = await identify?.();
    if (path === "/api/cloud/available") return json({ available: !!account });
    if (!cloudLaneConfigured(env)) return laneNotConnected();
    if (!account) return json({ ok: false, error: "active_account_required" }, 401);
    const origin = request.headers.get("origin");
    if (method === "POST" && origin && origin !== new URL(request.url).origin) {
      return json({ ok: false, error: "origin_mismatch" }, 403);
    }
  }
  if (path === "/api/cloud/jobs" && method === "POST") return createJob(request, env, account);

  const readyMatch = path.match(/^\/api\/cloud\/jobs\/([^/]+)\/ready$/);
  if (readyMatch && method === "POST") return markReady(request, env, readyMatch[1], account);

  const jobMatch = path.match(/^\/api\/cloud\/jobs\/([^/]+)$/);
  if (jobMatch && method === "GET") return getJob(request, env, jobMatch[1], account);

  if (path === "/api/cloud/engine/ping" && method === "GET") {
    if (!cloudLaneConfigured(env)) return laneNotConnected();
    if (!engineAuthorized(request, env)) return json({ ok: false, error: "unauthorized" }, 401);
    return json({ ok: true, engine: "cloud-video", max_input_minutes_per_video: MAX_INPUT_MINUTES, spec: jobSpec("en") });
  }
  if (path === "/api/cloud/engine/claim" && method === "POST") return engineClaim(request, env);
  if (path === "/api/cloud/engine/complete" && method === "POST") return engineComplete(request, env);

  // Only POST/GET are served; say so instead of falling through to 404.
  if (path.startsWith("/api/cloud/jobs") || path.startsWith("/api/cloud/engine")) {
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }
  return null;
}

export { MAX_INPUT_MINUTES, presignUrl };
