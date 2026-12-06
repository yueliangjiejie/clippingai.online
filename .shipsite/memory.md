# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
- 2026-12-02 · 导出 MP4 必须编码访客文件里解码出的真实帧：WebCodecs 编码 + mp4 封装，mediabunny 只能当封装器；用 CanvasSource 画渐变/竖条/「9:16」「AI 生成」字样的合成卡片、文件只有 0.0 MB，都算没做导出。 — why: QA 连续两轮判 tool.export-clips.format：encodeMp4 只画合成卡片，clip-01.mp4 0.0 MB、.srt/.json 0 KB，下载按钮也点不动；prd.md:73 已写死 WebCodecs + mp4 封装。 (from run_0a79a716-978)
- 2026-11-30 · 不要用 #3F5468 做未就绪按钮的填充：它与卡面 #234A74 只有约 1.2:1，控件边界不达 3:1。未就绪态用 #2A5482 填充 + 2px #8FC3D9 描边 + #D9E2EA 字。 — why: QA 以像素测量控件边界（WCAG 1.4.11）；填充本身几乎与卡面同色时，按钮在建成页面上会被判为不够可见。 (from run_fea6c9f2-23e)

## Product decisions
- 2026-12-02 · Maker chose build: Make the four tools run one real loop in the browser on /, per tool-specs.json and prd.md:69/73, with the home loop inside one 1440×900 screen: 1. 本机转写 (transcr — why: The tester named the cause the plan never changed: the free path was specified as on-device Whisper (prd.md:69: whisper-base via transformers.js/ONNX, WebGPU else WASM; tool-specs.json:61 says the model downloads on start and files never le (from run_0a79a716-978)
- 2026-12-02 · 免费档转写必须真的在访客浏览器里跑 whisper-base（trans).formers.js/ONNX，WebGPU 优先、WASM 回退），由 lib/local-asr.ts 承担；「本机不做语音识别，请粘贴文稿」永远不是免费档的转写路径。 — why: QA run_0a79a716-978 与 tester 实测：转写按钮回了「本机不做语音识别」，lib/local-asr.ts 存在却从未被调用，导致打分、取景、导出整条链没有输入；prd.md:69/73 与 identity 都把本机转写钉死为免费档的核心承诺。（此行取代上一条带错字版本） [seen 2×] (from run_0a79a716-978)
- 2026-12-02 · 数据流向按两条路分开写、一段只写一次，用计划原话：免费档——视频、音频与文稿都留在你的电脑上，转写、打分、取景与导出都在浏览器里完成，站方不接收素材；付费云端转写——只把音频分段送入站方服务器，处理完即删。禁止写不带上限的「原片不离开设备」「素材不上传」。 — why: content:site-fact-conflict 已阻断两轮：QA 从「原片不离开设备」读出「任何情况下都不上传」，与事实表里付费云端转写的上传相反；prd.md:119/149 的原话才是合法口径。 (from run_0a79a716-978)
- 2026-11-30 · 首页首屏 = 普鲁士蓝地面（#1B3B5F）上的「标题支 + 工作台卡」：卡顶时间码标尺是唯一装置，空态只允许选文件框 + 一枚未就绪主按钮 + 一行小字。 — why: owner 的 one-path 与 P2：首屏工具必须五秒可懂、只有一个主按钮；多一个通道选择或权益面板就会退回 Mashup Maker 的失败形态。 (from run_fea6c9f2-23e)

## Open issues
- 2026-12-02 · 联系表单在预览上提交返回 503 storage_unavailable（Worker 的 env.DB 未设置，wrangler.toml 没有 D1 绑定）——留言没有存下，页面却只写「请稍后再试」。 — why: tester 在 run_0a79a716-978 实测提交真实留言：backend/api.mjs:167 返回 503，/contact/ 的 job 落空；后端修复要同时补存储绑定。 (from run_0a79a716-978)
- 2026-12-02 · QA keeps finding: content:site-fact-conflict:/:/ says "转写、打分、取景、导出全在本机跑，素材不上传", but the site fact sheet (the approved plan) says otherwise: one says nothing leaves the visitor's device, the other that files go to a serve — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_0a79a716-978)
- 2026-12-02 · QA keeps finding [tool.export-clips.format]: qa-agent:/: [launch tool] [done D04] The export cannot deliver the promised MP4 in Chromium, the plan's target browser (桌面版 Chrome、Edge 最稳): the export records with MediaRecor — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_0a79a716-978)
- 2026-12-02 · QA keeps finding: real-use-run:score-highlights: the tool showed its error state 0.1 s after the start with its inputs, in Chromium — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_0a79a716-978)
- 2026-11-30 · StudioBench 必须能在「无法解码的素材」上跑完整条验收链：tool-specs.json 四个样例都用同一个 12 字节 stub MP4（base64 AAAAGGZ0eXBpc29t），却要求 transcribe 输出含 0:02.0 与「未检测到语音」、crop 输出含 50% 与 9:16、export 输出含 .srt（export 样例 setup 链到 crop-portrait/centered-50）。当前 — why: read_plan("tool-specs.json") 第 20–33、161–195、227–255 行：期望值写在文件无法解码的输入上，所以「读不出音轨」必须降级为 2.0 秒静音源并继续给出候选片段，而不是报错停下；否则 QA 的验收样例全线不过（阻断项「工具验收样例能跑通」）。 (from run_16df670d-4aa)

## Lessons
- 2026-12-03 · Use the approved fact-sheet wording for the privacy fact—原片不离开访客设备 / 文件送到站方服务器—instead of paraphrases like 原片不上传 or 访客的输入. — why: QA sent it back on / (from copy agent)
- 2026-12-03 · In every edit, set `from` to the full current field text, not just the substring being changed. — why: QA sent it back on / (from copy agent)
- 2026-11-30 · 运行器恢复后的第一次构建必须先清两条既有检查项：把 /、/pricing/、/contact/、/privacy/、/terms/、/cookies/、/refund/ 各自写成 components/native/ 下的独立组件并在 registry.tsx 指向它（不要再包 FrozenCopyPage/NativeToolHome），并删掉页面或 chrome 里的 data-shipsite-checkout（本站免费先行，付费 — why: 这两条是 run_22246ab0-666 的 build_check 写明的：占位页与免费先行的结账控件，都会让版本无法记录/发布、QA 拒绝放行；它们不是本轮停下的原因，但下一轮构建不能重学。 (from run_22246ab0-666)
- 2026-11-30 · 设计文档必须逐字描述已画出的首屏：首屏是「标题支（七栏）+ 21:9 横带照片（五栏）同一顶线，工作台卡横贯整幅在其下」，不是「右栏放工作台卡」。 — why: 构建阶段照文档建页，文档与草稿描述不同就会建出另一种首屏；本轮 first_screen_brief / layoutArchetype / composition_ast / asset_plan 的取景与位置四处都已按草稿校正。 (from run_fea6c9f2-23e)
