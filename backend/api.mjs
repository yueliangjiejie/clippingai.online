// The site's own API, imported by worker.mjs. Nothing regenerates this file:
// it is the site's code, bundled by wrangler with the Worker.
//
// What it answers:
//   GET  /api/pay/plan           the tiers and what each one includes (free and paid)
//   GET  /api/pay/checkout       no sale is open on this site yet: a page, not raw JSON
//   POST /api/_site/contact      the contact form's message, kept in the site's D1
//   POST /api/_site/events       the site's own event route (analytics the owner connected)
//   POST /api/cloud/transcribe   the paid cloud video lane; 503 until the keys exist
//   POST /api/pay/webhook        the provider's (Waffo) webhook: verify, store, grant the plan
//   GET  /api/pay/portal         the provider's billing portal for a signed-in subscriber
//
// Anything else under /api answers 404 as JSON, never as a page's HTML.

/** The tiers the pricing page sells, with the allowances its copy states. */
import { cloudApiResponse } from "./cloud.mjs";
import { verifyWebhook, WaffoPancake } from "@waffo/pancake-ts";

export const PLANS = [
  {
    id: "free",
    name: "Free",
    price_usd: 0,
    period: "month",
    billing: "none",
    entitlements: {
      local_pipeline: "unlimited",
      cloud_transcribe_minutes: 0,
      concurrency: 1,
      export_resolution: "1080p",
      export_watermark: false,
      srt_export: true,
      clips_json_export: true,
      account_required: false,
    },
  },
  {
    id: "pro-monthly",
    name: "Pro (monthly)",
    price_usd: 12,
    period: "month",
    billing: "monthly",
    entitlements: {
      local_pipeline: "unlimited",
      cloud_transcribe_minutes: 300,
      concurrency: 2,
      export_resolution: "1080p",
      export_watermark: false,
      srt_export: true,
      clips_json_export: true,
      account_required: true,
    },
  },
  {
    id: "pro-yearly",
    name: "Pro (yearly)",
    price_usd: 120,
    period: "year",
    monthly_usd: 10,
    billing: "yearly",
    entitlements: {
      local_pipeline: "unlimited",
      cloud_transcribe_minutes: 300,
      concurrency: 2,
      export_resolution: "1080p",
      export_watermark: false,
      srt_export: true,
      clips_json_export: true,
      account_required: true,
    },
  },
  {
    id: "studio-monthly",
    name: "Studio (monthly)",
    price_usd: 29,
    period: "month",
    billing: "monthly",
    entitlements: {
      local_pipeline: "unlimited",
      cloud_transcribe_minutes: 1000,
      concurrency: 4,
      export_resolution: "1080p",
      export_watermark: false,
      srt_export: true,
      clips_json_export: true,
      account_required: true,
    },
  },
  {
    id: "studio-yearly",
    name: "Studio (yearly)",
    price_usd: 290,
    period: "year",
    monthly_usd: 24.17,
    billing: "yearly",
    entitlements: {
      local_pipeline: "unlimited",
      cloud_transcribe_minutes: 1000,
      concurrency: 4,
      export_resolution: "1080p",
      export_watermark: false,
      srt_export: true,
      clips_json_export: true,
      account_required: true,
    },
  },
];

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
      await env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), name, path || null, JSON.stringify(props).slice(0, 4000), new Date().toISOString())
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
    return json({ ok: false, error: "api_key_missing", message: "云端转写尚未接通" }, 503);
  }
  const body = await readBody(request);
  if (!body) return json({ ok: false, error: "invalid_request" }, 400);
  return json({ ok: false, error: "sign_in_required", message: "云端转写需要登录付费档账户" }, 401);
}

// ── Payments: provider webhook and billing portal ────────────────────────────
// The provider is Waffo (the owner's store on Pancake). Webhook requests are
// signed; the SDK's own verification helper checks the raw body against the
// environment's webhook public key. Nothing unsigned is ever processed.

