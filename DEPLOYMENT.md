# ClippingAI 部署进度

## 2026-12-02：按用户选择完成不依赖付费的准备

Cloudflare API 已确认 `clippingai.online` 为 **Active**。容器接口返回 **401：需要 Workers Paid**；用户选择暂不开通，因此本轮没有创建线上 Worker、容器、DNS 或证书，也没有启用付费资源。

已新增 `cloudflare.config.ts`、Worker 容器网关、官方 `cf` CLI/Vite 构建依赖和锁文件；目标为 Worker `clippingai`、容器 `clippingai-renderer`，最多一个实例，域名 `clippingai.online`。Worker JavaScript 已由 Vite 实际编译；完整构建的镜像阶段尚未通过。

后端新增单一 owner 的内测密码登录、HttpOnly/Secure Cookie、来源校验、登录失败限流及退出；它不是多用户注册/找回密码系统。密码与签名密钥只存在本机 `.env` / `.runtime/cloudflare-secrets.json`，Git 和镜像都排除这些文件。

切片新增私有 R2 任务记录保存、按 owner 恢复元数据、源视频/转写恢复及 `/clips/{id}/retry`。上传模式为 R2 时先持久化源视频再接受任务；中断后显示可重试，由用户恢复。它不是完整的自动生产队列或 ASR 中途检查点。

本机检查通过：`verify_deployment_readiness.py`、`verify_r2_storage.py`、`verify_short_clip_delivery.py`；分别覆盖登录与离线恢复、SDK/权限、真实 FFmpeg 字幕/ZIP。新增恢复检查使用内存 R2 替身，不能当作真实 Cloudflare 容器重启验收。

**当前构建阻塞**：本机磁盘曾降至约 138MB 可用，镜像构建出现 snapshot input/output error，Buildx 安装曾因磁盘满失败。已停止 Colima，保留环境；删除该 VM 的自动审批被拒绝，已请求用户具体确认。完整 Linux 镜像、容器启动及 Linux ASR 尚未验收，不将准备文件称为完整部署包已可用。

停止 VM 后磁盘恢复到约 2.6GiB 可用；Buildx 0.39.1 后续已安装并注册，`docker buildx version` 检查通过。VM 删除仍未执行，完整镜像仍待有足够空间后验证。

提供手动工作流 `.github/workflows/deployment-preflight.yml`，仅支持 `workflow_dispatch`，没有 push 自动触发，本轮没有运行。GitHub 账户分钟额度查询权限不足，无法确认免费余额，未擅自启动远程构建。

### 构建与未来部署顺序

1. 保留至少足够容纳镜像、缓存与运行时的磁盘空间，安装并启动 Docker/Colima，确认 `docker buildx version` 可用。
2. 准备 Python 3.11 环境和依赖，运行 `.venv/bin/python scripts/setup_models.py`。公共 ASR 权重仍不提交 Git，Docker 只复制指定的四个 base 模型文件；构建时不再从容器里临时下载模型。
3. `npm ci` 安装锁定的 CLI、Node 和 Vite 插件；运行 `npm run build`。它会构建 Worker 与 Linux 镜像，不会上传云端。需要构建代理时，可为单次命令设置 `CLIPPINGAI_BUILD_PROXY`，不把代理写入运行环境。
4. 运行 `.venv/bin/python scripts/prepare_deploy_secrets.py` 准备私有 secrets JSON。内测访问密码为本机 `.env` 的 `AI_CUT_ADMIN_PASSWORD`；脚本不会打印密钥或密码。
5. 用户以后确认具备 Workers Paid 后，用 `npm exec -- cf auth login` 完成 CLI 登录，再执行 `npm run deploy -- --secrets-file .runtime/cloudflare-secrets.json`。该命令会部署目标 Worker/容器并绑定配置中的域名；本轮不执行。
6. 上线后验证根页面、HTTPS、登录、健康状态、真实视频上传/识别/选片/导出/ZIP，并验证容器停止后的恢复。通过后再记录为上线。

初期网关限制上传为 80MB，以匹配当前单请求上传链路。浏览器 R2 分片直传、自动主体构图、链接导入和完整生产队列仍待完成。

