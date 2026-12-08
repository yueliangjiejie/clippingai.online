# WorkBuddy × Shipsite 内容梳理与衔接建议

更新：2026-12-07。目的：梳理两边各自做了什么、重叠在哪、接缝在哪、如何衔接。不改代码、不动生产、不推送。

## 一、两个工作区（同一个仓库的两个分叉 checkout）

远端：`https://github.com/yueliangjiejie/clippingai.online.git`，`origin/main` 停在 `a344e75`（ShipSite build check workflow）。

| 目录 | HEAD | 领先远端 | 角色 |
|---|---|---|---|
| `/Users/yguyg/WorkBuddy/clippingai.online` | `2e8e9ae` | 11 | **线上版源码**：英文化、Google 登录、营销页、BYOK、每日额度 |
| `.../ObsidianVaults/.../视频剪辑/AI快剪验证` | `6f22c8f` | 4 | 旧副本：中文工具页集成 + Shipsite 深蓝/暖黄视觉 |

两边都未 push，远端落后。线上英文版由第一份部署而来。

另有一份 Shipsite 独立源码工作区的代码包 `ver_e5daaa88-c57`（145 文件，Next.js），已归档在 `源码存档/dijiang-ver_e5daaa88-c57/`（Obsidian 副本内）。

## 二、两边各自做了什么

### WorkBuddy 版（线上，clippingai.online）

- **站点**：全英文营销站（`lang=en`），首页 `/`、Features `/features`、Pricing `/pricing`、Privacy `/privacy`、Terms `/terms` 由 Worker 静态返回（`cloudflare/pages.js`），不唤醒容器；实测这些页面 200。
- **身份**：Google OAuth 登录（`/auth/login` 302 到 Google）、订阅者白名单、按 sub 的每日分析额度、BYOK（自带 DeepSeek key 免额度）。
- **工作台**：登录后在 `/` 上分流——signed-out 见营销首页，signed-in 见容器返回的 `web/index.html` 工作台（转录→候选→纠字→9:16 导出）。
- **云端引擎**（`app.py`）：`/jobs`（字幕）、`/clips`（切片）两组真实处理 API，含试听、纠字、审核、渲染、MP4/SRT/ZIP 下载、重试；ASR 本地跑，DeepSeek 语义候选可选。
- **运维**：私有 R2 存储 + 签名下载、Cloudflare Worker/Container 网关、健康与用量接口。
- **定价口径**（`/pricing`）：Free 有平台 AI 每日额度 + BYOK；Pro/Team 均 Coming soon / Join the waitlist。输入上限 80 MB（private beta）。

### Shipsite 版（帝江，prj_8769103f-79c）

- **站点**：Next.js 16 + Cloudflare Workers（OpenNext），独立 D1（preview/production），workers.dev 预览地址 `shipsite-site-prj-8769103f-79c-ai-preview.yueliangjiejie520.workers.dev`；**未接 clippingai.online**，production_url 为空。
- **页面**：营销站 + 定价 + SEO（llms.txt/llms-full.txt/sitemap/robots）+ Account/Checkout/Contact/Cookies/Privacy/Refund/Terms；英文化基本完成（`content/*.json`，仅 Layout.tsx/PageRenderer.tsx 少量中文残留）。
- **StudioBench**（免费本机档）：浏览器内四步——本机 whisper-base 转写 → 四项打分 → 9:16 裁剪 → WebCodecs/mediabunny 导出；文件不上传、不登录、不计数。
- **定价口径**（`content/pricing.json`）：Free（本机、≤30 分钟、逐条导出）+ Starter（$12/月或 $120/年，120 云分钟、≤90 分钟、批量导出）。「Starter 云选项」是**概念/占位**——`backend/api.mjs` 的 `/api/cloud/transcribe` 是 503 空壳（无 key、无登录），结账 303 跳定价页，未真正售卖。
- **API**：`/api/pay/plan|status|checkout`、`/api/_site/contact`（D1）、`/api/_site/events`、`/api/cloud/transcribe`（503）。
- **质量状态**：最近一次 QA（`ver_ee8353db-1f0`）6 项阻断未过：320px 套餐区溢出、假 MP4 导出（文件行先画、无真实可下载 blob）、「已选入导出」无文件；最新部署尝试卡在 runner 的 `npm ci`。平台侧问题，已上报 Shipsite 运维。

