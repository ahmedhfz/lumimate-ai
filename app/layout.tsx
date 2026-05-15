import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Görev Takip",
  description:
    "AI destekli kişisel gün arkadaşı, görev planlama, alışkanlık ve rank takip arayüzü.",
};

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