/** Event types that carry a successful payment for a plan (or its renewal). */
const GRANTING_EVENT_TYPES = new Set([
  "order.completed",
  "order.succeeded",
  "payment.succeeded",
  "subscription.activated",
  "subscription.payment_succeeded",
  "subscription.renewed",
  "subscription.recovered",
  "subscription.plan_changed",
]);

/** The webhook public key for the environment this Worker runs in. */
function webhookKeyFor(env) {
  const production = String(env.SHIPSITE_ENVIRONMENT ?? "").trim().toLowerCase() === "production";
  const preferred = production ? env.WAFFO_WEBHOOK_PROD_PUBLIC_KEY : env.WAFFO_WEBHOOK_TEST_PUBLIC_KEY;
  return preferred || env.PAYMENT_WEBHOOK_PUBLIC_KEY || "";
}

/** The customer/account id an event names: the buyer identity, else the buyer email. */
function customerIdOf(data) {
  const identity = data?.merchantProvidedBuyerIdentity;
  if (typeof identity === "string" && identity.trim()) return identity.trim();
  const id = identity && typeof identity === "object"
    ? identity.id ?? identity.buyerIdentityId ?? identity.customerId
    : undefined;
  if (typeof id === "string" && id.trim()) return id.trim();
  const email = String(data?.buyerEmail ?? data?.customerEmail ?? "").trim();
  return email || null;
}

/** The tier id the purchase tagged: orderMetadata.shipsite_tier_id, else a scan of the payload. */
function tierIdOf(event, raw) {
  const meta = event?.data?.orderMetadata ?? event?.data?.metadata;
  const direct = typeof meta?.shipsite_tier_id === "string" ? meta.shipsite_tier_id.trim() : "";
  if (direct) return direct;
  const match = raw.match(/"shipsite_tier_id"\s*:\s*"([^"]+)"/);
  return match ? match[1] : null;
}

async function payWebhook(request, env) {
  // The raw body is read before anything parses it: the signature covers these exact bytes.
  // The signature is checked first and always against Waffo's own public key
  // (the SDK carries the test/prod keys): a body that does not verify is 400,
  // never a 5xx the provider would keep retrying.
  const raw = await request.text();
  const signature = request.headers.get("x-waffo-signature") ?? "";
  if (!signature) return json({ ok: false, error: "invalid_signature" }, 400);
  const environment = String(env.SHIPSITE_ENVIRONMENT ?? "").trim().toLowerCase() === "production" ? "prod" : "test";
  let event;
  try {
    event = verifyWebhook(raw, signature, { environment });
  } catch {
    return json({ ok: false, error: "invalid_signature" }, 400);
  }
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);

  const body = (() => { try { return JSON.parse(raw); } catch { return {}; } })();
  const envelope = event && typeof event === "object" ? event : body;
  const eventType = String(envelope.eventType ?? envelope.type ?? envelope.name ?? "").trim();
  const eventId = String(envelope.id ?? envelope.eventId ?? body.id ?? "").trim() || crypto.randomUUID();
  const occurredAt = envelope.timestamp ? new Date(Number(envelope.timestamp) < 1e12 ? Number(envelope.timestamp) * 1000 : Number(envelope.timestamp)).toISOString()
    : new Date().toISOString();

  let stored = false;
  try {
    const existing = await env.DB.prepare("SELECT id FROM shipsite_payment_events WHERE id = ?1").bind(eventId).first();
    if (existing) {
      // Replay of an event already processed: acknowledge, do not grant twice.
      return json({ ok: true, duplicate: true });
    }
    await env.DB.prepare(
      "INSERT INTO shipsite_payment_events (id, provider, event_type, payload, occurred_at) VALUES (?1, ?2, ?3, ?4, ?5)",
    ).bind(eventId, "waffo", eventType, raw, occurredAt).run();
    stored = true;
  } catch (error) {
    return json({ ok: false, error: "storage_unavailable", message: String(error?.message ?? error).slice(0, 200) }, 503);
  }

  if (!GRANTING_EVENT_TYPES.has(eventType)) {
    // Unknown event type: 200 so the provider does not retry forever.
    return json({ ok: true, stored, granted: false });
  }

  const customerId = customerIdOf(envelope.data);
  const tier = tierIdOf(envelope, raw);
  if (!customerId || !tier) return json({ ok: true, stored, granted: false, reason: "no_customer_or_tier" });

  try {
    await env.DB.prepare(
      `INSERT INTO shipsite_entitlements (customer_id, tier, status, order_id, updated_at)
       VALUES (?1, ?2, 'active', ?3, ?4)
       ON CONFLICT(customer_id) DO UPDATE SET tier = ?2, status = 'active', order_id = ?3, updated_at = ?4`,
    ).bind(customerId, tier, String(envelope.data?.orderId ?? ""), new Date().toISOString()).run();
  } catch (error) {
    return json({ ok: false, error: "entitlement_write_failed", message: String(error?.message ?? error).slice(0, 200) }, 500);
  }
  return json({ ok: true, stored, granted: true, tier });
}

