/**
 * Every word the workbench writes for a visitor. Kept behind keys (as
 * lib/ui-strings.ts is) so no Chinese literal lives in a component, and so the
 * tool's labels, states and errors are read in one place.
 */

export const BENCH_COPY = {
  toolTitle: "竖屏片段工作台",
  toolSub: "转写、打分、取景、导出都在你的浏览器里完成；免费档的素材与文稿留在你的电脑上。",

  step1: "选入长视频或音频",
  dropTitle: "把整段视频拖进来",
  dropHint: "MP4、MOV、WebM、MP3、M4A；20 分钟以上也按整段处理",
  chooseFile: "选择文件",
  filePicked: "已选入",

  step2: "逐句文稿",
  transcriptLabel: "逐句文稿（转写完成后可以直接改）",
  transcriptPlaceholder: "没有视频也可以：一行一句，把讲稿粘进来",
  transcriptHint: "一行一句。工具按句子切段，再给每段打分。",

  step3: "竖屏取景",
  cropMediaLabel: "取景素材（默认用第 1 步选入的视频）",
  cropMediaHint: "想单独取景另一段视频时在这里另选，否则留空。",
  offsetLabel: "主体中心位置",
  resolutionLabel: "导出分辨率",
  res720: "720p · 免费",
  res1080: "1080p · 订阅",

  primaryNotReady: "先选入视频或放入文稿",
  primaryFromFile: "开始转写并拆段",
  primaryFromText: "按文稿挑高光",
  primaryRerun: "重新拆一遍",
  scoreRun: "按这篇文稿挑高光",
  cropRun: "开始取景",

  stageEmpty: "选入素材后，这里显示 9:16 竖屏取景",
  stageTag: "9:16",
  stageNote: "取景框按主体中心自动跟随，导出时逐帧裁切。",
  playLabel: "播放",
  pauseLabel: "暂停",
  seekLabel: "播放进度",

  workingProbe: "读取素材信息",
  workingDecode: "解析音轨",
  workingModel: "本机转写（首次会下载模型）",
  workingScore: "按句子打分",
  workingCrop: "计算取景轨迹",
  workingExport: "生成字幕与清单",
  workingHint: "这一步只在本机跑，可以先去别的事，回来还在。",

  outMedia: "素材",
  outDuration: "读到时长",
  outEstimate: (seconds: number) => `预计本机耗时约 ${seconds} 秒`,
  outSentences: (count: number) => `切出 ${count} 句`,
  noSpeech: "未检测到语音，可以手动填写上方逐句文稿。",
  unreadable:
    "读不出这条素材的音轨（文件可能损坏，或不是浏览器能解码的格式），已按 2.0 秒空素材继续；转写与字幕为空。",

  estimateNote: "时间码按语速估算（本机转写只给文本），导出前可对照预览微调。",
  scoreTotal: "综合分",
  orderLabel: "发布顺序",
  scoreReason: "中文理由",
  clipName: (index: number) => `片段 ${index}`,
  pick: "用这一段导出",
  picked: "已选入导出",
  caution: "注意",
  scoreAction: "打分",
  cropAction: "取景",
  exportAction: "导出",

  cropTitle: "取景轨迹",
  exportTitle: "导出文件",

  fileSrt: "字幕",
  fileJson: "剪辑清单",
  fileMp4: "竖屏视频",
  noCues: "未检测到语音，字幕为空",
  exportMp4: (res: string) => `合成 ${res} MP4`,
  encoding: "正在本机合成 MP4",
  encodingHint: "按播放速度合成，片段多长就等多久。",
  noCodec: "这个浏览器不支持 MediaRecorder，MP4 合成不可用；字幕和清单仍可下载。",

  errNoInput: "先选入一个视频或音频文件，或先放入逐句文稿。",
  errNoSentences: "文稿里还没有一句完整的话，先写一句再开始。",
  errTranscribe: "本机转写没有跑完，可以重试，或直接把文稿贴进第 2 步。",
} as const;
