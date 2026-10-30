import type { Metadata } from "next";

// Sayfa "use client" olduğu için başlık bu segment layout'unda verilir (sekme ve route duyurusu).
export const metadata: Metadata = { title: "Bugün" };

export default function TodayLayout({ children }: { children: React.ReactNode }) {
  return children;
}