// ── Sign-in: Google OAuth and the signed session cookie it grants ────────────
// The session value is base64url(JSON {email, exp}) + "." + base64url(HMAC-
// SHA256) keyed by the Google client credentials, so a cookie is only valid
// on the Worker whose client id/secret issued it and cannot be forged.

function b64url(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlJson(value) {
  return b64url(new TextEncoder().encode(JSON.stringify(value)));
}

function b64urlParse(value) {
  return JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
    ),
  );
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}

function sessionSecret(env) {
  return `${String(env.GOOGLE_CLIENT_SECRET ?? "")}|${String(env.GOOGLE_CLIENT_ID ?? "")}`;
}

async function sessionCookieValueFor(email, env) {
  const payload = b64urlJson({ email, exp: Date.now() + 30 * 24 * 3600 * 1000 });
  return `${payload}.${b64url(await hmac(sessionSecret(env), payload))}`;
}

async function sessionEmailOf(value, env) {
  if (!env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_CLIENT_ID) return null;
  if (typeof value !== "string" || !value.includes(".")) return null;
  const dot = value.lastIndexOf(".");
  const payload = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  let expected;
  try {
    expected = b64url(await hmac(sessionSecret(env), payload));
  } catch {
    return null;
  }
  if (expected.length !== signature.length) return null;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  if (difference !== 0) return null;
  try {
    const data = b64urlParse(payload);
    if (typeof data?.email === "string" && Number(data.exp) > Date.now()) return data.email;
  } catch {
    // a malformed cookie is simply not signed in
  }
  return null;
}

/** The signed-in subscriber's identity: bearer token or the signed session cookie. */
async function subscriberIdentity(request, env) {
  const auth = request.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const match = (request.headers.get("cookie") ?? "").match(/(?:^|;\s*)shipsite_session=([^;]+)/);
  return match ? sessionEmailOf(decodeURIComponent(match[1]), env) : null;
}

/** A browser opening a link (navigation), as opposed to the page's own fetch. */
function isBrowserNavigation(request) {
  const mode = (request.headers.get("sec-fetch-mode") ?? "").toLowerCase();
  if (mode === "navigate") return true;
  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  return accept.includes("text/html") && !accept.includes("application/json");
}

/** A same-origin path a redirect may return to; anything else lands on "/". */
function sameOriginPath(value) {
  const path = typeof value === "string" ? value : "";
  return path.startsWith("/") && !path.startsWith("//") ? path.slice(0, 300) : "/";
}

function redirectWithCookies(location, cookies = []) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

