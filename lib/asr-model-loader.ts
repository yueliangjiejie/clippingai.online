// Loader for the self-hosted Whisper model: patches window.fetch so
// transformers.js can read the decoder's byte parts as one file, and points
// the library at this site's own origin (/runtime/asr/...). The HF CDN is
// never contacted at run time.

let installed = false;

/** Install the fetch patch once, before the transformers.js import. */
export function installAsrModelFetch(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const m = url.match(/\/whisper-base\/(onnx\/[\w./-]+\.(?:onnx|onnx_data))(?:\.part(\d+))?$/);
    if (m) {
      const base = `${url.slice(0, url.length - m[0].length)}/whisper-base/${m[1]}`;
      const part = m[2];
      // A direct .partN request answers with that part alone; a request for
      // the whole file (transformers.js never knows about the split) joins it.
      if (part) {
        const res = await orig(`${base}.part${part}`, init);
        return new Response(await res.arrayBuffer(), { status: res.status, headers: res.headers });
      }
      const manifestRes = await orig(`${base}.parts.json`, init);
      if (!manifestRes.ok) return orig(input as RequestInfo, init); // not a split file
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
  // Self-hosted ONNX Runtime wasm: the library's default points at a CDN,
  // which this origin's cross-origin isolation refuses.
  const ort = env as typeof env & { backends?: { onnx?: { wasm?: { wasmPaths?: string } } } };
  ort.backends ??= {};
  ort.backends.onnx ??= {};
  ort.backends.onnx.wasm ??= {};
  ort.backends.onnx.wasm.wasmPaths = `${window.location.origin}/runtime/asr/ort/`;
}

export const ASR_MODEL_ID = "whisper-base";
