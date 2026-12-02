# 本地 AI 剪辑工作台

开发起点与后续排程见 [开发计划](开发计划.md)。当前是可操作的本地 Web 原型，不是已部署的商业产品，小程序仍需走线上管线。

GitHub 与 Linux 容器准备、Cloudflare 接入前置条件见 [部署进度](DEPLOYMENT.md)。本仓库尚不能直接在 Cloudflare Git 导入后上线。

2026-12-02 已补 Cloudflare CLI/Vite 配置、Worker 网关、单 owner 内测密码登录和 R2 任务恢复/人工重试，本地检查通过。账户未具备 Workers Paid，用户选择暂不开通；完整镜像仍受本机磁盘空间阻塞，因此没有部署或绑定域名。

## 当前主线：AI 短视频切片

首版对标范围以 [Clipbait 对标与首版验收](Clipbait对标与首版验收.md) 为准：用户确认上传/链接导入、AI 挑片、竖屏动态字幕、批量下载；直播实时切片下一阶段。链接导入与完整线上产品尚未完成。

切片渲染现在支持三套共享字幕样式、真实词级高亮（缺词时间则整行）、文字品牌角标、完整画面留边/居中裁切。所选最多五条短片可经 `/clips/{id}/bundle` 一次下载 ZIP，包含 MP4、SRT 和源区间/样式配置清单。技术验证见 `scripts/verify_short_clip_delivery.py`；不等于真实口播、ASR 或智能选片质量已合格。

首页主入口现为长视频切片：上传授权视频→本地语音识别→生成候选片段→人工预览选择（最多5条）→导出 9:16、720×1280、烧录字幕的 MP4。配置 `DEEPSEEK_API_KEY` 时，转写文本会发给 DeepSeek 进行语义候选推荐；未配置时只按完整句和时间窗提出候选，并在页面明确标注，不宣称语义 AI 已生效。每条成片由用户挑选后才渲染，没有自动发布。

旧口播精剪、画面修补与摄像头入口暂列实验区，不作为首发产品范围。候选切片闭环已接入代码，尚待授权真实长视频端到端验收；不能视为已上线服务。

OpenClip 复用审查见 [开发计划](开发计划.md)：MIT 许可允许复用其代码并要求保留版权/许可声明；当前没有直接复制其代码。先复用本项目已有的本地 ASR、任务隔离和 FFmpeg 渲染，OpenClip 作为算法/交互参考，避免引入另一套 Next.js、数据库和下载链路。

## 立即使用

当前机器的独立环境与模型已经安装。运行：

```bash
cd AI快剪验证
./start_local.sh
```

打开 <http://127.0.0.1:8765>，API 文档在 `/docs`。若服务已经在运行，直接打开页面。

页面有三个入口：

- **口播与字幕**：上传视频→本地 Whisper 词级识别→试听/逐词纠字→确认删减→真实剪辑与字幕烧录→人工验收→下载。原片不变，历史决策可重新套用，失败/重启后可重试。
- **美颜与修补**：图片或视频人脸局部处理、指定小区域修补、基础去噪；学习型图片超分限制2x。新增FastDVDnet五帧学习型视频去噪（需高级模型），可调强度/噪声参数。先前后对照，再确认下载。没有检出正面人脸会明确报错，不把未处理原片当美颜结果。
- **摄像头实验**：浏览器采集→本机逐帧处理→预览/录制WebM；帧不落盘。会申请相机和话筒权限，只有用户点击才启用。只完成合成摄像头及帧接口技术测试，真实设备延迟、肤质和音画同步待验收。

语音识别、图像处理和模型推理在本机。**只有主动选择 DeepSeek 时会把转写文稿发往云端**；当前未配置密钥，页面禁用该选项。本地默认是保守的停顿/口头音规则，不是完整语义推理，所有删除建议必须人工确认。

## 新机器安装（优先 Python 3.11）

```bash
python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements-local.txt
.venv/bin/python scripts/setup_models.py
.venv/bin/python scripts/setup_models.py --super-resolution
./start_local.sh
```

还需要可运行的 `ffprobe`。完整 FFmpeg 由 `imageio-ffmpeg` 提供；可用环境变量 `FFMPEG_PATH/FFPROBE_PATH` 覆盖。当前 macOS 字幕显式加载系统中文字体；其他系统请配置 `.env.example` 中的字体目录与家族。模型下载需要网络，Whisper base 权重约145MB；识别不依赖云凭证。`requirements-local.lock` 是本机已验收环境快照（含浏览器测试依赖），不是跨平台保证。

## 实现与边界

