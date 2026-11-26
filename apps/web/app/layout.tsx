import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import favicon from "@/components/icons/logo-icon-48.png";
import { prePaintScript, themeColors } from "@/lib/pre-paint-script";
import "./globals.css";

// Inter: next/font ile derleme anında indirilip kendi barındırılır (CSP font-src 'self').
// Değişken font (wght 100–900 + opsz); arayüz yalnız 400 / 500 / 600 kullanır (punto skalası: tailwind.config.ts).
const inter = Inter({
  subsets: ["latin", "latin-ext"],
  axes: ["opsz"],
  display: "swap",
  variable: "--font-inter",
});

// Sayfa başlığı ve açıklaması: tarayıcı sekmesi/SEO bilgisi. Her route kendi adını verir ("Plan · LumiMate AI"); başlık
// değiştiği için Next'in route duyurucusu istemci tarafı geçişleri ekran okuyucuya okur.
export const metadata: Metadata = {
  title: { default: "LumiMate AI", template: "%s · LumiMate AI" },
  applicationName: "LumiMate AI",
  description:
    "AI destekli kişisel gün arkadaşı, görev planlama, alışkanlık ve rank takip arayüzü.",
  icons: {
    // 48 px PNG (~4 KB; statik import: içerik hash'li, uzun önbellekli URL). Kaynak public/assets/logo-icon.svg.
    icon: { url: favicon.src, sizes: "48x48", type: "image/png" },
    // iOS apple-touch-icon olarak SVG kabul etmez; opak 180x180 PNG gerekir.
    apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
  // iOS "Ana Ekrana Ekle": ana ekran adı ve status bar. Standalone mod manifest display'inden gelir.
  // "black-translucent" bilinçli olarak kullanılmıyor: iOS o modda durum çubuğu ikonlarını her zaman beyaz çizer ve
  // theme-color'u yok sayar; açık temanın tepesi (--bg1 #f7f3ff) üstünde saat/pil okunmaz. "default" ile çubuk
  // theme-color rengini alır (aşağıdaki ön-boyama betiği uygulamanın görünüm ayarına göre günceller).
  appleWebApp: {
    capable: true,
    title: "LumiMate",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  // JS'siz yedek. Uygulamanın görünümü sistem temasından bağımsızdır (varsayılan Aydınlık, Ayarlar'da seçilir);
  // geçerli rengi ön-boyama betiğinin başa eklediği theme-color etiketi verir (ilk eşleşen etiket kazanır).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: themeColors.light },
    { media: "(prefers-color-scheme: dark)", color: themeColors.dark },
  ],
  // İçerik çentik ve ana ekran çubuğu bölgelerine uzanır; kabuk, auth, onboarding, panel ve toast katmanları
  // üst/alt env(safe-area-inset-*) paylarını kendileri alır (cover olmadan iOS bu değerleri 0 verir).
  viewportFit: "cover",
  // Yazılım klavyesi düzen viewport'unu küçültür (Android Chrome 108+): sabit katmanlar (paneller, Asistan yazma alanı)
  // klavyenin üstünde biter, tarayıcı görünür alanı kaydırıp başlıkları ekrandan çıkarmaz. Klavye açıkken kabuk alt
  // menüyü gizler (use-keyboard-open.ts). iOS Safari bu anahtarı desteklemez; orada davranış değişmez.
  interactiveWidget: "resizes-content",
};

// Root layout: tüm sayfaların ortak HTML iskeletini kurar.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // Ön-boyama script'i html'e sınıf/data öznitelikleri ekler; hidrasyon farkı beklenen durumdur.
    <html lang="tr" data-scroll-behavior="smooth" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: prePaintScript }} />
      </head>
      <body>
        {/* Açılış introsu (globals.css .lm-launch, lib/pre-paint-script.ts LAUNCH_INTRO): statik katman, varsayılan
            gizli; yalnız ön-boyama betiği html[data-launch-intro] yazınca ilk boyamada görünür ve CSS ile oynar. */}
        <div className="lm-launch" aria-hidden="true" hidden>
          <div className="lm-launch__iris">
            <div className="lm-launch__rim" />
          </div>
          <div className="lm-launch__veil" />
          <div className="lm-launch__glow" />
          <div className="lm-launch__splash" />
          <div className="lm-launch__ring" />
          <div className="lm-launch__orb" />
          <div className="lm-launch__logo" />
          <div className="lm-launch__sheen" />
        </div>
        {/* Cam kırılma filtresi: yalnız html.lm-refract varken .glass-control backdrop-filter'ında kullanılır. */}
        <svg aria-hidden="true" focusable="false" width="0" height="0" style={{ position: "absolute" }}>
          <filter
            id="lmRefract"
            x="-5%"
            y="-5%"
            width="110%"
            height="110%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence type="fractalNoise" baseFrequency="0.006 0.009" numOctaves={2} seed={4} result="noise" />
            <feGaussianBlur in="noise" stdDeviation={3} result="soft" />
            <feDisplacementMap in="SourceGraphic" in2="soft" scale={34} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
        {children}
      </body>
    </html>
  );
}