2026-12-02 最新实网检查：已使用本地凭证在私有 R2 桶完成临时文本上传、300 秒签名下载、内容比对及探针删除，均通过。未上传用户视频；本地 AI_CUT_STORAGE 尚未切换到 r2。完整视频/ZIP 实网链路、容器重启恢复及生产部署仍待验收。

目标仓库：`https://github.com/yueliangjiejie/clippingai.online`，主分支 `main`。
目标域名：`clippingai.online`。Cloudflare 域名 Active 已确认，网站尚未绑定部署。

2026-12-02 用户截图确认 R2 桶 `clippingai` 已创建，标准存储、公开访问禁用。小型文本实网上传/签名下载/删除已通过，完整媒体流程仍待联调。

## 本次交付

- 本地切片服务源码、Web 页面和既有工程文档。
- Linux Dockerfile：Python 3.11、FFmpeg/ffprobe、中文字幕字体及 CPU ASR 模型；只启动一个服务进程。
- 容器默认使用 token 鉴权，未提供至少 32 字节的服务端签名密钥时拒绝启动。
- Git 排除本机视频、处理结果、缓存、虚拟环境、密钥和模型权重。镜像构建只额外包含指定公共 ASR 权重，不包含用户视频和密钥。

这是一份待验证的容器运行配置。源码上传不代表 Cloudflare 部署完成。

本次检查：36 个 Python 文件与首页脚本语法通过，`docker compose config --quiet` 通过。
本机 Docker 引擎未运行，镜像构建、Linux ASR 推理及实际出片未验证。

## 本机容器验证

先启动 Docker Desktop 或现有 Colima，再从仓库根目录执行：

```bash
docker compose up --build
```

打开 `http://127.0.0.1:8766`。compose 显式使用本机单用户模式，端口只暴露给本机。
数据保存在 `clippingai-data` 命名卷中；执行 `docker compose down -v` 会删除该卷中的素材与任务，日常关闭只用 `docker compose down`。

Cloudflare 使用 `linux/amd64` 镜像；Apple Silicon 上可先用以下命令检查对应架构构建：

```bash
docker build --platform linux/amd64 -t clippingai:local .
```

Dockerfile 默认 token 模式仅提供已有的服务端访问凭证校验，不包含用户登录页或身份网关。

## Cloudflare 部署前必须完成

| 项目 | 当前情况 | 完成条件 |
|---|---|---|
| Worker 与 Container 入口 | 配置与网关代码已准备，Worker 模块已编译；镜像和线上未验收 | 容器生命周期、健康探测、HTTPS 路由和密钥注入通过实际联调 |
| R2 素材与成片存储 | 文件/任务存储代码已接，小型文本实网通过；媒体流程未验收 | 浏览器直传/分片、结果持久化、下载签名和归属校验实际可用 |
| 持久化任务与重试 | R2 状态和输入恢复/人工重试已接，离线检查通过；仍是本机线程池 | 容器停止后真实恢复，生产排队、自动重试和资源配额通过 |
| 线上用户身份 | 单 owner 密码登录/会话已接并通过本地检查；多用户账号未做 | 真实 HTTPS 登录、会话、任务和文件归属形成闭环 |
| 真实长视频验收 | 未完成 | 上传→ASR→候选预览→确认→切片下载，重启与失败重试通过 |
| 域名与套餐 | Active 已确认；账户未开通 Workers Paid，用户暂不开通 | 用户确认容器运行资格后再部署和绑定域名 |

容器磁盘默认临时；当前应用把任务写到本机目录，并通过内存线程池执行，不能直接作为生产 Cloudflare 服务。
不要把 compose 的本地匿名模式用于公网。

## Cloudflare 控制台接入顺序

1. 完成上表的部署适配并提交到仓库。
2. 在 Workers & Pages 的 Git 导入中选择本仓库，只授权需要的仓库。
3. 使用届时提交并验证的 Cloudflare CLI 配置、构建与部署命令；当前仓库没有可直接执行的 Worker 部署命令。
4. 在 Cloudflare 的 secrets 中保存签名密钥和可选的 DeepSeek 密钥，不写入仓库。
5. 先验证测试地址，再绑定已激活的 `clippingai.online` 并验收 HTTPS。

当前不要仅上传 `web/index.html` 就宣称服务可用；账户资格和完整构建准备见本文件顶部的最新进度。

