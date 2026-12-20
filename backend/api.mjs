// The site's own API, imported by worker.mjs. Nothing regenerates this file:
// it is the site's code, bundled by wrangler with the Worker.
//
// What it answers:
//   GET  /api/pay/plan           the tiers and what each one includes (free and paid)
//   GET  /api/pay/checkout       verified recurring products only
//   POST /api/_site/contact      the contact form's message, kept in the site's D1
//   POST /api/_site/events       the site's own event route (analytics the owner connected)
//   POST /api/cloud/transcribe   the paid cloud video lane; 503 until the keys exist
//   POST /api/pay/webhook        the provider's (Waffo) webhook: verify, store, grant the plan
//   GET  /api/pay/portal         the provider's billing portal for a signed-in subscriber
//
// Anything else under /api answers 404 as JSON, never as a page's HTML.

/** The tiers the pricing page sells, with the allowances its copy states. */
import { cloudApiResponse, engineOnline } from "./cloud.mjs";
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
    price_usd: 9,
    intro_usd: 4,
    intro_days: 30,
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
    price_usd: 90,
    period: "year",
    monthly_usd: 7.5,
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
    price_usd: 19,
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
    price_usd: 190,
    period: "year",
    monthly_usd: 15.83,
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

const subscriptionEvents = ["subscription.activated","subscription.renewed","subscription.recovered","subscription.plan_changed"];
const requiredEvents = [...subscriptionEvents, "subscription.canceled", "refund.succeeded"];

function merchant(env) {
  return new WaffoPancake({merchantId:env.WAFFO_MERCHANT_ID, privateKey:env.WAFFO_PRIVATE_KEY,
    environment:env.SHIPSITE_ENVIRONMENT==="production" ? "prod" : "test"});
}

