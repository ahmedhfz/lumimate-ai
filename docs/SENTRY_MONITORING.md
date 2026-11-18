# Sentry Monitoring

Bu dosya Sentry runtime exception monitoring kapsamı için source of truth'tur. `ai_logs` ürün içi AI observability kapsamı `AI_OBSERVABILITY.md` içinde tutulur.

## Sentry Ne İçin Var?

Sentry şu runtime hata alanları için kullanılır:

- Client render/runtime hataları.
- Server/App Router request hataları.
- Edge runtime hataları.
- API route exception sinyalleri.
- `/api/ai/chat` ve `/api/nutrition/parse` içindeki yakalanan provider/persistence hata sinyallerinin güvenli özeti (beslenmede `kind` ve hata tipi etiketiyle; öğün metni ve görsel gönderilmez).

## `ai_logs` ile Farkı

`ai_logs`:

- Chat success/error.
- Prompt version.
- Token metadata.
- Memory/context sinyalleri.

Sentry:

- Stack trace.
- Runtime kırılım noktası.
- Frontend/API exception alarmı.
- Source map destekli hata inceleme.

Sentry `ai_logs` yerine geçmez.

## Env Key'leri

```env
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
SENTRY_ORG=
SENTRY_PROJECT=
```

- `NEXT_PUBLIC_SENTRY_DSN`: runtime event göndermek için public DSN.
- `SENTRY_AUTH_TOKEN`: source map upload için gizli token.
- `SENTRY_ORG`: Sentry organization slug.
- `SENTRY_PROJECT`: Sentry project slug.

Canlı env var/yok ve scope durumu `ENVIRONMENT_STATUS.md` içinde takip edilir. Secret değerleri dokümana yazılmaz.

## Scrubber Politikası

Sentry event scrubber şu verileri drop/redact eder:

- `CURRENT_USER_CONTEXT`.
- `USER_MEMORY_CONTEXT`, `USER_MEMORY:` (bellek belgesi bağlamı) ve bellek revizyon girdisinin `MEMORY_DOCUMENT` / `USER_MESSAGES` etiketleri.
- `LATEST_USER_MESSAGE`.
- Raw prompt.
- Raw user message.
- Raw memory content.
- `password`, `şifre`, `token`, `api key`, `x-api-key`, `ANTHROPIC_API_KEY`, `private key`, `secret`, `service role`.
- Request body, query string, cookie ve header payload'ları.
- Request URL query ve hash bilgisi.
- `Authorization`, `Cookie` ve `Set-Cookie` değerleri.
- Recovery code ve email adresleri.
- OAuth dönüşündeki `code`, `state`, `code_verifier`, `code_challenge` sorgu değerleri (Google Takvim bağlama); metnin ortasındaki bir URL'de ya da ayrı sorgu alanında geçse de.
- Kişisel API anahtarı (`lm_…`, `PERSONAL_API.md`) ve takvim adresi belirteci (`lmc_…`, `CALENDAR_FEED.md`): metnin herhangi bir yerinde geçerse bütün metin filtrelenir. Takvim belirteci adres yolunda durduğu için (sorguda değil) bu kural istek adresini, span verisini (`url.full`, `http.target`) ve işlem adını da kapsar.
- WhatsApp bağlantılarının (`wa.me`, `api.whatsapp.com`, `web.whatsapp.com`, `whatsapp://`) yolu ve sorgusu: asistanın taslak kartında alıcı numarası yolda, mesaj metni sorgudadır; metnin ortasında geçse de `wa.me/[Filtered]` olur. Kart bağlantısı numara ya da metni `aria-label`/`title`'a koymaz (tık kırıntısı bu öznitelikleri alır).

Scrubber client, server ve edge `Sentry.init` çağrılarında hem `beforeSend` (error) hem `beforeSendTransaction` (performans/transaction) yoluna bağlıdır; transaction event'leri `beforeSend`'den geçmediği için ikisi ayrı ayrı tanımlanır. Ek olarak `dataCollection: { urlQueryParams: false }` ile SDK URL query parametrelerini hiçbir event'e toplamaz.

Scrubber request, nested error, breadcrumb, span ve trace fixture'larıyla deterministic unit test altında doğrulanır. Redaction test sentinel'leri serialize edilmiş event içinde kalamaz. Üç init dosyasında bu anahtarların varlığı da unit testle kontrol edilir.

`sendDefaultPii: false` kullanılır. Session Replay veya Sentry Logs açılmadı.

Anthropic SDK OpenTelemetry span'leri Sentry tracer'ına düşer. Client `contentMode: "metadata_only"` ve `logLevel: "warn"` ile sabitlenir; böylece `ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE` veya `ANTHROPIC_LOG=debug` env'i prompt/cevap içeriğini span'e ya da runtime log'una açamaz.

## Source Map Notu

`next.config.ts` içinde `withSentryConfig` source map upload için env kontrollüdür:

- Env tam ise upload aktif.
- Env eksikse source map upload disable olur.
- Upload sonrası client source map dosyaları temizlenir.
- Normal upload özeti build logunda görünür; source map env'i tamken upload başarısız olursa release build fail eder.
- Turborepo `build.env` allowlist'i Sentry/Anthropic/Supabase build key'lerini ve `VERCEL_ENV` değerini build task'ına geçirir; böylece platform env'i filtrelenmez ve preview/production cache ayrımı korunur.
- Hosted release workflow source map env'ini zorunlu doğrular ve bu env ile production build çalıştırır.

## Kapsam Dışı

- Sentry test endpoint'i.
- `/sentry-example-page`.
- Raw request veya prompt logging.
- Product analytics.
- AI evaluation dashboard.

## Doğrulama

Kod değişikliği varsa standart doğrulama:

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
```

Documentation-only değişikliklerde:

```powershell
git diff --check
```
