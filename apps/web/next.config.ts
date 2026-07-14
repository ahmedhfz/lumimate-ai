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
  errorHandler: () => {
    // Upload hatası secret veya uzak servis payload'ı içerebileceği için ayrıntı loglanmaz.
    console.warn("[sentry] source map upload failed");
  },
});
