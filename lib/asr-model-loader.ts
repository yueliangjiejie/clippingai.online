// Loader for the self-hosted Whisper model: patches window.fetch so
// transformers.js can read the decoder's byte parts as one file, and points
// the library at this site's own origin (/runtime/asr/...). The HF CDN is
// never contacted at run time.

const TOTAL_KNOWN: Record<string, number> = {
  // decoder_model_merged_quantized.onnx (q8) is served in byte parts; this is
  // its joined size, written by scripts/prepare-asr-model.mjs at build time.
  onnxBytes: 53_707_539,
};

let installed = false;

/** Install the fetch patch once, before the transformers.js import. */
export function installAsrModelFetch(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const m = url.match(/\/whisper-base\/(onnx\/[\w./-]+\.(?:onnx|onnx_data))\.part(\d+)$/);
    if (m) {
      const base = url.slice(0, url.length - `.part${m[2]}`.length);
      const manifestRes = await orig(`${base}.parts.json`, init);
      if (!manifestRes.ok) throw new Error(`parts manifest missing for ${base}`);
      const manifest = (await manifestRes.json()) as { count: number };
      const chunks: BlobPart[] = [];
      for (let i = 0; i < manifest.count; i++) {
        const part = await orig(`${base}.part${i}`, init);
        if (!part.ok) throw new Error(`part ${i} of ${base}: HTTP ${part.status}`);
        chunks.push(await part.arrayBuffer());
      }
      return new Response(new Blob(chunks), { status: 200 });
    }
    return orig(input as RequestInfo, init);
  };
}

/** The model id transformers.js resolves, plus its env settings. */
export function asrModelEnv(env: { remoteHost?: string; remotePathTemplate?: string; allowLocalModels?: boolean }): void {
  env.allowLocalModels = false;
  env.remoteHost = `${window.location.origin}/runtime/asr`;
  env.remotePathTemplate = "{model}/";
}

export const ASR_MODEL_ID = "whisper-base";
export const ASR_ONNX_BYTES = TOTAL_KNOWN.onnxBytes;
