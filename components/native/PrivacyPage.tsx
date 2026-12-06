import type { Metadata } from "next";
import { LegalDoc } from "./LegalDoc";
import copy from "@/content/privacy.json";

export const metadata: Metadata = { title: copy.title, description: copy.description };

export default function PrivacyPage() {
  return <LegalDoc copy={copy} />;
}
