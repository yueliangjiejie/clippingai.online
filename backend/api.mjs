// The site's own API, imported by worker.mjs. Nothing regenerates this file:
// it is the site's code, bundled by wrangler with the Worker.
//
// What it answers:
//   GET  /api/pay/plan           the tiers and what each one includes (free and paid)
//   GET  /api/pay/checkout       no sale is open on this site yet: a page, not raw JSON
//   POST /api/_site/contact      the contact form's message, kept in the site's D1
//   POST /api/_site/events       the site's own event route (analytics the owner connected)
//   POST /api/cloud/transcribe   the paid cloud transcription lane; 503 until the key exists
//
// Anything else under /api answers 404 as JSON, never as a page's HTML.

/** The tiers the pricing page states, with the allowances its copy states.
 *  The site launches free first: Starter exists as a plan but sign-in is not
 *  connected, so nothing on the site links into checkout. */
const PAID_ENTITLEMENTS = {
  local_pipeline: "unlimited",
  cloud_transcribe_minutes: 120,
  input_limit_minutes: 90,
  concurrency: 1,
  export_resolution: "720p",
  export_watermark: false,
  srt_export: true,
  clips_json_export: true,
  batch_export: true,
  account_required: true,
};

export const PLANS = [
  {
    id: "free",
    name: "Free",
    price_usd: 0,
    period: "none",
    billing: "none",
    entitlements: {
      local_pipeline: "unlimited",
      cloud_transcribe_minutes: 0,
      input_limit_minutes: 30,
      concurrency: 1,
      export_resolution: "720p",
      export_watermark: false,
      srt_export: true,
      clips_json_export: true,
      batch_export: true,
      account_required: false,
    },
  },
  {
    id: "starter",
    name: "Starter (monthly)",
    price_usd: 12,
    period: "month",
    billing: "monthly",
    entitlements: PAID_ENTITLEMENTS,
  },
  {
    id: "starter-annual",
    name: "Starter (annual)",
    price_usd: 120,
    period: "year",
    monthly_usd: 10,
    billing: "yearly",
    entitlements: PAID_ENTITLEMENTS,
  },
];

/** Whether the payment keys the Worker charges with are in place. */
function payStatus(env) {
  const bound = Boolean(env.PAYMENT_MERCHANT_ID && env.PAYMENT_PRIVATE_KEY);
  const test = Boolean(env.PAYMENT_TEST_MERCHANT_ID && env.PAYMENT_TEST_PRIVATE_KEY);
  const live = String(env.PAYMENT_PRIVATE_KEY || "").startsWith("live");
  return {
    keysBound: bound || test,
    mode: live ? "live" : "test",
    salesOpen: false,
  };
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extra,
    },
  });
}

