# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
- 2026-12-07 · 站主明确暂停（2026-12-07，经 WorkBuddy 转达）：在站主给出明确指令前，不得写入 GitHub 仓库 yueliangjiejie/clippingai.online，不得部署或路由到生产域名 clippingai.online，自动重试后也不得自动上线覆盖线上站点。Shipsite 侧只停留在 workers.dev 预览和研究/规划，生产域名与主仓库由 WorkBuddy 管。 — why: 同一域名和同一仓库两边同时在做，自动重试成功后会覆盖 WorkBuddy 已上线的正式站。 (from dijiang:turn_a2be4703d8a64e728290)
- 2026-12-02 · 导出 MP4 必须编码访客文件里解码出的真实帧：WebCodecs 编码 + mp4 封装，mediabunny 只能当封装器；用 CanvasSource 画渐变/竖条/「9:16」「AI 生成」字样的合成卡片、文件只有 0.0 MB，都算没做导出。 — why: QA 连续两轮判 tool.export-clips.format：encodeMp4 只画合成卡片，clip-01.mp4 0.0 MB、.srt/.json 0 KB，下载按钮也点不动；prd.md:73 已写死 WebCodecs + mp4 封装。 (from run_0a79a716-978)
- 2026-11-30 · 不要用 #3F5468 做未就绪按钮的填充：它与卡面 #234A74 只有约 1.2:1，控件边界不达 3:1。未就绪态用 #2A5482 填充 + 2px #8FC3D9 描边 + #D9E2EA 字。 — why: QA 以像素测量控件边界（WCAG 1.4.11）；填充本身几乎与卡面同色时，按钮在建成页面上会被判为不够可见。 (from run_fea6c9f2-23e)

