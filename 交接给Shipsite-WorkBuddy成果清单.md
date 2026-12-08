# 交接给 Shipsite：WorkBuddy 已完成的成果清单

日期：2026-12-07。背景：分工不变——Shipsite 管营销/定价/SEO 页面并把那套页面真正部署上线；WorkBuddy 管云端工作台，两条线互补。本文件把 WorkBuddy 已做好的能力/契约交给 Shipsite，供其整合时对接使用，不是生产权转移，也不是部署指令。

## 一、WorkBuddy 已完成、可交接的能力

### 1. 云端处理引擎（FastAPI，`app.py`，线上已运行）
- `POST /clips`：长视频切片。multipart 字段：`video`、可选 `transcript`、`dry_run`、`burn_subtitles`、`mode=quick_cut|caption`、`suggestion_provider=local_rules|deepseek|local_semantic`、`language=zh|en`、`rights`（JSON 字符串）、`allow_experimental_semantic`、`ai_api_key`（BYOK）。
  - 返回：`{id, status:"queued", status_url:"/clips/{id}"}`。
  - 权利确认 `RightsConfirmation` 为必填，校验失败 422；文件类型 mp4/mov/m4v/mkv/webm，超限 415/413。
  - 云端额度：`ai_keys.resolve(ai_api_key)`；平台 key 超额度 429 `NO_SHARED_AI_ALLOWANCE`，BYOK 免额度。
- `POST /clips/{id}/render`：确认切片（cuts）后渲染；`/clips/{id}/bundle` 下载 MP4+SRT+配置清单 ZIP；`/clips/{id}/download/{clip_id}`、`/clips/{id}/media/{clip_id}`。
- `POST /jobs`：字幕/口播；`POST /jobs/{id}/render`（ReviewRequest：cuts + word_edits + optional packaging）、`/jobs/{id}/review`、`/jobs/{id}/subtitles|preview|download|source|transcript`、`POST /jobs/{id}/retry`、`POST /jobs/{id}/music`。
- `POST /clips/import-url`、直链导入（公开 HTTPS 视频文件、拒内网/跳转、80MB 上限）。
- 处理流程：本地 faster-whisper base ASR → 候选 → 人工纠字/审核 → FFmpeg 9:16 烧字幕 → MP4/SRT/ZIP。任务归属校验、可恢复、人工重试。

### 2. 身份与额度（线上已运行）
- Google OAuth 登录：`/auth/login` → Google → `/auth/callback`；`/auth/status`、`/auth/session`、`/auth/logout`。
- 订阅者白名单（`AI_CUT_SUBSCRIBERS`，Google sub 数字）；按 sub 的每日分析额度，BYOK（用户自带 DeepSeek key）免额度。
- 会话签名 `AI_CUT_TOKEN_SECRET`；token 模式 Bearer + 资源归属校验。

### 3. 边缘网关与页面（`cloudflare/worker.js` + `cloudflare/pages.js`）
- 路由白名单：`/`、`/health`、`/privacy`、`/terms`、`/auth/*`、`/clips/*`；静态页 `/features`、`/pricing` 由 Worker 直接返回，不唤醒容器。
- 首页按登录态分流（未登录营销页 / 已登录工作台）；BYOK 注入脚本；上传 80MB 限制。
- `scripts/sync_worker_bundle.py`：改 `worker.js`/`pages.js` 后必须运行，把二者内联生成 `.cloudflare/output/.../bundle/index.js`（部署产物）。
- 已删除页脚 `href="/app"` 坏链（原指向 404），并同步 bundle。

### 4. 存储与运维
- 私有 R2 存储 + 签名下载；`.env.example` 与 `DEPLOYMENT.md` 记录 Cloudflare 前置条件。
- 现有部署：Dockerfile、compose.yaml、Cloudflare Worker/Container 网关。

### 5. 内容与规格文档
- 英文营销/定价页（`pages.js` 的 HOME/FEATURES/PRICING）、`海外用户调研与英文化规格.md`、`Clipbait对标与首版验收.md`、`未完成清单.md`、`WorkBuddy与Shipsite内容梳理.md`。

## 二、Shipsite 侧待整合项（站主决策：以 Shipsite 为准）
- 营销/定价/SEO 页面以 Shipsite 的 Next.js 站（`content/*.json` + `app/sitemap.ts` + `app/robots.ts`）为对外权威口径。
- Shipsite 的 `/api/cloud/transcribe` 目前是 503 空壳；契约以帝江已写的为准，WorkBuddy 不另定义。
- Shipsite 待修：2 处中文残留（components/Layout.tsx、PageRenderer.tsx）、6 项 QA 阻断（320px 溢出、真实可下载 MP4、「已选入导出」无文件）、runner `npm ci` 平台故障。
- 路径口径需统一：Shipsite 用尾斜杠（`/pricing/`），线上现用无斜杠（`/pricing`）；sitemap/robots 要按最终线上路径生成，避免 404 死链。

## 三、边界（分工不变）
- 交接 = 把 WorkBuddy 已做好的能力与契约交给 Shipsite 整合使用；不是生产权转移，不是 WorkBuddy 退出云端工作台。
- 分工不变：Shipsite 管营销/定价/SEO 并把那套页面部署上线；WorkBuddy 继续管云端工作台（/clips、/jobs），两条线互补、不互相重建。
- 真正上线、域名绑定、生产决策按 Shipsite 流程推进，需站主明确指令。
- 防覆盖边界保持：Shipsite 不写 GitHub 主仓库、不路由到未获授权的域名；WorkBuddy 不并行维护第二套营销站。
