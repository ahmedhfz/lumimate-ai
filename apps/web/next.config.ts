import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { loadEnvConfig } from "@next/env";
import { resolve } from "node:path";
import { buildSecurityHeaders } from "./lib/security/headers";

loadEnvConfig(resolve(process.cwd(), "../.."));

// Next.js çalışma ayarları: strict mode açık, geliştirme göstergeleri kapalı.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  transpilePackages: ["@lumimate/shared"],
  experimental: {
    // Çevrimdışıyken kabuk içi gezinme (alt nav, kenar rayı) tarayıcının hata sayfasına düşmesin: ağ hatasında Next
    // gezinmeyi bekletir ve bağlantı gelince yeniden dener (varsayılan davranış tam sayfa yüklemeye düşmekti).
    useOffline: true,
    // Dashboard sayfaları istemci ekranıdır (veri tarayıcıda okunur, sunucu yükü yalnız bileşen başvurusu): oturumda
    // ziyaret edilen sayfa 4 saat istemci önbelleğinden yeniden kullanılır; çevrimdışıyken bu sekmeler arasında
    // gezilebilir. Hiç açılmamış sekme bağlantı gelince açılır (Next dinamik sayfayı önceden yüklemez).
    staleTimes: { dynamic: 14_400 },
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
