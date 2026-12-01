# ClippingAI 部署进度

目标仓库：`https://github.com/yueliangjiejie/clippingai.online`，主分支 `main`。
目标域名：`clippingai.online`。2026-12-02 用户已提交 Cloudflare Nameserver 配置；本次没有确认域名已激活。

## 本次交付

- 本地切片服务源码、Web 页面和既有工程文档。
- Linux Dockerfile：Python 3.11、FFmpeg/ffprobe、中文字幕字体及 CPU ASR 模型；只启动一个服务进程。
- 容器默认使用 token 鉴权，未提供至少 32 字节的服务端签名密钥时拒绝启动。
- Git 与镜像构建排除本机视频、处理结果、缓存、虚拟环境、密钥和模型权重。ASR 公共模型在镜像构建时下载。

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
| Worker 与 Container 入口 | 未实施 | 容器生命周期、健康探测、HTTPS 路由和密钥注入通过实际联调 |
| R2 素材与成片存储 | 未实施 | 分片上传、结果持久化、下载签名和归属校验实际可用 |
| 持久化任务与重试 | 未实施 | 任务状态移出本机 JSON/内存线程池；容器停止后可以恢复或重试 |
| 线上用户身份 | 未实施 | 登录、会话、任务和文件归属校验形成闭环 |
| 真实长视频验收 | 未完成 | 上传→ASR→候选预览→确认→切片下载，重启与失败重试通过 |
| 域名与套餐 | 待核实 | 域名 Active；使用容器的账户已具备 Workers Paid |

容器磁盘默认临时；当前应用把任务写到本机目录，并通过内存线程池执行，不能直接作为生产 Cloudflare 服务。
不要把 compose 的本地匿名模式用于公网。

## Cloudflare 控制台接入顺序

1. 完成上表的部署适配并提交到仓库。
2. 在 Workers & Pages 的 Git 导入中选择本仓库，只授权需要的仓库。
3. 使用届时提交并验证的 Cloudflare CLI 配置、构建与部署命令；当前仓库没有可直接执行的 Worker 部署命令。
4. 在 Cloudflare 的 secrets 中保存签名密钥和可选的 DeepSeek 密钥，不写入仓库。
5. 先验证测试地址，再绑定已激活的 `clippingai.online` 并验收 HTTPS。

当前不要在 Git 导入页面猜填 `npm run build` 或部署命令，也不要仅上传 `web/index.html` 就宣称服务可用。

官方文档：

- Containers：https://developers.cloudflare.com/containers/
- 容器入门：https://developers.cloudflare.com/containers/get-started/
- 容器生命周期与磁盘：https://developers.cloudflare.com/containers/faq/
- R2 上传：https://developers.cloudflare.com/r2/objects/upload-objects/
- Worker 自定义域名：https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
