import { ProgressScreen } from "@/components/progress/ProgressScreen";

// İlerleme: seri, XP/rank, son 7 gün, içgörüler ve bellek tek akışta (SPEC §2). /dashboard/streak, /reports ve
// /suggestions buraya yönlenir.
export default function ProgressPage() {
  return <ProgressScreen />;
}
