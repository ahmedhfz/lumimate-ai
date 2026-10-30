import type { Metadata } from "next";

// Sayfa "use client" olduğu için başlık bu segment layout'unda verilir (sekme ve route duyurusu).
export const metadata: Metadata = { title: "Kayıt ol" };

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
