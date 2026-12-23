import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { resolve } from "node:path";
import { loadRootEnv } from "./lib/env/root-env";
import { buildSecurityHeaders } from "./lib/security/headers";

// Modül seviyesinde kalmalı: Next, config import edilirken eklenen env'i dev env yeniden
// yüklemelerinde ve alt süreçlerde korur; config fonksiyonu içinde eklenen env korunmaz.
loadRootEnv(resolve(process.cwd(), "../.."));

// Yayın kimliği: sayfa paketine gömülür (lib/sw/config.ts) ve service worker'a mesajla bildirilir; worker'ın önbellek
// adları bununla sürümlenir (eski yayınların önbellekleri silinir). Vercel'de commit (yoksa deploy) kimliği; yerelde
// derleme anı. Değer bir kez üretilip env'e yazılır: aynı derlemedeki bütün yapılandırma yüklemeleri aynı kimliği görür.
process.env.LUMIMATE_BUILD_ID ??= (
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
  process.env.VERCEL_DEPLOYMENT_ID ||
  `local-${Date.now().toString(36)}`
).replace(/[^A-Za-z0-9._-]+/g, "");

// Next.js çalışma ayarları: strict mode açık, geliştirme göstergeleri kapalı.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  transpilePackages: ["@lumimate/shared"],
  env: {
    NEXT_PUBLIC_APP_BUILD: process.env.LUMIMATE_BUILD_ID,
  },
  experimental: {
    // Çevrimdışıyken kabuk içi gezinme (alt nav, kenar rayı) tarayıcının hata sayfasına düşmesin: ağ hatasında Next
    // gezinmeyi bekletir ve bağlantı gelince yeniden dener (varsayılan davranış tam sayfa yüklemeye düşmekti).
    useOffline: true,
    // Dashboard sayfaları istemci ekranıdır (veri tarayıcıda okunur, sunucu yükü yalnız bileşen başvurusu): oturumda
    // ziyaret edilen sayfa 4 saat istemci önbelleğinden yeniden kullanılır; çevrimdışıyken bu sekmeler arasında
    // gezilebilir. Hiç açılmamış sekme bağlantı gelince açılır (Next dinamik sayfayı önceden yüklemez).
    staleTimes: { dynamic: 14_400 },
  },
  // İngilizce alışkanlıkla yazılan adres gizlilik politikasına kalıcı (308) yönlenir; Google'a verilen adres /gizlilik.
  async redirects() {
    return [{ source: "/privacy", destination: "/gizlilik", permanent: true }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: buildSecurityHeaders(process.env.VERCEL_ENV),
      },
    ];
  },
};

const hasSentrySourceMapEnv = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT,
);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: false,
  telemetry: false,
  widenClientFileUpload: hasSentrySourceMapEnv,
  sourcemaps: {
    disable: !hasSentrySourceMapEnv,
    deleteSourcemapsAfterUpload: true,
  },
  webpack: {
    treeshake: {
      removeDebugLogging: true,
    },
  },
});
