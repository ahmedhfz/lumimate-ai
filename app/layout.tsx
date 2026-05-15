import type { Metadata } from "next";
import "./globals.css";

// Sayfa başlığı ve açıklaması: tarayıcı sekmesi/SEO bilgisi.
export const metadata: Metadata = {
  title: "Görev Takip",
  description:
    "AI destekli kişisel gün arkadaşı, görev planlama, alışkanlık ve rank takip arayüzü.",
};

// Root layout: tüm sayfaların ortak HTML iskeletini kurar.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
