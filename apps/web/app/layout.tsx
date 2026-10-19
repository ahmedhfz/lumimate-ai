import type { Metadata, Viewport } from "next";
import "./globals.css";

// Sayfa başlığı ve açıklaması: tarayıcı sekmesi/SEO bilgisi.
export const metadata: Metadata = {
  title: "LumiMate AI",
  applicationName: "LumiMate AI",
  description:
    "AI destekli kişisel gün arkadaşı, görev planlama, alışkanlık ve rank takip arayüzü.",
  icons: {
    icon: "/assets/logo-full.svg",
    shortcut: "/assets/logo-full.svg",
    // iOS apple-touch-icon olarak SVG kabul etmez; opak 180x180 PNG gerekir.
    apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
  // iOS "Ana Ekrana Ekle": ana ekran adı ve status bar. Standalone mod manifest display'inden gelir.
  appleWebApp: {
    capable: true,
    title: "LumiMate",
    statusBarStyle: "default",
  },
};

// Tarayıcı/status bar rengi; manifest theme_color ile aynı (globals.css --color-lilac).
export const viewport: Viewport = {
  themeColor: "#f3edff",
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
