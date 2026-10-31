import type { Metadata } from "next";
import { ProgressScreen } from "@/components/progress/ProgressScreen";

export const metadata: Metadata = { title: "İlerleme" };

// İlerleme: seri, XP/rank, son 7 gün, içgörüler ve bellek tek akışta (SPEC §2). /dashboard/streak, /reports ve
// /suggestions buraya yönlenir.
export default function ProgressPage() {
  return <ProgressScreen />;
}
