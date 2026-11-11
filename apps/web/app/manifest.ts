import type { MetadataRoute } from "next";
import { quickEntryUrls } from "@/lib/quick-entry";

type ShortcutIcons = NonNullable<NonNullable<MetadataRoute.Manifest["shortcuts"]>[number]["icons"]>;

// Kısayol ikonu: PNG (Android SVG kabul etmez), 96 ve 192 px. Maskable varyant tam kare lila zemin (Android başlatıcının
// şekliyle kırpılır); destek yoksa tarayıcı `any` varyantını (saydam köşeli lila daire) seçer.
function shortcutIcons(name: string): ShortcutIcons {
  return [96, 192].flatMap((size) => [
    { src: `/icons/shortcut-${name}-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose: "any" as const },
    {
      src: `/icons/shortcut-${name}-maskable-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
      purpose: "maskable" as const,
    },
  ]);
}

// PWA manifest'i: /manifest.webmanifest olarak sunulur, <link rel="manifest"> Next tarafından eklenir.
// Kurulabilirlik manifest + ikonlarla sağlanır. Service worker yalnız bildirimler içindir (lib/push/service-worker.ts);
// fetch/önbellek yok, uygulama çevrimdışı açılmaz.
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
    // Ana ekran simgesine basılı tutunca çıkan kısayollar (Android en çok 3 gösterir). Adresler panelleri açar ve
    // parametreler açılınca adresten silinir (lib/quick-entry.ts).
    shortcuts: [
      { name: "Görev ekle", short_name: "Görev ekle", url: quickEntryUrls.task, icons: shortcutIcons("task") },
      { name: "Öğün ekle", short_name: "Öğün ekle", url: quickEntryUrls.meal, icons: shortcutIcons("meal") },
      {
        name: "Öğün fotoğrafı",
        short_name: "Fotoğraf",
        url: quickEntryUrls.mealPhoto,
        icons: shortcutIcons("meal-photo"),
      },
    ],
    // Paylaş menüsü: başka uygulamadan paylaşılan metin/bağlantı görev ekleme panelini başlığı dolu açar (app/share).
    // Yalnız GET (metin ve bağlantı); dosya/fotoğraf paylaşımı POST ve fetch işleyen service worker ister (bizimki işlemez).
    share_target: {
      action: quickEntryUrls.share,
      method: "GET",
      params: { title: "title", text: "text", url: "url" },
    },
  };
}
