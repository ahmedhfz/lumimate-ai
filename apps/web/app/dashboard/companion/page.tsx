import type { Metadata } from "next";
import { AssistantScreen } from "@/components/assistant/AssistantScreen";

export const metadata: Metadata = { title: "Asistan" };

// Asistan (Gün Arkadaşım): Lumi ile sohbet. Sohbet mantığı ve arayüz components/assistant altında.
export default function CompanionPage() {
  return <AssistantScreen />;
}
