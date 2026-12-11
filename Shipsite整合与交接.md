# Shipsite 与 ClippingAI 整合记录

更新：2026-12-09。本文件区分本地整合、Shipsite 版本和正式域名。

## 2026-12-09：源码分叉与统一任务

- Shipsite 版本 `ver_00571078-b05` 已发布到 `shipsite-site-prj-8769103f-79c-ai.yueliangjiejie520.workers.dev`，其质量报告为 0 个阻断、156 个警告。Shipsite 项目自身 `domain` 仍为空；域名计划虽填写 `clippingai.online`，但显示 `routeStatus=dns_conflict`、`baselineStatus=not_configured`。不能把 workers.dev 发布当成正式域名已接入。
- GitHub `main` 的 `7234ee0` 是 Shipsite 恢复的 Next.js 站点，删除了原来的 `app.py`、`Dockerfile`、`clipper_service.py` 等 Python 引擎文件。WorkBuddy/Codex 的完整工程已保存在 GitHub 分支 `codex/workbuddy-engine-preserved`，提交 `6f22c8f`。两者尚未形成整合 PR，不能直接整树覆盖任一边。
- Shipsite 新源码有云端任务/R2 的接口草案，但访客流程仍提示云端通道未接通；它没有证明与 WorkBuddy 引擎完成真实上传、ASR、FFmpeg 成片和下载联调。`clippingai.online` 曾返回 FastAPI 风格的 `/health` 和受保护的 `/clips`，正式路由与两个 Worker 的当前归属仍需 Cloudflare 侧复核。
- 已向 Shipsite 帝江提交统一要求，并建立高优先级改动 `chg_d71bf17861d24a5ca648`：以两条可见提交为基线，先查 DNS/custom domain/route，再做单一前台和真实后端的整合分支/PR，最后验收正式域名。协调消息已保存；规划动作两次返回 `github_runtime_unavailable`（`generated_project_patch_lanes`），因此任务尚未开始实施。平台恢复前不应自动切域名或声称已整合。

## 两份成果的真实状态

- Shipsite 项目 `prj_8769103f-79c` 的旧预览版 `ver_8899486d-5d7` 有深蓝、暖黄的工作台视觉。12 月 7 日核查，最新 `ver_e5daaa88-c57` 是 Shipsite 独立源码工作区里的 Next.js 草稿，预览地址为空；它没有进入 `yueliangjiejie/clippingai.online`。该仓库远端新增的四个提交只涉及 `.github/workflows/shipsite-check.yml`，用于 Shipsite 的构建检查。
- Shipsite 上一次已完成的质量检查（12 月 6 日，`ver_ee8353db-1f0`）未通过：6 个阻断项、102 个警告；记录显示小屏套餐区域溢出、点击“合成 720p MP4”后无可下载文件，以及“已选入导出”后无文件。这是旧检查结果，新版本仍需重测；不能把预览当作可用剪辑服务。
- 12 月 7 日最新部署尝试 `run_c462ecce-036` 停在预览部署准备阶段：运行器执行 `npm ci` 失败，实际部署命令尚未运行。日志里的 npm 错误被截断，不能确定具体依赖根因；记录为托管侧部署失败。Studio 当前显示 `waitingOn=shipsite`，下一步由帝江处理，用户无需操作。该状态不阻止本仓库的本地开发。
- 新草稿改为浏览器端 Whisper、WebCodecs/mediabunny 导出 MP4，并把素材留在浏览器标签页。这与当前 FastAPI/FFmpeg、服务端暂存素材的链路不同；新导出尚无通过的预览质量检查，不能直接替换后端或沿用其“不上传”承诺。可以复用明确的页面布局和文案思路，功能实现须单独验收。
- 本仓库 `yueliangjiejie/clippingai.online` 有 FastAPI、ASR、候选审核、FFmpeg 字幕渲染、MP4/SRT/ZIP 下载和本地任务归属校验。技术测试通过不代表真实素材质量或生产部署通过。

## 本轮实际整合

1. 站点与工作台采用 Shipsite 预览的深蓝、暖黄、浅色内容区视觉方向；保留 ClippingAI 的名称与真实能力口径，没有复制其占位导出逻辑。
2. `/tools/ai-video-clipper/` 和 `/tools/auto-captions/` 各自直接展示同源工作台。切片页调用 `/clips` 系列接口，字幕页调用 `/jobs` 系列接口；两页共用当前服务的登录会话、任务文件、进度、权限和下载。`/app` 与 `/app/captions` 保留为独立页面入口。
3. 处理页先显示实际上传控件，完成后继续候选/纠字/审核/成片；具体限制和流程说明留在各页下方。页面中的流程示意没有冒充效果样片。
4. 图片和视频质量实验页仍保留处理前后对照与人工验收，但真实素材效果未过关前不加入首页公开工具目录。

## 尚未合上的线上部分

- Shipsite 预览站和本地 FastAPI 仍是两套运行环境。Shipsite 没有接入本仓库后端，预览站仍有质量阻断；本轮没有修改或上线该预览站。待其部署准备恢复后，须用真实 MP4 下载和 320px 页面检查新版本，再决定是否合并代码。
- 正式域名还没有可运行的视频处理服务。Cloudflare 容器方案需要此前暂缓的付费套餐；本地方案尚缺真实长视频、手机真机、外网直链、跨实例任务和 R2 视频/ZIP 实网验收。
- 目前只是单 owner 内测登录和本地任务隔离，不是多用户账号、计费或可商用的公共服务。

## 验证入口

在项目目录运行 `./start_local.sh`，打开 `http://127.0.0.1:8765/tools/ai-video-clipper/` 或 `/tools/auto-captions/`。`scripts/verify_integrated_tool_pages.py` 用桌面、390px 和 320px 浏览器检查两页直接处理、任务恢复、移动端宽度；切片成片和字幕下载分别由 `scripts/verify_short_clip_delivery.py`、`scripts/verify_tool_pages.py` 验证。
