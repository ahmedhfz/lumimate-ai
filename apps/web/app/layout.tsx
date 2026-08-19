import type { Metadata } from "next";
import "./globals.css";

// Sayfa başlığı ve açıklaması: tarayıcı sekmesi/SEO bilgisi.
export const metadata: Metadata = {
  title: "LumiMate AI",
  description:
    "AI destekli kişisel gün arkadaşı, görev planlama, alışkanlık ve rank takip arayüzü.",
  icons: {
    icon: "/assets/logo-full.svg",
    shortcut: "/assets/logo-full.svg",
    apple: "/assets/logo-full.svg",
  },
};

// Root layout: tüm sayfaların ortak HTML iskeletini kurar.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