| 能力 | 当前实现 | 仍有限制 |
|---|---|---|
| ASR/字幕 | faster-whisper base CPU int8，词级时间/缓存、纠字、剪后映射；三套模板与真实逐词高亮 | 字级对齐和高亮未做；热词提示不保证术语正确 |
| 去水词 | 规则＋人工决定；源单元结构校验/必留保护/句界分块/缓存；25条构造集与真实本地LLM基准 | 本地LLM未过门槛，普通路径不启用；DeepSeek缺密钥未实测；真实口误黄金集未验收 |
| 服务端美颜 | Haar人脸模型＋肤色/眼口保护区域＋局部平滑提亮，支持视频回套原声 | 仅最大正面脸；不是深度皮肤分割或人脸重建，侧脸/遮挡/真实运动待测 |
| 修补 | Telea静态ROI，视频带相邻帧光流先验 | 非生成式补全；大掩膜/动态水印/复杂运动可能闪烁或拖影 |
| 增强 | 基础去噪轻锐化、ONNX图片2x超分、FastDVDnet五帧学习型视频去噪 | 学习型超分仅图片，不代表视频时序超分；不保证恢复真实缺失细节 |
| Web | 本地上传/处理/预览/审核/下载与摄像头实验；token任务归属与媒体访问隔离、同源会话基础 | 完整账号/微信登录、支付和公网部署未做；批量混剪/Vlog等仍主要用API |

## 本轮三项专项

评测结果、模型安装、模板用法与仍欠内容见 [专项验收](三项专项开发与验收.md)。模板基础包装和五帧时序去噪已实际出片；语义评测已完成首轮，但本地模型没有通过质量门槛，不能称真实语义去水词已完成。

## API 与组合能力

- `/jobs`：口播/字幕。创建时提交 `video`、`mode=quick_cut|caption`、`language=zh|en`、`suggestion_provider=local_rules|deepseek`、`burn_subtitles` 和 JSON 字符串 `rights`。可选 `transcript` 手工文本只有片段估算时间。先进入 `review`，提交 `/jobs/{id}/render` 的 `cuts` 和 `word_edits`；成片预览后 `/review` 才能正式下载。
- `/process`：画面处理，`operation=beauty|inpaint|enhance|super_res`、强度、ROI、权利确认。`super_res` 限图片；其余可处理视频。产物需 `/process/{id}/review` 后下载。
- `/batches`：实际图片/视频混剪、五打法人工方案、Vlog叙事方案、口播辅助多画面、批次质量闸门和反馈接口。详见各专题文档。
- 小程序逐文件上传：`POST /batches/sessions`→`POST /batches/{id}/materials`（单文件file及upload_id）→`POST /batches/{id}/complete`。文件级续传、并发重试去重、总额度校验；适配器与身份接入见 [集成说明](集成/小程序逐文件接入.md)。
- `/templates`：三套共享包装参数；`/jobs/{id}/render` 可携带 `packaging`，配乐首次渲染前用 `/jobs/{id}/music` 单文件上传；批次可共用包装配置。
- `/realtime/beauty`：仅供本机浏览器实验的逐帧JPEG接口，无持久化，不是生产实时服务。

启动脚本仅监听本机。默认 `AI_CUT_AUTH_MODE=local` 为匿名单用户；托管环境须设 token 模式和服务端签名密钥，所有业务接口校验 Bearer 与资源归属，旧匿名数据仍属于local。令牌由可信身份网关签发，当前没有微信登录网关或Web登录页；详见集成说明。授权声明与人工复核不等于自动证明事实或素材权利。源素材/产物保存在 `data/`，暂未自动清理；目前仅支持单服务进程，生产队列/预算/托管仍待实施。

## 验证与证据

`out/dev-evidence/` 保存本轮技术样例、报告和截图；具体模型与图片来源见 [模型与样例来源](模型与样例来源.md)。

```bash
.venv/bin/python scripts/verify_stage1.py out/dev-evidence/speech.mp4
.venv/bin/python scripts/verify_visual.py out/dev-evidence/astronaut.png
.venv/bin/python scripts/verify_batch_mix.py
.venv/bin/python scripts/verify_talk_composite.py
.venv/bin/python scripts/smoke_test.py
.venv/bin/python scripts/verify_miniprogram_integration.py
node scripts/verify_miniprogram_client.js
.venv/bin/python scripts/verify_semantic_contract.py
.venv/bin/python scripts/verify_temporal_video.py
.venv/bin/python scripts/verify_packaging.py
# 本机服务启动后，独立Chrome端到端测试（使用合成摄像头，不开真实相机）
.venv/bin/python scripts/verify_web_live.py
```

样例包括系统合成中文语音、自制色卡/纹理和NASA公有领域人脸样图。它们验证运行与媒体属性，不等同于真实用户成品质量、真实摄像头帧率或商业效果。剩余工作见 [未完成清单](未完成清单.md)。
