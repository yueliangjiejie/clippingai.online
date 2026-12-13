// Importing globals.css is what pulls the Tailwind theme into Next's CSS
// pipeline (compiled, hashed, and linked into the document head). PageRenderer
// owns <html>/<head>, but Next 16 hoists imported stylesheets into the
// rendered head via React's stylesheet precedence, so the link lands beside
// the site's recipe sheet.
import "./globals.css";
import "./pages.css";
import AnalyticsTags from "@/components/AnalyticsTags";
import { SiteEvents } from "@/components/SiteEvents";

export const metadata = {
  title: "ClippingAI — AI video clipper: turn long videos into vertical shorts",
  description:
    "Drop in a 20-minute podcast, interview or talking-head video. Transcribe and score it in your browser, get ranked 9:16 vertical clips with captions and no watermark. Free tier: nothing is uploaded.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AnalyticsTags />
      <SiteEvents />
      {children}
    </>
  );
}
