# Environment Status

Son güncelleme: 2026-06-11

Bu dosya canlı doğrulama, env ve hosted servis durumunu tutar. Secret değerleri hiçbir zaman yazılmaz.

## Son Doğrulananlar

| Alan | Durum |
| --- | --- |
| Production domain | `lumimateai.com` Vercel üzerinden cevap veriyor; root auth-first `/login` akışına gidiyor |
| Production auth smoke | Login, signup verify email, forgot-password request ve Google OAuth callback daha önce canlı smoke ile geçti |
| Task smoke | Create/edit/complete/undo/delete akışları E2E kullanıcıyla doğrulandı |
| AI QA | Playwright E2E 19/19 geçti |
| Supabase project | `rvxruspxuqgcdtsqfigh`, healthy hosted project |
| AI usage migration | `20260614165445_harden_ai_usage_and_memory_limits` hosted migration history içinde |
| Vercel env | Production ve preview için Supabase/Gemini/Sentry key adları mevcut |

Monorepo sonrası deploy notu:

- Vercel root directory/app root `apps/web` olarak doğrulanmalı.
- Install command root'ta `npm install` çalışacak şekilde kalabilir.
- Build command proje kararına göre root `npm run build` veya `npm --workspace apps/web run build` olarak doğrulanmalı.
- Env variable key isimleri değişmemeli.

## Vercel Env Key'leri

Production/preview tarafında beklenen app key adları:

```txt
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
GEMINI_API_KEY
GEMINI_MODEL
NEXT_PUBLIC_SENTRY_DSN
SENTRY_AUTH_TOKEN
SENTRY_ORG
SENTRY_PROJECT
```

Kurallar:

- Değerler yazılmaz.
- Key varlığı değerin doğru olduğu anlamına gelmez; kritik akışlar canlı smoke ile doğrulanır.
- Yeni preview branch açılırsa env scope tekrar kontrol edilir.

## Supabase Hosted Durumu

Project ref:

```txt
rvxruspxuqgcdtsqfigh
```

Hosted migration history içinde bilinen son migration:

```txt
20260614165445_harden_ai_usage_and_memory_limits
```

Notlar:

- Lokalde legacy `001`-`008` migration dosyaları var.
- Hosted history ile legacy local baseline birebir aynı görünmeyebilir.
- Bu fark mevcut production runtime'ı bozmadı, ama yeni ortam bootstrap edilmeden önce ayrıca ele alınmalı.
- Eski migration dosyaları bu branch'te rewrite edilmez.

## Dashboard / Manuel Ayarlar

Repo env dosyasında tutulmayan ama public beta için kontrol edilmesi gerekenler:

- Supabase leaked password protection: mevcut planda açılamıyor; Pro plan ve üzeri gerektirdiği için public beta kapsamında kabul edilmiş platform/plan limiti.
- Supabase Auth SMTP / Resend ayarları.
- Google OAuth Client ID/Secret.
- Production Site URL.
- Auth redirect URLs.

## Public Beta Kalan Gate

Critical:

- Critical blocker yok.

Important:

- Supabase leaked password protection Pro plan ve üzeri gerektiriyor. Mevcut public beta için kabul edilmiş risk olarak takip ediliyor; Pro plana geçilince açılacak. Owner: Ahmed.
- `npm audit` bulguları ayrı branch'te çözülmeli.
- AI limit `429` targeted smoke ayrıca doğrulanmalı.
- Fresh Supabase bootstrap öncesi hosted/local migration baseline kontrol edilmeli.

## .env.local.example

Lokal örnek dosyada app'in kullandığı key adları ve E2E key'leri tutulur. Supabase SMTP, Google OAuth, Site URL ve redirect URL ayarları dashboard/Vercel tarafındadır; app runtime env'i gibi yazılmamalıdır.