// Never advertise a SKU until the store, exact recurring price, notices and renderer agree.
export async function offers(env, client) {
  if (!env.WAFFO_PRICE_MAP || !env.WAFFO_STORE_ID || !env.WAFFO_MERCHANT_ID || !env.WAFFO_PRIVATE_KEY ||
      !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.NEXT_PUBLIC_SITE_URL) return {};
  try {
    if (!await engineOnline(env)) return {};
    const ids=JSON.parse(env.WAFFO_PRICE_MAP);
    const live=env.SHIPSITE_ENVIRONMENT==="production";
    const {data,errors}=await (client ?? merchant(env)).graphql.query({
      query:`query ($id:String!) {
        store(id:$id) { id prodEnabled storeWebhooks { channel url testMode events } }
        subscriptionProducts(storeId:$id) { id billingPeriod status hasProdVersion metadata prices { currency priceInfo { amount trialAmount } } }
      }`, variables:{id:env.WAFFO_STORE_ID}
    });
    const store=data?.store;
    if (errors?.length || store?.id!==env.WAFFO_STORE_ID || (live && !store.prodEnabled)) return {};
    const notices=store.storeWebhooks.filter(h=>h.channel==="http" && h.testMode===!live &&
      h.url===env.NEXT_PUBLIC_SITE_URL+"/api/pay/webhook");
    if (!requiredEvents.every(event=>notices.some(h=>h.events.includes(event)))) return {};
    const result={};
    for (const plan of PLANS.filter(p=>p.price_usd>0)) {
      const product=data.subscriptionProducts.find(p=>p.id===ids[plan.id]);
      const price=product?.prices?.find(p=>p.currency==="USD")?.priceInfo;
      if (product?.status==="active" && (!live || product.hasProdVersion) && product.billingPeriod===plan.billing &&
          Number(price?.amount)===plan.price_usd && (!plan.intro_days ||
          (Number(price.trialAmount)===plan.intro_usd && Number(product.metadata?.trialDays)===plan.intro_days)))
        result[plan.id]=product.id;
    }
    return result;
  } catch { return {}; }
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
    event = verifyWebhook(raw, signature, {
      environment,
      publicKey: environment === "test" ? env.WAFFO_WEBHOOK_TEST_PUBLIC_KEY : undefined,
    });
  } catch {
    return json({ ok: false, error: "invalid_signature" }, 400);
  }
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);

  const eventType = String(event?.eventType ?? event?.type ?? "").trim();
  const eventId = String(event?.eventId ?? event?.id ?? "").trim();
  const time = Number(event?.timestamp);
  const ms = Number.isFinite(time) ? (time < 1e12 ? time * 1000 : time) : Date.parse(event?.timestamp);
  if (!eventType || !eventId || !Number.isFinite(new Date(ms).getTime()) || (event.mode && event.mode !== environment)) {
    return json({ok:false,error:"invalid_event"},400);
  }
  const occurredAt = new Date(ms).toISOString();
  if (!env.WAFFO_STORE_ID || event.storeId!==env.WAFFO_STORE_ID || event.mode!==environment)
    return json({ok:false,error:"wrong_store_or_mode"},400);
  const data=event.data;
  const customerId=data?.merchantProvidedBuyerIdentity;
  const tier=data?.orderMetadata?.shipsite_tier_id;
  const order=String(data?.orderId ?? "");
  const plan=PLANS.find(p=>p.id===tier && p.price_usd>0);
  const grant=subscriptionEvents.includes(eventType) && !!plan;
  const end=Date.parse(data?.currentPeriodEnd);
  if (grant && (!order || typeof customerId!=="string" || !customerId.trim() || !Number.isFinite(end) ||
      data.currency!=="USD" || data.billingPeriod!==plan.billing))
    return json({ok:false,error:"invalid_subscription"},400);
  const refunded=eventType==="refund.succeeded" && Number(data?.originalChargedAmount)>0 &&
    Number(data.refundedAmount)>=Number(data.originalChargedAmount);
  // A payment and a cancellation can share the same entity ID. Keep the
  // receipt and the entitlement in one transaction, including on retries.
  const statements = [env.DB.prepare(
    "INSERT INTO shipsite_payment_events (id,provider,event_type,payload,occurred_at) VALUES (?,'waffo',?,?,?) ON CONFLICT(id) DO NOTHING"
  ).bind(eventType+":"+eventId,eventType,raw,occurredAt)];
  if (customerId && order && grant) {
    statements.push(env.DB.prepare(
      `INSERT INTO shipsite_entitlements (customer_id,tier,status,order_id,updated_at,expires_at)
       SELECT ?,?,'active',?,?,? WHERE changes()=1 AND NOT EXISTS (
         SELECT 1 FROM shipsite_payment_events WHERE occurred_at>=?
           AND event_type IN ('subscription.canceled','refund.succeeded')
           AND json_extract(payload,'$.data.orderId')=?
           AND (event_type='subscription.canceled' OR (
             CAST(json_extract(payload,'$.data.originalChargedAmount') AS REAL)>0 AND
             CAST(json_extract(payload,'$.data.refundedAmount') AS REAL)>=CAST(json_extract(payload,'$.data.originalChargedAmount') AS REAL)))
       )
       ON CONFLICT(customer_id) DO UPDATE SET tier=excluded.tier,status='active',
         order_id=excluded.order_id,updated_at=excluded.updated_at,expires_at=excluded.expires_at
       WHERE excluded.updated_at > shipsite_entitlements.updated_at`
    ).bind(customerId,tier,order,occurredAt,new Date(end).toISOString(),occurredAt,order));
  } else if (order && (refunded || eventType==="subscription.canceled")) {
    statements.push(env.DB.prepare(
      `UPDATE shipsite_entitlements SET status=?,updated_at=?
       WHERE order_id=? AND updated_at<=? AND changes()=1`
    ).bind(refunded?"refunded":"canceled",occurredAt,order,occurredAt));
  }
  try {
    const [receipt,effect] = await env.DB.batch(statements);
    if (!receipt.meta.changes) return json({ok:true,duplicate:true});
    return json({ok:true,stored:true,granted:grant && !!effect?.meta.changes});
  } catch {
    return json({ok:false,error:"storage_unavailable"},503);
  }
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

