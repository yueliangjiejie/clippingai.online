import { DurableObject } from "cloudflare:workers";

const PORT = 8080;
const COOKIE = "ai_cut_session";
const ORIGIN = "https://clippingai.online";
const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";
const SESSION_TTL = 86400;
const LOGIN_PANEL_OLD = '<section id="loginPanel" hidden style="max-width:480px;margin:40px auto"><h2>Sign in to ClippingAI</h2><p class="muted">Enter your access password to open the workspace.</p><form id="loginForm"><label>Access password<input id="loginPassword" type="password" autocomplete="current-password" required maxlength="256" style="width:100%"></label><button id="loginButton">Sign in</button><p id="loginMessage" role="status"></p></form></section>';
const LOGIN_PANEL_NEW = '<section id="loginPanel" hidden style="max-width:480px;margin:40px auto"><h2>Sign in to ClippingAI</h2><p class="muted">Use your Google account to open the workspace.</p><a href="/auth/login" id="loginButton" class="link">Continue with Google</a><form id="loginForm" hidden></form><p id="loginMessage" role="status"></p></section>';

const b64url = (bytes) => {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const jsonB64 = (value) => b64url(new TextEncoder().encode(JSON.stringify(value)));

async function signSession(secret, sub) {
  const issued = Math.floor(Date.now() / 1000);
  const payload = jsonB64({ v: 1, sub, iat: issued, exp: issued + SESSION_TTL });
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return `${payload}.${b64url(sig)}`;
}

function subscriberSet(env) {
  return new Set(
    (env.AI_CUT_SUBSCRIBERS || "").split(",").map((s) => s.trim()).filter(Boolean)
  );
}

function isAllowedSub(env, sub) {
  // An empty allowlist means nobody can sign in — fail closed during setup.
  return subscriberSet(env).has(String(sub));
}

async function verifyGoogleCode(code, env, request) {
  const url = new URL(request.url);
  const redirectUri = `${ORIGIN}/auth/callback`;
  const body = new URLSearchParams({
    code,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const tokenRes = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!tokenRes.ok) throw new Error(`Google token exchange failed: ${tokenRes.status}`);
  const token = await tokenRes.json();
  if (!token.access_token) throw new Error("Google did not return an access token");
  const infoRes = await fetch(GOOGLE_USERINFO, {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!infoRes.ok) throw new Error(`Google userinfo failed: ${infoRes.status}`);
  const info = await infoRes.json();
  if (!info.sub || !/^[0-9]{1,100}$/.test(String(info.sub))) {
    throw new Error("Google account id is not usable as a session subject");
  }
  return info;
}

function htmlPage(title, message, ok) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0c1420;color:#e6edf5;display:grid;place-items:center;min-height:100vh;margin:0}.card{max-width:460px;text-align:center;padding:32px;border:1px solid #1e3a5f;border-radius:16px;background:#111d2c}h1{font-size:20px}p{line-height:1.6;color:#9fb3c8}a{color:#38bdf8}</style></head><body><div class="card"><h1>${title}</h1><p>${message}</p><p><a href="/">Back to ClippingAI</a></p></div></body></html>`, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export class ClipRenderer extends DurableObject {
  starting;

  async start() {
    const container = this.ctx.container;
    const env = {
      // The container keeps enforcing HMAC sessions; the Worker issues them
      // after Google sign-in. Token mode stays on so unauthenticated API calls
      // are still rejected inside the container.
      AI_CUT_AUTH_MODE: "token",
      AI_CUT_PUBLIC_ORIGIN: ORIGIN,
      AI_CUT_TOKEN_SECRET: this.env.AI_CUT_TOKEN_SECRET,
      AI_CUT_LOGIN_PASSWORD_HASH: this.env.AI_CUT_LOGIN_PASSWORD_HASH,
      AI_CUT_LOGIN_USER_ID: "owner",
      AI_CUT_STORAGE: "r2",
      AI_CUT_MAX_UPLOAD_BYTES: String(80 * 1024 * 1024),
      R2_ACCOUNT_ID: this.env.R2_ACCOUNT_ID,
      R2_BUCKET: this.env.R2_BUCKET,
      R2_ACCESS_KEY_ID: this.env.R2_ACCESS_KEY_ID,
      R2_SECRET_ACCESS_KEY: this.env.R2_SECRET_ACCESS_KEY,
      DEEPSEEK_API_KEY: this.env.DEEPSEEK_API_KEY || "",
      DEEPSEEK_MODEL: this.env.DEEPSEEK_MODEL || "deepseek-flash",
      AI_CUT_PLATFORM_AI_DAILY_LIMIT: this.env.AI_CUT_PLATFORM_AI_DAILY_LIMIT || "200",
    };
    if (!container.running) {
      container.start({ enableInternet: true, env });
    }
    await container.setInactivityTimeout(5 * 60 * 1000);
    for (let attempt = 0; attempt < 150; attempt++) {
      try {
        const response = await container.getTcpPort(PORT).fetch("http://container/health", {
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        // Only retry readiness probes, never retry user writes here.
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw new Error("Container readiness timed out");
  }

  async fetch(request) {
    this.starting ??= this.start().finally(() => { this.starting = undefined; });
    await this.starting;
    await this.ctx.storage.setAlarm(Date.now() + 30_000);
    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    const forwarded = new Request(url, request);
    forwarded.headers.delete("host");
    const response = await this.ctx.container.getTcpPort(PORT).fetch(forwarded);
    const result = new Response(response.body, response);
    result.headers.set("Cache-Control", "no-store");
    result.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    result.headers.set("X-Content-Type-Options", "nosniff");
    return result;
  }

  async alarm() {
    if (!this.ctx.container.running) return;
    try {
      const response = await this.ctx.container.getTcpPort(PORT).fetch("http://container/health", {
        signal: AbortSignal.timeout(3000),
      });
      const status = await response.json();
      if (status.active_jobs > 0) {
        await this.ctx.container.setInactivityTimeout(5 * 60 * 1000);
        await this.ctx.storage.setAlarm(Date.now() + 30_000);
      }
    } catch {
      // Recovery is explicit through the authenticated retry endpoint.
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/favicon.ico") return new Response(null, { status: 204 });

    // Google OAuth: start
    if (url.pathname === "/auth/login") {
      if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
        return Response.json({ detail: "Google sign-in is not configured" }, { status: 503 });
      }
      const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
      const params = new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        redirect_uri: `${ORIGIN}/auth/callback`,
        response_type: "code",
        scope: "openid email",
        state,
        prompt: "select_account",
        access_type: "online",
      });
      const response = new Response(null, {
        status: 302,
        headers: { Location: `${GOOGLE_AUTH}?${params.toString()}`, "Cache-Control": "no-store" },
      });
      response.headers.append("Set-Cookie", `ai_cut_oauth_state=${state}; HttpOnly; Secure; SameSite=Lax; Max-Age=600; Path=/auth`);
      return response;
    }

    // Google OAuth: callback
    if (url.pathname === "/auth/callback") {
      const expected = (request.headers.get("cookie") || "")
        .split(";").map((s) => s.trim()).find((s) => s.startsWith("ai_cut_oauth_state="))?.split("=")[1];
      const state = url.searchParams.get("state");
      const clearState = "ai_cut_oauth_state=; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Path=/auth";
      if (!state || state !== expected) {
        const r = htmlPage("Sign-in failed", "The sign-in request expired. Please try again.", false);
        r.headers.append("Set-Cookie", clearState);
        return r;
      }
      const code = url.searchParams.get("code");
      if (!code) {
        const r = htmlPage("Sign-in failed", "Google did not return an authorization code.", false);
        r.headers.append("Set-Cookie", clearState);
        return r;
      }
      let info;
      try {
        info = await verifyGoogleCode(code, env, request);
      } catch (e) {
        const r = htmlPage("Sign-in failed", String(e.message || e).replace(/[<>&]/g, ""), false);
        r.headers.append("Set-Cookie", clearState);
        return r;
      }
      if (!env.AI_CUT_TOKEN_SECRET) {
        return htmlPage("Sign-in failed", "Session signing is not configured.", false);
      }
      if (!isAllowedSub(env, info.sub)) {
        return htmlPage(
          "No active subscription",
          `Your Google account is signed in but does not have an active subscription yet. Send this Google sub to the owner to be added: ${String(info.sub)}`,
          false
        );
      }
      const token = await signSession(env.AI_CUT_TOKEN_SECRET, String(info.sub));
      const response = new Response(null, {
        status: 302,
        headers: { Location: "/", "Cache-Control": "no-store" },
      });
      response.headers.append("Set-Cookie", clearState);
      response.headers.append("Set-Cookie",
        `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL}; Path=/`);
      return response;
    }

    if (url.pathname === "/auth/status") {
      const cookie = request.headers.get("cookie") || "";
      const token = cookie.split(";").map((s) => s.trim()).find((s) => s.startsWith(`${COOKIE}=`))?.split("=")[1];
      return Response.json({
        requires_login: true,
        authenticated: Boolean(token),
        provider: "google",
        deployment: true,
      }, { headers: { "Cache-Control": "no-store" } });
    }

    if (url.pathname === "/auth/logout" || (url.pathname === "/auth/session" && request.method === "DELETE")) {
      const clear = `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Path=/`;
      if (url.pathname === "/auth/session") {
        const response = new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
        response.headers.append("Set-Cookie", clear);
        return response;
      }
      const response = new Response(null, { status: 302, headers: { Location: "/", "Cache-Control": "no-store" } });
      response.headers.append("Set-Cookie", clear);
      return response;
    }

    if (!["/", "/health", "/privacy", "/terms"].includes(url.pathname) && !/^\/(auth|clips)(?:\/|$)/.test(url.pathname)) {
      return Response.json({ detail: "Page not found" }, { status: 404 });
    }
    if (Number(request.headers.get("content-length")) > 85 * 1024 * 1024) {
      return Response.json({ detail: "Uploads are limited to 80 MB during the private beta" }, { status: 413 });
    }
    try {
      const response = await env.RENDERER.getByName("clippingai-v2").fetch(request);
      if (url.pathname === "/" && response.headers.get("content-type")?.includes("text/html")) {
        const html = await response.text();
        if (html.includes(LOGIN_PANEL_OLD)) {
          const headers = new Headers(response.headers);
          headers.delete("content-length");
          return new Response(html.replace(LOGIN_PANEL_OLD, LOGIN_PANEL_NEW), {
            status: response.status, statusText: response.statusText, headers,
          });
        }
      }
      return response;
    } catch {
      return Response.json({ detail: "Service temporarily unavailable. Please try again shortly." }, {
        status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" },
      });
    }
  },
};