## 接入已创建的私有 R2 桶

当前实现覆盖 `/clips`：源视频先在服务本地接收并检查音轨，再在后台存入 R2；转写、每条成片和 SRT 也上传。
SDK 对大文件使用 16 MiB 分片，每次最多两个并发传输。R2 上传失败时不进入可下载的完成状态。
媒体接口在已有用户归属校验后签发有效期 300 秒的下载链接；桶保持私有。

1. 返回 R2 对象存储的账户概览，在账户详细信息中进入 API 令牌管理。
2. 创建 R2 API 令牌，权限选 **Object Read & Write（对象读写）**，仅限 `clippingai` 桶。
3. 将 Access Key ID 与 Secret Access Key 保存在本机项目 `.env` 或部署环境 secrets；不要写进 GitHub、截图或聊天。
4. 按 `.env.example` 配置以下变量：

```dotenv
AI_CUT_STORAGE=r2
R2_ACCOUNT_ID=<Cloudflare账户ID>
R2_BUCKET=clippingai
R2_ACCESS_KEY_ID=<Access Key ID>
R2_SECRET_ACCESS_KEY=<Secret Access Key>
```

本机安装更新后的 `requirements-local.txt` 并重启服务即可走 R2 路径。容器使用 secrets/env-file 注入变量；镜像不包含 `.env`。
切换存储配置不会迁移旧任务；旧的本地任务继续用本地文件。R2 任务缺少对应桶配置时拒绝签发下载链接。

连接检查可先保持 `.env` 中的 `AI_CUT_STORAGE=local`，只填写账户、桶名和两项 S3 凭证，然后执行：

```bash
.venv/bin/python scripts/check_r2_connection.py
```

脚本只上传本次生成的小型文本探针、比对签名下载内容并删除探针，不上传用户视频，不打印密钥/签名链接，也不自动修改应用模式。
检查通过后再设置 `AI_CUT_STORAGE=r2` 并重启服务。未配置凭证时只报告缺失变量，不尝试联网。

### 语义选段：平台共享 key + 用户自带 key

```dotenv
DEEPSEEK_API_KEY=<平台共享 key，可留空>
DEEPSEEK_MODEL=deepseek-flash
AI_CUT_PLATFORM_AI_DAILY_LIMIT=200
```

- `DEEPSEEK_MODEL` 默认 `deepseek-flash`。`deepseek-chat` 与 `deepseek-reasoner` 两个旧别名已于 2026-07-24 下线，写进配置会直接报错。
- 平台 key 走「订阅内含」通道，每天最多消耗 `AI_CUT_PLATFORM_AI_DAILY_LIMIT` 个任务；设为 `0` 即关闭共享通道，只接受用户自带 key。
- 用量日期与计数写在 `$AI_CUT_DATA_DIR/platform_ai_usage.json`，按 UTC 零点重置。
- 用户自带的 key 只存在于单个任务的内存中：不写 job 记录、不落盘、不进日志，任务开始分析时取出并清除；容器重启会丢失，用户需重新提交。
- 改完 `.env` 要重跑 `scripts/prepare_deploy_secrets.py` 再部署，变量才会注入容器。

**尚未完成**：浏览器直传和前端分片续传、完整媒体 R2 实网、生产队列、真实容器重启恢复、文件过期清理。
当前客户端仍先上传到 FastAPI，不能绕过 Cloudflare 入口的单请求大小限制。即使媒体存在 R2，本机任务索引和中间文件丢失后仍不能恢复编辑任务。
这一步没有把整个应用变成无状态服务，不能单凭存储接入就上线生产。

离线验证（不连接 R2、不上传用户素材）：

```bash
.venv/bin/python scripts/verify_r2_storage.py
```

验证覆盖 SDK 分片传输、私有对象路径、临时下载签名、跨用户/匿名访问拒绝、上传失败状态、配置缺失与本地存储兼容。

官方文档：

- Containers：https://developers.cloudflare.com/containers/
- 容器入门：https://developers.cloudflare.com/containers/get-started/
- 容器生命周期与磁盘：https://developers.cloudflare.com/containers/faq/
- R2 上传：https://developers.cloudflare.com/r2/objects/upload-objects/
- Worker 自定义域名：https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
