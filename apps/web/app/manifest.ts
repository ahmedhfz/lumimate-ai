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
    // globals.css --color-canvas (251 250 255) ve --color-lilac (243 237 255).
    background_color: "#fbfaff",
    theme_color: "#f3edff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
