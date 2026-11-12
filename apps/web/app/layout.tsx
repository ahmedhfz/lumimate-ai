import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import favicon from "@/components/icons/logo-icon-48.png";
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

// Sayfanın tepesi: globals.css lm --bg1 (arka plan gradyanının başı ve mobil üst solma bandı); manifest.ts theme_color açık değerle aynı.
const themeColors = { light: "#f7f3ff", dark: "#0b0e1c" };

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
};

// Görünüm ayarlarının uygulandığı rotalar: SettingsApplier'ı bağlayan kabuklar (DashboardShell, AuthShell ve gizlilik
// sayfası). Yeni bir kabuk SettingsApplier'ı bağladığında önekini buraya da ekleyin.
const themedPathPrefixes = [
  "/dashboard",
  "/login",
  "/signup",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/gizlilik",
];

// Ön-boyama betiğinin theme-color etiketi. Büyük harf bilinçli: React 19, Next'in theme-color etiketlerini sahiplenirken
// DOM'daki etiketleri content + name ile eşler; farklı yazım bu etiketin onların yerine sahiplenilip kaldırılmasını önler.
const themeColorOverride = { light: themeColors.light.toUpperCase(), dark: themeColors.dark.toUpperCase() };

// İlk boyamadan önce çalışır (beyaz/karanlık tema yanıp sönmesin):
// 1) Chromium pozitif tespit edilirse html'e lm-refract ekler (cam kırılması; Safari'de url() backdrop-filter blur'u bozar).
// 2) Temalı rotalarda lumimate:settings ayarlarını html data özniteliklerine yazar
//    (components/layout/SettingsApplier.tsx applySettings ile aynı mantık).
// 3) head'in başına theme-color ekler ve html[data-appearance] değiştikçe (SettingsApplier: Ayarlar, Sistem teması,
//    temasız sayfaya geçiş) rengi günceller; etiket kaldırılırsa geri koyar.
const prePaintScript = `(function(){try{var d=document.documentElement,n=navigator,u=n.userAgent||"",b=(n.userAgentData&&n.userAgentData.brands)||[];if(b.some(function(x){return /Chromium/i.test(x.brand)})||(/\\bChrome\\/\\d/.test(u)&&!/CriOS|EdgiOS|FxiOS/.test(u)))d.classList.add("lm-refract");var p=${JSON.stringify(themedPathPrefixes)},l=location.pathname;if(p.some(function(x){return l===x||l.indexOf(x+"/")===0})){var s={};try{s=JSON.parse(localStorage.getItem("lumimate:settings")||"{}")||{}}catch(e){}var a=s.appearanceMode;if(a!=="Aydınlık"&&a!=="Karanlık")a=matchMedia("(prefers-color-scheme: dark)").matches?"Karanlık":"Aydınlık";d.dataset.appearance=a;d.dataset.density=s.density==="Rahat"||s.density==="Kompakt"?s.density:"Dengeli";if(s.reduceTransparency===true)d.dataset.reduceTransparency="true";if(s.reduceMotion===true)d.dataset.reduceMotion="true"}var k=${JSON.stringify(themeColorOverride)},h=document.head,t=document.createElement("meta");t.name="theme-color";var c=function(){var v=d.dataset.appearance==="Karanlık"?k.dark:k.light;if(t.content!==v)t.content=v;if(t.parentNode!==h)h.insertBefore(t,h.firstChild)};c();var o=new MutationObserver(c);o.observe(d,{attributes:true,attributeFilter:["data-appearance"]});o.observe(h,{childList:true})}catch(e){}})();`;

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
