import { DurableObject } from "cloudflare:workers";

const PORT = 8080;

export class ClipRenderer extends DurableObject {
  starting;

  async start() {
    const container = this.ctx.container;
    if (!container.running) {
      container.start({
        enableInternet: true,
        env: {
          AI_CUT_AUTH_MODE: "token",
          AI_CUT_PUBLIC_ORIGIN: "https://clippingai.online",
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
        },
      });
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
    if (!["/", "/health", "/site.css", "/tool-embed.js", "/workbench-theme.css", "/app", "/app/captions", "/tools/ai-video-clipper/", "/tools/auto-captions/"].includes(url.pathname)
        && !/^\/(auth|clips|jobs|templates|usage)(?:\/|$)/.test(url.pathname)) {
      return Response.json({ detail: "页面不存在" }, { status: 404 });
    }
    if (Number(request.headers.get("content-length")) > 85 * 1024 * 1024) {
      return Response.json({ detail: "当前内测上传上限为 80 MB" }, { status: 413 });
    }
    try {
      return await env.RENDERER.getByName("primary").fetch(request);
    } catch {
      return Response.json({ detail: "服务暂不可用，请稍后重试" }, {
        status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" },
      });
    }
  },
};
