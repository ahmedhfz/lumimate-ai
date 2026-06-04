# Sentry Monitoring

Bu doküman Phase 3.6.1 Sentry runtime error monitoring kurulumunu özetler.

## Sentry Ne İçin Var?

Sentry; frontend, App Router runtime, middleware ve API route exception takibi için kullanılır.

Kapsam:

- Client render/runtime hataları.
- Server/App Router request hataları.
- Edge runtime hataları.
- `/api/ai/chat` içinde yakalanan provider/persistence hata sinyalleri.

## ai_logs ile Farkı

`ai_logs` ürün içi AI observability tablosudur:

- Chat success/error.
- Prompt version.
- Token metadata.
- Memory/context sinyalleri.

Sentry ise runtime exception monitoring içindir:

- Stack trace.
- Runtime kırılım noktası.
- Frontend/API exception alarmı.

Sentry `ai_logs` yerine geçmez. İkisi paralel çalışır.

## Gerekli Env

```env
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
SENTRY_ORG=
SENTRY_PROJECT=
```

- `NEXT_PUBLIC_SENTRY_DSN`: Runtime event göndermek için public DSN.
- `SENTRY_AUTH_TOKEN`: Source map upload için gizli token.
- `SENTRY_ORG`: Sentry organization slug.
- `SENTRY_PROJECT`: Sentry project slug.

## Vercel Env Kurulumu

Vercel Project Settings > Environment Variables içinde:

- `NEXT_PUBLIC_SENTRY_DSN`: Production/Preview için ekle.
- `SENTRY_AUTH_TOKEN`: Secret olarak ekle.
- `SENTRY_ORG`: Organization slug.
- `SENTRY_PROJECT`: Project slug.

Mevcut doğrulanan durum:

- Production env içinde dört Sentry env kaydı vardır.
- Preview env içinde bu kayıtlar `feature/mobile-ready-refactor` branch'i için scoped eklenmiştir.
- Yeni preview branch açılırsa aynı env seti o branch'e de eklenmeli veya Vercel Dashboard üzerinden all-preview scope seçilmelidir.
- Vercel project: `ahmed-hafizoglu-s-projects/gorev-takip`.

Local veya build ortamında `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` eksikse source map upload disable olur; build patlamaz.

## Sentry'ye Göndermediklerimiz

Sentry event scrubber şu verileri drop/redact eder:

- `CURRENT_USER_CONTEXT`.
- `USER_MEMORY_CONTEXT`.
- `LATEST_USER_MESSAGE`.
- Raw prompt.
- Raw user message.
- Raw memory content.
- `password`, `şifre`, `token`, `api key`, `private key`, `secret`, `service role`.
- Request body, query string, cookie ve header payload'ları.

`sendDefaultPii: false` kullanılır. Session Replay veya Sentry Logs açılmadı.

## Source Map Notu

`next.config.ts` içinde `withSentryConfig` source map upload için env kontrollü ayarlandı:

- Env tam ise upload aktif.
- Env eksikse `sourcemaps.disable: true`.
- Upload sonrası client source map dosyaları temizlenir.
- Source map upload başarısız olursa `errorHandler` warning basar; build durdurulmaz.

## Test Endpoint

Bu kurulum test endpoint veya `/sentry-example-page` eklemez. Production'da gereksiz açık debug route bırakılmadı.

## Doğrulama

Standart kod değişikliği doğrulaması:

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
```

`npm.cmd run test:e2e` sadece kullanıcı açıkça test/doğrulama istediğinde çalıştırılır.
