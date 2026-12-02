import { bindings, defineConfig, defineContainer, exports } from "cf/config";

const renderer = defineContainer({
  name: "clippingai-renderer",
  image: {
    dockerfile: "./Dockerfile",
    buildVars: process.env.CLIPPINGAI_BUILD_PROXY ? {
      HTTP_PROXY: process.env.CLIPPINGAI_BUILD_PROXY,
      HTTPS_PROXY: process.env.CLIPPINGAI_BUILD_PROXY,
    } : {},
  },
  instanceType: "standard-2",
  maxInstances: 1,
});

export default defineConfig({
  accountId: "1d32a1e527edae3d8e8de86eb13782b7",
  worker: {
    name: "clippingai",
    entrypoint: "./cloudflare/worker.js",
    compatibilityDate: "2026-12-02",
    domains: ["clippingai.online"],
    workersDev: false,
    env: {
      RENDERER: bindings.durableObject({ worker: "clippingai", exportName: "ClipRenderer" }),
      R2_ACCOUNT_ID: bindings.text("1d32a1e527edae3d8e8de86eb13782b7"),
      R2_BUCKET: bindings.text("clippingai"),
      R2_ACCESS_KEY_ID: bindings.secret(),
      R2_SECRET_ACCESS_KEY: bindings.secret(),
      AI_CUT_TOKEN_SECRET: bindings.secret(),
      AI_CUT_LOGIN_PASSWORD_HASH: bindings.secret(),
    },
    exports: {
      ClipRenderer: exports.durableObject({ storage: "sqlite", container: renderer }),
    },
  },
  containers: [renderer],
});
