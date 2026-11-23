import type { MetadataRoute } from "next";
import { quickEntryUrls } from "@/lib/quick-entry";
import { SHARE_FILE_FIELD } from "@/lib/sw/share";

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
// Kurulabilirlik manifest + ikonlarla sağlanır. Service worker (lib/sw/service-worker.ts) bildirimleri, çevrimdışı
// açılışı ve paylaş menüsünü işler. Kurulu WebAPK manifest değişikliğini gecikmeli alır (Chrome günde en çok bir kez
// denetler): alanları sık değiştirmeyin.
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
      // Tek maskable, 1024 px: Android açılış ekranı (WebAPK) bunu 240 dp'lik adaptive ikon alanına çizer; daha küçük bir
      // maskable eklenirse Chrome onu seçer ve logo yine büyütülüp bulanıklaşır (scripts/generate-pwa-icons.mjs).
      { src: "/icons/maskable-1024.png", sizes: "1024x1024", type: "image/png", purpose: "maskable" },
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
    // Paylaş menüsü (tek hedef): metin/bağlantı görev ekleme panelini başlığı dolu açar, fotoğraf Beslenme'de öğün
    // analizine gider. POST'u service worker yakalar (lib/sw/worker-core.ts; fotoğraf sunucuya gitmez); worker yokken
    // app/share/route.ts metni kurtarır, fotoğraf için yeniden paylaşmayı söyler. Eski (GET) manifestli kurulumlar da çalışır.
    share_target: {
      action: quickEntryUrls.share,
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [{ name: SHARE_FILE_FIELD, accept: ["image/*"] }],
      },
    },
  };
}
