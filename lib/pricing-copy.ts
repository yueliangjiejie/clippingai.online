/**
 * The words the pricing page writes itself (labels, the toggle, the small
 * print), kept behind keys the way lib/ui-strings.ts and lib/bench-copy.ts
 * keep the tool's, so no literal sits in a component.
 */

export const PRICING_COPY = {
  toggleLabel: "计费周期",
  monthly: "按月",
  yearly: "按年",
  yearlySaving: "按年付比月付省约 17%",
  soonCta: "购买即将开放",
  soonHint: "付费档定价已定，购买通道即将开放；今天先用免费版。",
  freeCta: "免费开始剪辑",
  comingSoon: "即将开通",
  terms:
    "云端分钟按自然月发放，当月用完即停、下月自动恢复；本机处理不占额度。订阅可随时取消，取消后当期剩余时间仍可使用。",
  endTitle: "先免费拆一条，再决定要不要买云端分钟",
  endBody: "免费版在本机跑完整条流程：转写、打分、9:16 取景、720p 无水印导出。",
  endCta: "去拆第一条长视频",
};

/** The price rows, from the pricing contract: what the buyer pays today, what
    it becomes afterwards, and each tier's own checkout link. */
export type PlanPeriod = {
  amount: string;
  was?: string;
  per?: string;
  note?: string;
};
export type PlanCard = {
  id: string;
  name: string;
  badge?: string;
  figure: { month: PlanPeriod; year: PlanPeriod };
  ctas: { month: { label: string; href: string }; year: { label: string; href: string } };
};

export const PRICING_PLANS: PlanCard[] = [
  {
    id: "free",
    name: "免费版",
    figure: {
      month: { amount: "$0" },
      year: { amount: "$0" },
    },
    ctas: {
      month: { label: "免费开始剪辑", href: "/" },
      year: { label: "免费开始剪辑", href: "/" },
    },
  },
  {
    id: "pro",
    name: "专业版",
    badge: "最多人选",
    figure: {
      month: { amount: "$4", was: "$9", per: "首月", note: "之后 $9/月；首月优惠每位客户仅限一次" },
      year: { amount: "$7.50", per: "/月", note: "按年 $90 计费，比月付省 17%" },
    },
    ctas: {
      month: { label: "订阅专业版", href: "/api/pay/checkout?plan=pro" },
      year: { label: "按年订阅专业版", href: "/api/pay/checkout?plan=pro-annual" },
    },
  },
  {
    id: "studio",
    name: "工作室版",
    figure: {
      month: { amount: "$19", per: "/月" },
      year: { amount: "$15.83", per: "/月", note: "按年 $190 计费，比月付省 17%" },
    },
    ctas: {
      month: { label: "订阅工作室版", href: "/api/pay/checkout?plan=studio" },
      year: { label: "按年订阅工作室版", href: "/api/pay/checkout?plan=studio-annual" },
    },
  },
];