async function subscriberIdentity(request, env) {
  const match = (request.headers.get("cookie") ?? "").match(/(?:^|;\s*)shipsite_session=([^;]+)/);
  return match ? sessionEmailOf(match[1], env) : null;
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
  const path = typeof value === "string" && !value.includes("\\") ? value : "";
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
    email = claims?.email_verified === true && typeof claims.email === "string" ? claims.email : null;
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
      "SELECT customer_id, tier, status FROM shipsite_entitlements WHERE customer_id = ?1 AND status = 'active' AND datetime(expires_at)>datetime('now')",
    ).bind(identity).first();
  } catch (error) {
    return json({ ok: false, error: "storage_unavailable", message: String(error?.message ?? error).slice(0, 200) }, 503);
  }
  if (!row) return browser ? toPricingPage() : json({ ok: false, error: "no_active_subscription" }, 403);
  let portalUrl;
  try {
    const client = merchant(env);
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
      "SELECT tier FROM shipsite_entitlements WHERE customer_id = ? AND status = 'active' AND datetime(expires_at)>datetime('now')"
    ).bind(email).first();
    const plan = PLANS.find(p => p.id === row?.tier);
    return plan?.entitlements.cloud_transcribe_minutes ? { email, tier: plan.id, minutes: plan.entitlements.cloud_transcribe_minutes } : null;
  });
  if (cloudAnswer) return cloudAnswer;

  // The platform's payment status probe: whether checkout could charge, and
  // which key set it would charge with, read from the key present (never from
  // a guessed value).
  if (path === "/api/pay/status") {
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    const liveKey = env.WAFFO_PRIVATE_KEY || env.PAYMENT_PRIVATE_KEY || "";
    const testKey = env.PAYMENT_TEST_PRIVATE_KEY || "";
    const live = Boolean(liveKey) && env.SHIPSITE_ENVIRONMENT==="production";
    return json({ ok: true, keysBound: Boolean(liveKey || testKey), mode: live ? "live" : "test" });
  }

  if (path === "/api/pay/plan") {
    if (method !== "GET" && method !== "HEAD") return json({ ok: false, error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
    const tiers=Object.keys(await offers(env));
    return json({ok:true,currency:"USD",sales_open:tiers.length>0,available_tiers:tiers,plans:PLANS});
  }

  if (path === "/api/pay/checkout") {
    if (method!=="GET") return json({error:"method_not_allowed"},405);
    const tier=url.searchParams.get("tier");
    const plan=PLANS.find(p=>p.id===tier && p.price_usd>0);
    // A browser opening the link keeps the existing redirect flow; the page's
    // own fetch gets a distinguishable JSON answer instead of a redirect.
    const browser=isBrowserNavigation(request);
    const back=()=>browser ? redirectWithCookies("/pricing/?checkout=unavailable#plans") : json({ok:false,error:"error",reason:"invalid_plan"},400);
    if (!plan || !env.WAFFO_PRICE_MAP) return back();
    const productId=(await offers(env))[tier];
    if (!productId) return back();
    const identity=await subscriberIdentity(request,env);
    if (!identity) {
      if (browser) return redirectWithCookies("/api/auth/google/start?returnTo="+encodeURIComponent(path+"?tier="+tier));
      return json({ok:false,error:"login_required"},401);
    }
    const active=await env.DB.prepare("SELECT 1 FROM shipsite_entitlements WHERE customer_id=? AND status='active' AND datetime(expires_at)>datetime('now')").bind(identity).first();
    if (active) return browser ? redirectWithCookies("/api/pay/portal")
      : json({ok:true,url:new URL("/api/pay/portal",url).href});
    try {
      const {checkoutUrl}=await merchant(env).checkout.authenticated.create({
        productId, currency:"USD", buyerIdentity:identity, buyerEmail:identity, lockBuyerEmail:true,
        withTrial:!!plan.intro_days, metadata:{shipsite_tier_id:tier}, successUrl:env.NEXT_PUBLIC_SITE_URL+"/?checkout=return",
      });
      if (new URL(checkoutUrl).protocol!=="https:") return back();
      return browser ? redirectWithCookies(checkoutUrl) : json({ok:true,url:checkoutUrl});
    } catch {
      return browser ? redirectWithCookies("/pricing/?checkout=unavailable#plans") : json({ok:false,error:"error",reason:"timeout_or_network"},502);
    }
  }

  if (path === "/api/auth/me" && method==="GET") {
    const email=await subscriberIdentity(request,env);
    if (!email) return json({signedIn:false});
    const row=await env.DB.prepare("SELECT tier FROM shipsite_entitlements WHERE customer_id=? AND status='active' AND datetime(expires_at)>datetime('now')").bind(email).first();
    return json({signedIn:true,user:{email},plan:row?.tier ?? "free",subscription:!!row});
  }
  if (path === "/api/auth/logout" && method==="POST") {
    if (request.headers.get("origin")!==url.origin) return json({error:"origin_mismatch"},403);
    return json({ok:true},200,{"Set-Cookie":cookieHeader("shipsite_session","",0)});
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
 * In production, www and the Worker's own workers.dev host answer 301 to the site's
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
  const isWww = url.hostname === `www.${targetUrl.hostname}`;
  if (!url.hostname.endsWith(".workers.dev") && !isWww) return null;
  if (isWww && request.method !== "GET" && request.method !== "HEAD") return null;
  if (targetUrl.hostname === url.hostname) return null;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return null;
  const path = slashRedirectFor(request, url)?.headers.get("Location") ?? url.pathname + url.search;
  return new Response(null, {
    status: 301,
    headers: {
      Location: targetUrl.origin + path,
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
