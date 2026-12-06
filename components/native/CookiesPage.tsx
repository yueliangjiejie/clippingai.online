import type { Metadata } from "next";
import { LegalDoc } from "./LegalDoc";
import copy from "@/content/cookies.json";

export const metadata: Metadata = { title: copy.title, description: copy.description };

export default function CookiesPage() {
  return <LegalDoc copy={copy} />;
}
