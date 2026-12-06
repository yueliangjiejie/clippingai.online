/**
 * Every word the site's own code writes for a visitor: tool labels, states,
 * errors, aria-labels and the chrome's words. Pages pass `uiStringsFor(language)`
 * to client tools as props; a client component never imports lib/site-config.
 */

export type UiStrings = Record<string, string>;

const ZH: UiStrings = {
  // chrome
  skip: "跳到正文",
  navLabel: "主导航",
  brandFallback: "AI 视频剪辑工具",
  headerCta: "开始剪辑",
  footerTitle: "AI 视频剪辑工具",
  footerNote:
    "素材在本机浏览器里处理，不上传。云端转写档目前暂停销售，价格页只作说明。",
  footerLegal: "政策与联系",

  // tool: card
  toolTitle: "本机转写工作台",
  toolSub: "长视频 → 逐句文稿 → 四项评分 → 竖屏取景 → 导出",
  toolPrivacy: "文件只在这台设备上处理，不上传。",
  rulerLabel: "时间码标尺",

  // tool: steps
  step1: "选入素材并转写",
  step2: "逐句文稿与高光评分",
  step3: "竖屏取景",
  step4: "导出片段",

  // tool: upload
  dropTitle: "把长视频拖到这里，或选择文件",
  dropHint: "MP4 / MOV / MP3 / WAV，建议 20 分钟以内",
  chooseFile: "选择文件",
  fileInputLabel: "选择要剪辑的视频或音频文件",

  // tool: actions
  actionTranscribe: "开始转写",
  actionTranscribeWait: "选入视频后开始",
  actionScore: "挑出高光片段",
  actionCrop: "重排取景轨迹",
  actionExport: "导出片段",

  // tool: fields
  transcriptLabel: "逐句文稿",
  transcriptHint: "每行以 0:12.0 这样的时间码开头；整段替换成你自己的文稿也可以。",
  offsetLabel: "主体中心横坐标（%）",
  offsetHint: "50 为画面正中；数字越小越靠左。",
  resolutionLabel: "成片清晰度",

  // tool: stage
  stageEmpty: "选入素材后，这里显示 9:16 竖屏取景",
  stageTag: "9:16",
  play: "播放",
  pause: "暂停",
  scrubLabel: "播放进度",

  // tool: working
  workingLoading: "正在加载本机语音模型",
  workingTranscribing: "正在本机转写",
  workingScoring: "正在拆句打分",
  workingCrop: "正在排取景轨迹",
  workingExport: "正在准备导出文件",

  // tool: results
  durationLabel: "读到时长",
  estimateLabel: "预计本机耗时",
  noSpeech: "未检测到语音，可以手动填写下方逐句文稿。",
  transcribedLabel: "已转写",
  scoreTitle: "候选片段",
  scoreTotal: "综合分",
  scoreHook: "开场钩子",
  scoreDensity: "信息密度",
  scoreComplete: "完整表达",
  scoreEmotion: "情绪峰值",
  orderLabel: "发布顺序",
  pickClip: "选为导出片段",
  pickedLabel: "已选为导出片段",
  clipUnit: "条",
  cropTitle: "取景轨迹",
  cropNote: "以设定值作为横向中心固定裁切，不逐帧追踪人脸。",
  exportTitle: "导出文件",
  exportEncoding: "MP4 正在本机合成，完成后这里出现下载",
  exportReady: "MP4 已就绪",
  exportNoCodec: "这个浏览器不能在本机合成 MP4，字幕与剪辑清单仍可下载。",
  downloadLabel: "下载",
  fileSrt: "字幕文件",
  fileJson: "剪辑清单",

  // tool: errors and states
  errNoFile: "先选入一个视频或音频文件。",
  errDecode: "这个文件读不出来，换一个 MP4、MOV、MP3 或 WAV 再试。",
  errEmptyTranscript: "先放入逐句文稿。",
  errNoClip: "先生成候选片段，再导出。",
  errModel: "本机语音模型没能加载（网络或内存不足）。可以在下方粘贴文稿，继续打分和导出。",
  errEncode: "MP4 合成失败，可以先下载字幕与剪辑清单。",

  // contact form
  contactFormTitle: "留言",
  contactNameLabel: "怎么称呼你",
  contactEmailLabel: "回信邮箱",
  contactMessageLabel: "想反馈的问题",
  contactSend: "发出留言",
  contactSending: "正在发出",
  contactOk: "留言已收到，我们用回信邮箱回复。",
  contactFail: "这条留言没有存下来，请稍后再试。",
  contactHint: "我们只把这段内容存进站点的留言表，用来回复你。",
};

export function uiStringsFor(language?: string): UiStrings {
  void language;
  return ZH;
}

export default ZH;
