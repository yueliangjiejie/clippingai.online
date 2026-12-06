// Importing globals.css is what pulls the Tailwind theme into Next's CSS
// pipeline (compiled, hashed, and linked into the document head). PageRenderer
// owns <html>/<head>, but Next 16 hoists imported stylesheets into the
// rendered head via React's stylesheet precedence, so the link lands beside
// the site's recipe sheet.
import "./globals.css";
import "./pages.css";

export const metadata = {
  title: "AI 视频剪辑工具：长视频免费拆成竖屏片段",
  description:
    "把长视频拖进来，在本机浏览器里转写、按钩子/密度/完整度/情绪打分，排好 9:16 取景并导出竖屏片段。素材不上传。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