## 三、重叠与冲突面

| 维度 | WorkBuddy | Shipsite | 结论 |
|---|---|---|---|
| 域名 | clippingai.online（生产） | 域名计划里也写了 clippingai.online，autoGoLive=true，但 routeStatus=dns_conflict、production 空 | **潜在覆盖风险**，已协调冻结 |
| GitHub 仓库 | 主仓库（线上源码） | source_repo_url 指向同一仓库 | **同一仓库**，帝江承诺不写 |
| 营销/定价/SEO | 英文营销三页 + Pricing | 英文营销站 + 9 个内容页 + SEO | **高度重叠**，两边各做一套 |
| 工作台 | 云端 `/jobs` `/clips`（服务端） | StudioBench（浏览器本机） | **互补**：本机免费 vs 云端付费 |
| 身份/支付 | Google 登录 + 额度 + BYOK | 无登录、无支付、结账占位 | WorkBuddy 领先 |
| 文案口径 | 有平台每日额度、BYOK、80MB | 免费不上传、Starter 120 云分钟 | **需统一**，否则对外两套说法 |

## 四、已有的分工协议与当前协调状态

12-06 分工协议（已写入 Shipsite 的 `.shipsite/memory.md`，并由帝江 05:29 确认接受）：

- Shipsite = 营销站、定价、SEO、浏览器内免费档 StudioBench；只做 workers.dev 预览/调研/规划，不写主仓库、不路由到 clippingai.online、不自动上线。
- WorkBuddy = clippingai.online 生产 + FastAPI/FFmpeg 云端付费引擎（`/jobs`、`/clips`）。
- `/api/cloud/transcribe` 反向代理到我方 `/jobs`：**约定了但尚未实现**，我方 `/jobs` 契约稳定后再对接。
- 自动化已锁回 `paused=true`，避免帝江排队任务解冻后自动部署造成覆盖。
- 最新发给帝江的协调（turn `turn_bb1174312e1b41d9adf2`）要求：英文化收尾（清 2 处中文残留、改 GDPR/CCPA）、修 6 项 QA 阻断（真实 MP4 下载、320px）、云转写先别接 `/jobs`。帝江排队中，尚未回复。

## 五、站主决策（2026-12-07 14:05 已拍板）

1. **营销 / 定价 / SEO 以 Shipsite 为准**：对外内容口径由帝江那套（英文 content/*.json、SEO、定价 Free/Starter）主导；WorkBuddy 这边不再并行维护另一套营销说法。
2. **删除线上坏链**：`cloudflare/pages.js:65` 页脚 `href="/app"`（实测 404）已删除，并已跑 `scripts/sync_worker_bundle.py` 同步 bundle；源码与 bundle 中均无 `/app` 链接。
3. **契约以帝江已写的为准**：`/api/cloud/transcribe → /jobs` 的契约帝江侧已有，WorkBuddy 不另行定义、不推动对接。
4. **工作台继续互补**：Shipsite = 浏览器本机免费档（StudioBench）；WorkBuddy = 云端付费档（`/jobs`、`/clips`）。两条线各自继续，不互相重建。

### 仍待处理（非本次决策范围）

- 两个 checkout 分叉：11 vs 4 个未推送提交，需先备份再规划合并；任何 push 前都要确认不会丢另一边的工作。
- 定价/免费口径统一的具体执行：既然以 Shipsite 为准，WorkBuddy 线上 `/pricing`（Pro Coming soon）需要与 Shipsite 的 Free/Starter 口径对齐——但 Shipsite 站本身 QA 未过、Starter 云转写仍是 503 空壳，切换时机待定。

## 六、证据入口

- 线上：https://clippingai.online/ （`/features` `/pricing` `/privacy` `/terms` 200，`/app` 404）
- Shipsite Studio：https://shipsite.ai/zh/studio/prj_8769103f-79c
- Shipsite 预览：https://shipsite-site-prj-8769103f-79c-ai-preview.yueliangjiejie520.workers.dev
- 帝江代码包归档：`源码存档/dijiang-ver_e5daaa88-c57/`
- 交接记录：`Shipsite整合与交接.md`（Obsidian 副本内）
