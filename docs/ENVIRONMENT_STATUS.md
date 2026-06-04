# Environment Status

Son güncelleme: 2026-06-04

Bu dosya canlı doğrulama, env, deployment ve hosted servis durumları için tutulur. Secret değerleri hiçbir zaman yazılmaz.

## Son Canlı Doğrulamalar

| Alan | Son doğrulama | Durum |
| --- | --- | --- |
| `https://lumimateai.com` | 2026-06-04, `curl.exe -I -L --max-time 20 https://lumimateai.com` | Vercel cevap veriyor; `/` route'u `307` ile `/login` sayfasına gidiyor, `/login` `200 OK` dönüyor |
| Supabase hosted project status | Önceki docs notundan taşındı; bu refactor sırasında MCP ile yeniden doğrulanmadı | Yeniden doğrulama gerekli |
| Vercel env kayıtları | Önceki docs notundan taşındı; bu refactor sırasında env değerleri okunmadı | Yeniden doğrulama gerekli |
| Supabase Auth SMTP/OAuth | Repo dosyalarından doğrulanamaz | Canlı smoke test gerekli |
| Migration drift | Önceki docs notundan taşındı | Hosted migration history yeniden karşılaştırılmalı |

## Vercel / Deployment

Repo checkout bilgisi:

- `.vercel/repo.json` içinde project adı `gorev-takip`.
- Local checkout Vercel project id'si ve org id'siyle linkli görünüyor.
- Public domain `lumimateai.com` Vercel üzerinden cevap veriyor.
- Root route auth-first davranışla `/login` sayfasına yönleniyor.

Önceki doğrulanmış notlar:

- Production env içinde Supabase, Gemini ve Sentry key kayıtlarının bulunduğu belirtilmişti.
- Preview env içinde `feature/mobile-ready-refactor` branch'i için Supabase, Gemini ve Sentry kayıtlarının branch-scoped olduğu belirtilmişti.

Risk:

- Yeni preview branch açılırsa env scope'u otomatik doğru varsayılmamalı.
- Env key varlığı secret değerinin doğru veya güncel olduğu anlamına gelmez; canlı akışla doğrulanmalı.

## Supabase Hosted Durumu

Önceki doğrulanmış notlardan taşınan bilgiler:

- Project adı: `Görev Takip`.
- Project ref: `rvxruspxuqgcdtsqfigh`.
- Region: `eu-west-2`.
- Hosted public schema içinde ana tabloların ve RLS'in mevcut olduğu daha önce doğrulanmıştı.
- `ranks` seed'inin 20 satır olduğu daha önce doğrulanmıştı.
- Public task/progress RPC wrapper'larının authenticated role ile sınırlı olduğu daha önce doğrulanmıştı.
- Supabase Edge Function bulunmadığı, AI akışının Next.js API route üzerinden ilerlediği daha önce doğrulanmıştı.

Bu bilgiler 2026-06-04 docs refactor sırasında Supabase MCP ile yeniden doğrulanmadı. Hosted DB veya advisor bilgisi gereken task'ta canlı doğrulama yapılmalı.

## Env Key Yüzeyi

`.env.local.example` içinde belgelenen key'ler:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
SENTRY_ORG=
SENTRY_PROJECT=
E2E_BASE_URL=http://localhost:3000
E2E_USER_EMAIL=
E2E_USER_PASSWORD=
```

Kurallar:

- `NEXT_PUBLIC_*` değerleri browser'a gider; secret yazma.
- `GEMINI_API_KEY`, `SENTRY_AUTH_TOKEN`, service role key ve private token değerleri dokümana yazılmaz.
- Env doğrulaması yapılırken sadece key adı, scope ve var/yok durumu raporlanır.

## Canlı Doğrulama Gerektiren Konular

- Supabase Auth SMTP/Resend teslimi.
- Google OAuth provider ayarları.
- Vercel Production env scope.
- Vercel Preview branch env scope.
- Hosted migration history ve lokal migration dosyaları arasındaki drift.
- Supabase security advisor: leaked password protection.
- Supabase performance advisor uyarıları.
