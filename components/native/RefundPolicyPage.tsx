import type { Metadata } from "next";
import { LegalDoc } from "./LegalDoc";
import copy from "@/content/refund-policy.json";

export const metadata: Metadata = { title: copy.title, description: copy.description };

export default function RefundPolicyPage() {
  return <LegalDoc copy={copy} />;
}
