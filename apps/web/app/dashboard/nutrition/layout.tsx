import type { Metadata } from "next";

// Sayfa "use client" olduğu için başlık bu segment layout'unda verilir (sekme ve route duyurusu).
export const metadata: Metadata = { title: "Beslenme" };

export default function NutritionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
