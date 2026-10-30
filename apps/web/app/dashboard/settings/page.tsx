import type { Metadata } from "next";
import { SettingsScreen } from "@/components/settings/SettingsScreen";

export const metadata: Metadata = { title: "Ayarlar" };

// Ayarlar (Genel | AI). Ekran ve paneller components/settings altında; sekme ?tab= ile açılır
// (profile/experience/privacy → Genel, ai-memory → AI).
export default function SettingsPage() {
  return <SettingsScreen />;
}
