// Downloads the Whisper-base (q8) model at a pinned revision with pinned
// sha256 checksums, into dist/runtime/asr/whisper-base/ so the browser loads
// it from this site's own origin (never the HF CDN, which can refuse a
// workers.dev Referer). Files over 25 MB (Cloudflare's per-asset deploy
// limit) are written as byte parts the page joins with fetch + Blob.
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const REV = "64da57285918e20ea79ea5c88eed7197933abaa8";
const BASE = `https://huggingface.co/Xenova/whisper-base/resolve/${REV}/`;
const OUT = new URL("../dist/runtime/asr/whisper-base/", import.meta.url);
const MAX_PART = 24 * 1024 * 1024;

const FILES = [
  ["config.json", "d1d347fdb422e6347c2f843a90d375aa67ea3f4b3e20d2c3075f9a9f6243685b"],
  ["generation_config.json", "3bba359e33fdd6dc1c10f71846a477d339b0242f462f70ea1dd73274caa38d05"],
  ["preprocessor_config.json", "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],
  ["tokenizer_config.json", "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce"],
  ["tokenizer.json", "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566"],
  ["quantize_config.json", "15ed182b51e68a3a75c1c00d7b9c5464364cbc09b26e1baa840868c938dbad5f"],
  ["special_tokens_map.json", "e67ae3a0aaa99abcd9f187138e12db1f65c16a14761c50ef10eef2c174a7a691"],
  ["onnx/encoder_model_quantized.onnx", "3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9"],
  ["onnx/decoder_model_merged_quantized.onnx", "a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861"],
];

await mkdir(OUT, { recursive: true });
await mkdir(new URL("onnx/", OUT), { recursive: true });

for (const [file, sha] of FILES) {
  const res = await fetch(BASE + file);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash("sha256").update(buf).digest("hex");
  if (got !== sha) throw new Error(`${file}: sha256 ${got} != pinned ${sha}`);
  if (buf.length <= MAX_PART) {
    await writeFile(new URL(file, OUT), buf);
  } else {
    // Byte parts; the page fetches them in order and joins the Blob.
    for (let i = 0, o = 0; o < buf.length; i++, o += MAX_PART) {
      const part = buf.subarray(o, Math.min(o + MAX_PART, buf.length));
      await writeFile(new URL(`${file}.part${i}`, OUT), part);
    }
    await writeFile(
      new URL(`${file}.parts.json`, OUT),
      JSON.stringify({ bytes: buf.length, partBytes: MAX_PART, count: Math.ceil(buf.length / MAX_PART) })
    );
  }
  console.log(`${file}: ${buf.length} bytes, sha256 ok`);
}
// The ONNX Runtime wasm pair ships inside the installed package: copy it to
// the same self-hosted root so no runtime request leaves this origin (the
// library's default points at a CDN, which cross-origin isolation refuses).
const ORT_OUT = new URL("../ort/", OUT);
await mkdir(ORT_OUT, { recursive: true });
for (const f of [
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
]) {
  await copyFile(new URL(`../node_modules/onnxruntime-web/dist/${f}`, import.meta.url), new URL(f, ORT_OUT));
}
console.log("ASR model prepared under dist/runtime/asr/");
