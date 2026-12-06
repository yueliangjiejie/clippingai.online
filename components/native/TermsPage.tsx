import type { Metadata } from "next";
import { LegalDoc } from "./LegalDoc";
import copy from "@/content/terms.json";

export const metadata: Metadata = { title: copy.title, description: copy.description };

export default function TermsPage() {
  return <LegalDoc copy={copy} />;
}
