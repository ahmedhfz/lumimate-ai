import * as Sentry from "@sentry/nextjs";
import { sanitizeSentryBreadcrumb, sanitizeSentryEvent } from "@/lib/monitoring/sentry-scrubber";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  sendDefaultPii: false,
  // URL query parametreleri (ör. e-posta doğrulama ve OAuth dönüşü) hiçbir event'e toplanmaz.
  dataCollection: { urlQueryParams: false },
  debug: false,
  tracesSampleRate: process.env.NODE_ENV === "production" ? 0.02 : 0,
  beforeSend: sanitizeSentryEvent,
  // Transaction (performans) event'leri beforeSend'den geçmez; aynı scrubber burada da uygulanır.
  beforeSendTransaction: sanitizeSentryEvent,
  beforeBreadcrumb: sanitizeSentryBreadcrumb,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
