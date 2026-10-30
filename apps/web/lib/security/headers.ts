const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://vercel.live https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co https://lh3.googleusercontent.com https://vercel.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.sentry.io https://vitals.vercel-insights.com",
  "frame-src https://vercel.live",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join("; ");

export function buildSecurityHeaders(environment: string | undefined) {
  const cspHeader = environment === "production"
    ? "Content-Security-Policy"
    : "Content-Security-Policy-Report-Only";

  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      // Kamera ve mikrofon yalnız kendi origin'imizde açık: Beslenme'de öğün kamerası (tabak, barkod, etiket) ve
      // "Sesle söyle" (Web Speech API). Diğerleri kapalı.
      key: "Permissions-Policy",
      value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
    },
    { key: "X-Frame-Options", value: "DENY" },
    { key: cspHeader, value: CONTENT_SECURITY_POLICY },
  ];
}