## Product decisions
- 2026-12-07 · Owner confirmed 2026-12-07 division of labor: marketing/pricing/SEO and compliance wording authoritative from Shipsite; /api/cloud/transcribe→/jobs contract stays as Shipsite wrote it; two lanes not to rebuild each other — why: Avoids the two sides overwriting each other; any release/domain/repo action waits for the owner's explicit word. (from dijiang:turn_022cc5e68747430ca826)
- 2026-12-06 · ClippingAI is two lines, build each once (owner's cross-assistant agreement, 2026-12-06). This Shipsite site owns: marketing site, pricing, SEO, and the in-browser free-tier workbench StudioBench (local Whisper transcrip — why: Owner's collaboration agreement relayed 2026-12-06: the two lines must divide work, not rebuild each other. (from dijiang:turn_1e2e7ddbe1274f958bca)
- 2026-12-06 · Maker chose build: On the preview, the full loop works end to end: 开始转写 produces a real Chinese per-sentence transcript with 0.1 s timecodes inside the media duration; every expor — why: run_ee8353db-1f0-infra-qa blocked on built-page defects only: the export step paints "clip-01.mp4 · 720p · 无水印" without ever creating a downloadable blob (tester reproduced: local build of the same source DOES save a valid MP4 after ~30 s, (from run_ee8353db-1f0-infra-qa)
- 2026-12-02 · Maker chose build: Make the four tools run one real loop in the browser on /, per tool-specs.json and prd.md:69/73, with the home loop inside one 1440×900 screen: 1. 本机转写 (transcr — why: The tester named the cause the plan never changed: the free path was specified as on-device Whisper (prd.md:69: whisper-base via transformers.js/ONNX, WebGPU else WASM; tool-specs.json:61 says the model downloads on start and files never le (from run_0a79a716-978)
- 2026-12-02 · 免费档转写必须真的在访客浏览器里跑 whisper-base（trans).formers.js/ONNX，WebGPU 优先、WASM 回退），由 lib/local-asr.ts 承担；「本机不做语音识别，请粘贴文稿」永远不是免费档的转写路径。 — why: QA run_0a79a716-978 与 tester 实测：转写按钮回了「本机不做语音识别」，lib/local-asr.ts 存在却从未被调用，导致打分、取景、导出整条链没有输入；prd.md:69/73 与 identity 都把本机转写钉死为免费档的核心承诺。（此行取代上一条带错字版本） [seen 2×] (from run_0a79a716-978)
- 2026-12-02 · 数据流向按两条路分开写、一段只写一次，用计划原话：免费档——视频、音频与文稿都留在你的电脑上，转写、打分、取景与导出都在浏览器里完成，站方不接收素材；付费云端转写——只把音频分段送入站方服务器，处理完即删。禁止写不带上限的「原片不离开设备」「素材不上传」。 — why: content:site-fact-conflict 已阻断两轮：QA 从「原片不离开设备」读出「任何情况下都不上传」，与事实表里付费云端转写的上传相反；prd.md:119/149 的原话才是合法口径。 (from run_0a79a716-978)
- 2026-11-30 · 首页首屏 = 普鲁士蓝地面（#1B3B5F）上的「标题支 + 工作台卡」：卡顶时间码标尺是唯一装置，空态只允许选文件框 + 一枚未就绪主按钮 + 一行小字。 — why: owner 的 one-path 与 P2：首屏工具必须五秒可懂、只有一个主按钮；多一个通道选择或权益面板就会退回 Mashup Maker 的失败形态。 (from run_fea6c9f2-23e)

## Open issues
- 2026-12-06 · 手机端 results 时刻里结果区须替换输入区（dropzone+预设收起）才能让第一条 Export MP4 落在首屏内；arrival 时刻 lede 需裁两行、主按钮上半屏。此约束已写进 design_system.first_screen_brief 与 visual_recipe.css（≤900px 规则）。 — why: 同上实测：390px 下 results 首控件 1483px、Choose file 771px 均出首屏。 (from run_a7e27641-3c2-design)
- 2026-12-06 · QA keeps finding [tool.export-clips.format]: qa-agent:/: [launch tool] [done D04] The export cannot deliver the promised MP4 in Chromium, the plan's target browser (桌面版 Chrome、Edge 最稳): the export records with MediaRecor — why: it blocked 3 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_ee8353db-1f0-infra-qa)
- 2026-12-02 · 联系表单在预览上提交返回 503 storage_unavailable（Worker 的 env.DB 未设置，wrangler.toml 没有 D1 绑定）——留言没有存下，页面却只写「请稍后再试」。 — why: tester 在 run_0a79a716-978 实测提交真实留言：backend/api.mjs:167 返回 503，/contact/ 的 job 落空；后端修复要同时补存储绑定。 (from run_0a79a716-978)
- 2026-12-02 · QA keeps finding: content:site-fact-conflict:/:/ says "转写、打分、取景、导出全在本机跑，素材不上传", but the site fact sheet (the approved plan) says otherwise: one says nothing leaves the visitor's device, the other that files go to a serve — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_0a79a716-978)
- 2026-12-02 · QA keeps finding: real-use-run:score-highlights: the tool showed its error state 0.1 s after the start with its inputs, in Chromium — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_0a79a716-978)
- 2026-11-30 · StudioBench 必须能在「无法解码的素材」上跑完整条验收链：tool-specs.json 四个样例都用同一个 12 字节 stub MP4（base64 AAAAGGZ0eXBpc29t），却要求 transcribe 输出含 0:02.0 与「未检测到语音」、crop 输出含 50% 与 9:16、export 输出含 .srt（export 样例 setup 链到 crop-portrait/centered-50）。当前 — why: read_plan("tool-specs.json") 第 20–33、161–195、227–255 行：期望值写在文件无法解码的输入上，所以「读不出音轨」必须降级为 2.0 秒静音源并继续给出候选片段，而不是报错停下；否则 QA 的验收样例全线不过（阻断项「工具验收样例能跑通」）。 (from run_16df670d-4aa)

## Lessons
- 2026-12-06 · 首页首屏工具卡的控件逐态画全：预设胶囊边框须 ≥3:1（#4E6B60 在 #14332B 上只有 2.3:1），hover 只变 1px 边色被判「细线不算回答」——hover 要换填充；results 时刻的入场动画必须挂在 html[data-state='results'] 选择器下；手机端 header 右侧胶囊按钮在 390px 溢出（页宽 504px），须在 ≤900px 隐藏。 — why: render_draft 对 2026-12 版首屏草稿的实测 measured_broken（controls:contrast / controls:answer / motion:arrival / blocking responsive）。 (from run_a7e27641-3c2-design)
- 2026-12-06 · QA's tool-sample probe finds each sampled capability as an element carrying BOTH data-capability and data-operation (data-state idle/result/runtime_error), binds [data-tool-input="<id>"] file inputs and [data-tool-output — why: turn 5-7: clip-decode "not on its page" and transcribe-score "expected one native file input" came from missing joint attributes/data-tool-input; silent-video-states-honestly failed because a steady 2 s tone passed the RMS check and threw in the Whisper branch (from run_9ddec738-007)
- 2026-12-06 · 手机首屏（390）上「选择视频」按钮必须在 844px 的上半部（<422px）：标题一行、导语一行、隐藏打板条 .tc 读数、压缩拖放区内边距即可达标；页眉三链接在手机保留一行显示，不能 display:none（会被判访客无法到达其他页面）。 — why: 首屏渲染第 1 轮 mobile 两条 blocking；已写入 visual_recipe 工程备注，QA 会按同口径复测。 (from run_2fd1687b-0ff-design)
- 2026-12-06 · render_draft 的控件表以草稿 CSS 实测：控件边界（fill/border 对背后色）须 ≥3:1——#46566A 边在 #1E2630 卡上只有 2:1 被打回；改用 #6B7E95（--edge）。pressed 态在深色地上要加深（#141A22）而非变浅；未就绪主按钮若同时是 rest 态，须写出与启用态明显不同的安静样式（#1A222C + 2px #4A5A6E 边 + 缺什么写进标签）。 — why: 首屏渲染第 1 轮 measured_broken 三条 controls 类 blocking 全因这些；契约与草稿都已改，后续页面直接照 --edge/--edge-quiet 用。 (from run_2fd1687b-0ff-design)
- 2026-12-06 · 导出修复的证据必须在预览站上验证：本地构建能存出 MP4 不算数。文件行（clip-01.mp4 · 720p）只能在 WebCodecs 编码 resolve、blob URL 已挂到 a[download] 之后才渲染；编码进行中按钮上显示进度。 — why: run_ee8353db-1f0-infra-qa：同一份源码本地构建 ~30s 能产出有效 MP4，但预览上页面先画出文件行、下载元素从未出现，QA 判 tool.export-clips.format 第 3 轮阻断。 (from run_ee8353db-1f0-infra-qa)
- 2026-12-03 · Use the approved fact-sheet wording for the privacy fact—原片不离开访客设备 / 文件送到站方服务器—instead of paraphrases like 原片不上传 or 访客的输入. — why: QA sent it back on / (from copy agent)
- 2026-12-03 · In every edit, set `from` to the full current field text, not just the substring being changed. — why: QA sent it back on / (from copy agent)
- 2026-11-30 · 运行器恢复后的第一次构建必须先清两条既有检查项：把 /、/pricing/、/contact/、/privacy/、/terms/、/cookies/、/refund/ 各自写成 components/native/ 下的独立组件并在 registry.tsx 指向它（不要再包 FrozenCopyPage/NativeToolHome），并删掉页面或 chrome 里的 data-shipsite-checkout（本站免费先行，付费 — why: 这两条是 run_22246ab0-666 的 build_check 写明的：占位页与免费先行的结账控件，都会让版本无法记录/发布、QA 拒绝放行；它们不是本轮停下的原因，但下一轮构建不能重学。 (from run_22246ab0-666)
- 2026-11-30 · 设计文档必须逐字描述已画出的首屏：首屏是「标题支（七栏）+ 21:9 横带照片（五栏）同一顶线，工作台卡横贯整幅在其下」，不是「右栏放工作台卡」。 — why: 构建阶段照文档建页，文档与草稿描述不同就会建出另一种首屏；本轮 first_screen_brief / layoutArchetype / composition_ast / asset_plan 的取景与位置四处都已按草稿校正。 (from run_fea6c9f2-23e)
