import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { loadEnvConfig } from "@next/env";
import { resolve } from "node:path";

loadEnvConfig(resolve(process.cwd(), "../.."));

// Next.js çalışma ayarları: strict mode açık, geliştirme göstergeleri kapalı.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  transpilePackages: ["@lumimate/shared"],
};

const hasSentrySourceMapEnv = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT,
);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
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
  errorHandler: (error) => {
    console.warn("[sentry] source map upload skipped:", error.message);
  },
});
