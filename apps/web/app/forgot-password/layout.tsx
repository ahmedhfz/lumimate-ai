import type { Metadata } from "next";

// Sayfa "use client" olduğu için başlık bu segment layout'unda verilir (sekme ve route duyurusu).
export const metadata: Metadata = { title: "Şifremi unuttum" };

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
