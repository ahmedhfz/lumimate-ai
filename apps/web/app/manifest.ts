import type { MetadataRoute } from "next";

// PWA manifest'i: /manifest.webmanifest olarak sunulur, <link rel="manifest"> Next tarafından eklenir.
// Service worker bilinçli olarak yok; kurulabilirlik yalnız manifest + ikonlarla sağlanır.
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Kurulu uygulamanın kimliği; start_url ileride değişirse kurulum ayrı uygulamaya dönüşmesin.
    id: "/",
    name: "LumiMate AI",
    short_name: "LumiMate",
    lang: "tr",
    start_url: "/dashboard/today",
    scope: "/",
    display: "standalone",
    // Liquid Glass açık tema token'ları (globals.css lm). Manifest tek renk taşır; koyu tema rengini sayfa verir (app/layout.tsx).
    // background_color = --bg2: arka plan gradyanının orta durağı (%55), açılış ekranından ilk kareye en az sıçrama.
    background_color: "#f3edff",
    // theme_color = --bg1: sayfanın tepesi (gradyan başı ve mobil üst solma bandı); durum çubuğu sayfayla birleşir.
    theme_color: "#f7f3ff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