async function readBody(request) {
  const type = (request.headers.get("content-type") || "").toLowerCase();
  if (type.includes("application/json")) {
    try {
      const value = await request.json();
      return value && typeof value === "object" ? value : null;
    } catch {
      return null;
    }
  }
  if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    try {
      const form = await request.formData();
      return Object.fromEntries(form.entries());
    } catch {
      return null;
    }
  }
  try {
    const text = await request.text();
    if (!text) return null;
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const recentPosts = new Map();
function rateOk(request) {
  const who = request.headers.get("cf-connecting-ip") || "local";
  const now = Date.now();
  const hits = (recentPosts.get(who) || []).filter((t) => now - t < 600000);
  if (hits.length >= 5) return false;
  hits.push(now);
  recentPosts.set(who, hits);
  if (recentPosts.size > 500) recentPosts.clear();
  return true;
}

async function contact(request, env) {
  const body = await readBody(request);
  if (!body) return json({ ok: false, error: "invalid_request" }, 400);
  const email = String(body.email ?? "").trim().slice(0, 254);
  const message = String(body.message ?? "").trim().slice(0, 5000);
  const name = String(body.name ?? "").trim().slice(0, 120);
  const page = String(body.page ?? "").trim().slice(0, 300);
  if (!EMAIL.test(email)) return json({ ok: false, error: "invalid_email" }, 400);
  if (message.length < 4) return json({ ok: false, error: "message_required" }, 400);
  if (!rateOk(request)) return json({ ok: false, error: "rate_limited" }, 429);
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
  const id = "msg_" + [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const payload = JSON.stringify({ name: name || null, email, message, page: page || null });
  try {
    await env.DB.prepare(
      "INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?, ?, ?, ?)",
    ).bind(id, page || null, payload, new Date().toISOString()).run();
  } catch (error) {
    return json({ ok: false, error: "storage_failed", detail: String(error && error.message ? error.message : error) }, 503);
  }
  return json({ ok: true, stored: true, id });
}

async function event(request, env) {
  const body = await readBody(request);
  if (!body) return json({ ok: false, error: "invalid_request" }, 400);
  const name = String(body.name ?? body.event ?? "").trim().slice(0, 80);
  if (!name) return json({ ok: false, error: "name_required" }, 400);
  const path = String(body.path ?? "").trim().slice(0, 300);
  const props = body.props ?? body.properties ?? {};
  if (env.DB) {
    try {
      await env.DB.prepare("INSERT INTO site_events (id, created_at, name, path, props) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), new Date().toISOString(), name, path || null, JSON.stringify(props).slice(0, 4000))
        .run();
    } catch {
      // An event that cannot be stored never breaks the page that sent it.
    }
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

async function transcribe(request, env) {
  // The paid lane: cloud speech recognition on the owner's key. No visitor is
  // signed in on this build (sign-in is not connected yet), so an anonymous
  // call is refused after the key check: 401, not a silent local fallback.
  if (!env.OPENAI_API_KEY) {
    return json({ ok: false, error: "api_key_missing", message: "Cloud transcription is not connected yet." }, 503);
  }
  const body = await readBody(request);
  if (!body) return json({ ok: false, error: "invalid_request" }, 400);
  return json({ ok: false, error: "sign_in_required", message: "Cloud transcription needs a signed-in Starter account." }, 401);
}

export async function apiResponse(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  if (path === "/api/pay/plan") {
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    return json({
      ok: true,
      currency: "USD",
      sales_open: false,
      sales_note: "Checkout for the cloud lane is not connected yet. The local pipeline is free and needs no account.",
      plans: PLANS,
    });
  }

  if (path === "/api/pay/status") {
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    return json({ ok: true, ...payStatus(env) });
  }

  if (path === "/api/pay/checkout") {
    // No sale is open. A visitor who opens this address gets a page explaining
    // the tiers and how to use the free lane, never raw JSON.
    return new Response(null, { status: 303, headers: { Location: "/pricing/#plans", "Cache-Control": "no-store" } });
  }

  if (path === "/api/_site/contact" || path === "/api/contact") {
    if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "POST" });
    return contact(request, env);
  }

  if (path === "/api/_site/events") {
    if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "POST" });
    return event(request, env);
  }

  if (path === "/api/cloud/transcribe") {
    if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "POST" });
    return transcribe(request, env);
  }

  return json({ ok: false, error: "not_found", path }, 404);
}

/**
 * In production, the Worker's own workers.dev host answers 301 to the site's
 * public address, so connecting a domain later moves the visitors and the
 * ranking with it. A preview host never redirects.
 */
export function farHostRedirect(request, env, url) {
  if (env.SHIPSITE_ENVIRONMENT !== "production") return null;
  const target = String(env.NEXT_PUBLIC_SITE_URL || "");
  if (!target) return null;
  let targetUrl;
  try {
    targetUrl = new URL(target);
  } catch {
    return null;
  }
  if (targetUrl.hostname.endsWith(".shipsite-preview.dev")) return null;
  if (!url.hostname.endsWith(".workers.dev")) return null;
  if (targetUrl.hostname === url.hostname) return null;
  if (url.pathname.startsWith("/api/")) return null;
  return new Response(null, {
    status: 301,
    headers: {
      Location: `${targetUrl.origin}${url.pathname}${url.search}`,
      "Cache-Control": "public, max-age=600",
    },
  });
}

/**
 * A page asked for without its trailing slash answers 308 to the slash form.
 * Build files (a dot in the last segment) and the API are left alone.
 */
export function slashRedirectFor(request, url) {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  const path = url.pathname;
  if (path === "/" || path.endsWith("/")) return null;
  if (path.startsWith("/api/") || path === "/api") return null;
  const last = path.slice(path.lastIndexOf("/") + 1);
  if (!last || last.includes(".")) return null;
  return new Response(null, {
    status: 308,
    headers: {
      Location: `${path}/${url.search}`,
      "Cache-Control": "public, max-age=600",
    },
  });
}