function cookieHeader(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

const OAUTH_STATE_COOKIE = "shipsite_oauth_state";
const OAUTH_RETURN_COOKIE = "shipsite_oauth_return";

function googleStart(request, env, url) {
  const clientId = String(env.GOOGLE_CLIENT_ID ?? "");
  if (!clientId || !env.GOOGLE_CLIENT_SECRET) return json({ ok: false, error: "sign_in_not_ready" }, 503);
  const returnTo = sameOriginPath(url.searchParams.get("returnTo"));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", "openid email profile");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("prompt", "select_account");
  return redirectWithCookies(authorize.toString(), [
    cookieHeader(OAUTH_STATE_COOKIE, state, 600),
    cookieHeader(OAUTH_RETURN_COOKIE, returnTo, 600),
  ]);
}

async function googleCallback(request, env, url) {
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const cookies = request.headers.get("cookie") ?? "";
  const readCookie = (name) => {
    const match = cookies.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    try {
      return match ? decodeURIComponent(match[1]) : "";
    } catch {
      return "";
    }
  };
  const expectedState = readCookie(OAUTH_STATE_COOKIE);
  const returnTo = sameOriginPath(readCookie(OAUTH_RETURN_COOKIE));
  const back = () => redirectWithCookies("/?sign_in=failed", [cookieHeader(OAUTH_STATE_COOKIE, "", 0)]);
  if (!code || !state || state !== expectedState) return back();
  let email = null;
  try {
    const answer = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: String(env.GOOGLE_CLIENT_ID ?? ""),
        client_secret: String(env.GOOGLE_CLIENT_SECRET ?? ""),
        redirect_uri: `${url.origin}/api/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });
    if (!answer.ok) return back();
    const grant = await answer.json();
    const claims = b64urlParse(String(grant.id_token ?? "").split(".")[1] ?? "");
    email = typeof claims?.email === "string" ? claims.email : null;
  } catch {
    return back();
  }
  if (!email) return back();
  return redirectWithCookies(returnTo, [
    cookieHeader("shipsite_session", await sessionCookieValueFor(email, env), 30 * 24 * 3600),
    cookieHeader(OAUTH_STATE_COOKIE, "", 0),
    cookieHeader(OAUTH_RETURN_COOKIE, "", 0),
  ]);
}

async function payPortal(request, env) {
  // Auth first, answered by how the caller asked: a browser opening the
  // manage-billing link is sent to sign-in (and comes back here afterwards);
  // the page's own fetch call keeps its JSON 401.
  const browser = isBrowserNavigation(request);
  const identity = await subscriberIdentity(request, env);
  if (!identity) {
    if (browser) return redirectWithCookies(`/api/auth/google/start?returnTo=${encodeURIComponent("/api/pay/portal")}`);
    return json({ ok: false, error: "sign_in_required" }, 401);
  }
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
  const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");
  const toPricingPage = () => redirectWithCookies("/pricing/#plans");
  const merchantId = env.WAFFO_MERCHANT_ID ?? "";
  const privateKey = env.WAFFO_PRIVATE_KEY ?? "";
  const storeId = env.WAFFO_STORE_ID ?? "";
  if ((!merchantId || !privateKey || !storeId)) return browser ? toPricingPage() : json({ ok: false, error: "portal_unavailable" }, 503);
  let row = null;
  try {
    row = await env.DB.prepare(
      "SELECT customer_id, tier, status FROM shipsite_entitlements WHERE customer_id = ?1 AND status = 'active'",
    ).bind(identity).first();
  } catch (error) {
    return json({ ok: false, error: "storage_unavailable", message: String(error?.message ?? error).slice(0, 200) }, 503);
  }
  if (!row) return browser ? toPricingPage() : json({ ok: false, error: "no_active_subscription" }, 403);
  let portalUrl;
  try {
    const client = new WaffoPancake({ merchantId, privateKey });
    const link = await client.auth.createCustomerPortalLink({ storeId, buyerIdentity: row.customer_id });
    portalUrl = link?.portalUrl ?? link?.url;
  } catch (error) {
    return json({ ok: false, error: "portal_unavailable", message: String(error?.message ?? error).slice(0, 200) }, 503);
  }
  if (!portalUrl) return json({ ok: false, error: "portal_unavailable" }, 503);
  if (wantsJson) return json({ ok: true, portalUrl });
  return new Response(null, { status: 302, headers: { Location: portalUrl, "Cache-Control": "no-store" } });
}

export async function apiResponse(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  // The paid cloud video lane (R2 direct upload + engine jobs). Signed paths
  // like /api/cloud/jobs/:id/ready must not lose their last segment, so the
  // cloud router sees the raw path first.
  const cloudAnswer = await cloudApiResponse(request, env, url.pathname, method, async () => {
    const cookie = request.headers.get("cookie")?.match(/(?:^|;\s*)shipsite_session=([^;]+)/);
    if (!cookie) return null;
    const email = await sessionEmailOf(cookie[1], env);
    if (!email) return null;
    const row = await env.DB.prepare(
      "SELECT tier FROM shipsite_entitlements WHERE customer_id = ? AND status = 'active'"
    ).bind(email).first();
    const plan = PLANS.find(p => p.id === row?.tier);
    return plan?.entitlements.cloud_transcribe_minutes ? { email, tier: plan.id } : null;
  });
  if (cloudAnswer) return cloudAnswer;

  // The platform's payment status probe: whether checkout could charge, and
  // which key set it would charge with, read from the key present (never from
  // a guessed value).
  if (path === "/api/pay/status") {
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    const liveKey = env.PAYMENT_PRIVATE_KEY || "";
    const testKey = env.PAYMENT_TEST_PRIVATE_KEY || "";
    const live = Boolean(liveKey) && !/test/i.test(liveKey);
    return json({ ok: true, keysBound: live ? Boolean(liveKey) : Boolean(testKey), mode: live ? "live" : "test" });
  }

  if (path === "/api/pay/plan") {
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    return json({
      ok: true,
      currency: "USD",
      sales_open: false,
      sales_note: "云端转写的结账尚未接通；本机流程免费，不需要账户。",
      plans: PLANS,
    });
  }

  if (path === "/api/pay/checkout") {
    // A signed-out visitor who presses buy first signs in, with this same
    // plan's checkout as the address to come back to, so the purchase they
    // started is not lost after the account step. Without sign-in on this
    // Worker (or for a non-browser caller) it answers as before.
    const identity = await subscriberIdentity(request, env);
    if (!identity && isBrowserNavigation(request) && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
      const back = `${path}${url.search || ""}`;
      return redirectWithCookies(`/api/auth/google/start?returnTo=${encodeURIComponent(back)}`);
    }
    // No sale is open. A visitor who opens this address gets a page explaining
    // the tiers and how to use the free lane, never raw JSON.
    return new Response(null, { status: 303, headers: { Location: "/pricing/#plans", "Cache-Control": "no-store" } });
  }

  if (path === "/api/auth/config") {
    // The header's sign-in control reads this: whether Google sign-in is set up
    // on this Worker (its client id and secret bound as vars/secrets).
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    const ready = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
    // The public answer carries readiness flags only.
    return json({ sign_in_ready: ready }, 200, { "Cache-Control": "no-store" });
  }

  if (path === "/api/pay/webhook") {
    if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "POST" });
    return payWebhook(request, env);
  }

  if (path === "/api/auth/google/start") {
    if (method !== "GET") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET" });
    return googleStart(request, env, url);
  }

  if (path === "/api/auth/google/callback") {
    if (method !== "GET") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET" });
    return googleCallback(request, env, url);
  }

  if (path === "/api/pay/portal") {
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    return payPortal(request, env);
  }

  if (path === "/api/_site/contact" || path === "/api/contact") {
    if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "POST" });
    return contact(request, env);
  }

  if (path === "/api/_site/stats") {
    // Real, last-7-day counts straight from the site's own event log: what the
    // pricing page shows beside the offer. No estimates, nothing invented.
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
    try {
      const { results } = await env.DB.prepare(
        "SELECT name, count(*) AS n FROM shipsite_events WHERE occurred_at > datetime('now','-7 day') GROUP BY name",
      ).all();
      const counts = Object.fromEntries((results ?? []).map((row) => [row.name, row.n]));
      return json(
        {
          ok: true,
          days: 7,
          pageViews: counts["page_view"] ?? 0,
          runsStarted: counts["task_start"] ?? 0,
          runsCompleted: counts["task_complete"] ?? 0,
        },
        200,
        { "Cache-Control": "public, max-age=300" },
      );
    } catch {
      return json({ ok: false, error: "storage_failed" }, 503);
    }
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
