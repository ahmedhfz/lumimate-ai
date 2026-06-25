# Environment Status

Son güncelleme: 2026-06-25

Bu dosya canlı doğrulama, env ve hosted servis durumunu tutar. Secret değerleri hiçbir zaman yazılmaz.

## Son Doğrulananlar

| Alan | Durum |
| --- | --- |
| Production domain | `lumimateai.com` Vercel üzerinden cevap veriyor; root auth-first `/login` akışı 2026-06-14 canlı smoke ile doğrulandı |
| Production auth smoke | 2026-06-14: unauthenticated root/dashboard redirect, login, authenticated redirects, signup/verify-email sayfaları, forgot-password request ve Google OAuth başlatma doğrulandı |
| Task smoke | 2026-06-14: hosted Supabase üzerinde task create/update/complete/undo/delete RPC akışı E2E kullanıcıyla doğrulandı ve test kaydı temizlendi |
| AI QA | Playwright E2E 19/19 geçti; AI limit `429` targeted production smoke 2026-06-14 geçti |
| Supabase project | `rvxruspxuqgcdtsqfigh`, healthy hosted project |
| AI usage migration | `20260614165445_harden_ai_usage_and_memory_limits` hosted migration history içinde |
| Onboarding migration | `20260616120000_add_onboarding_preferences` hosted migration history içinde; MCP post-apply smoke 2026-06-25 geçti |
| Vercel env | Production ve preview için Supabase/Gemini/Sentry key adları mevcut |

Monorepo sonrası deploy notu:

- Vercel root directory/app root `apps/web` olarak doğrulanmalı.
- Install command root'ta `npm install` çalışacak şekilde kalabilir.
- Build command proje kararına göre root `npm run build` veya `npm --workspace apps/web run build` olarak doğrulanmalı.
- Env variable key isimleri değişmemeli.

## Canlı Smoke Notları

2026-06-14 production smoke kapsamı:

- Root ve dashboard unauthenticated istekleri `/login` akışına gidiyor.
- E2E kullanıcı login olabiliyor; aktif dashboard route'ları server/runtime error üretmeden yükleniyor.
- Signup ve verify-email sayfaları server error üretmeden açılıyor.
- Forgot-password request production üzerinden gönderilebiliyor.
- Google OAuth butonu provider redirect akışını başlatıyor.
- Hosted Supabase task RPC lifecycle create/update/complete/undo/delete olarak geçti.
- AI limit doluyken normal `/api/ai/chat` isteği `429` döndü; reply üretmedi, `ai_usage_daily.request_count` artmadı ve chat message persist edilmedi.
- AI limit doluyken explicit memory command `200` + `memory_ambiguous` döndü; quota tüketmedi. Bu smoke için oluşan geçici chat mesajları temizlendi.

Bu smoke mailbox link takibi, gerçek şifre reset tamamlama ve gerçek Google hesabıyla final OAuth login adımını kapsamaz; bu adımlar kullanıcı mailbox/Google hesabı gerektirdiği için manuel doğrulanır.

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

Mobile M8 lokal/Expo public key adları:

```txt
EXPO_PUBLIC_SUPABASE_URL
EXPO_PUBLIC_SUPABASE_ANON_KEY
```

Kurallar:

- Değerler yazılmaz.
- Key varlığı değerin doğru olduğu anlamına gelmez; kritik akışlar canlı smoke ile doğrulanır.
- Yeni preview branch açılırsa env scope tekrar kontrol edilir.
- Mobile env key'leri public kabul edilir; service role, Gemini key veya private secret Expo bundle'a konmaz.

## Supabase Hosted Durumu

Project ref:

```txt
rvxruspxuqgcdtsqfigh
```

Hosted migration history içinde bilinen son migration:

```txt
20260616120000_add_onboarding_preferences
```

Notlar:

- Legacy `001 002 003 004 005 006 008` migration version'ları hosted migration history'de applied olarak repair edildi; bu işlem schema SQL çalıştırmadı.
- `007_task_atomic_rpc_and_progress.sql`, hosted history'deki `20260522161655_task_atomic_rpc_and_progress` ile eşleşmek için localde timestamp'li ada taşındı; SQL içeriği değişmedi.
- Onboarding migration apply sonrası hosted DB'de `user_preferences`, `onboarding_responses`, `product_events`, public/private RPC yüzeyi, RLS/grants, idempotency, invalid payload rejection ve product event PII guard transaction rollback smoke ile doğrulandı.
- Eski migration dosyaları bu branch'te rewrite edilmez.

## Dashboard / Manuel Ayarlar

Repo env dosyasında tutulmayan ama public beta için kontrol edilmesi gerekenler:

- Supabase leaked password protection: mevcut planda açılamıyor; Pro plan ve üzeri gerektirdiği için public beta kapsamında kabul edilmiş platform/plan limiti.
- Supabase Auth SMTP / Resend ayarları.
- Google OAuth Client ID/Secret.
- Production Site URL.
- Auth redirect URLs.

Leaked password protection notu:

- 2026-06-14 resmi Supabase dokümanı tekrar kontrol edildi: leaked password protection Pro plan ve üzeri gerektirir.
- Hosted project MCP üzerinden `ACTIVE_HEALTHY` görünüyor, ancak MCP proje detayları plan/billing veya Auth password-security toggle bilgisini döndürmüyor.
- Lokal ortamda Supabase CLI ve Management API access token yok; bu nedenle agent tarafından güvenli şekilde plan yükseltme veya Auth ayarı değiştirme yapılamadı.
- Uygulama yolu: Supabase Dashboard'da project Pro plana geçirildikten sonra Authentication > Settings > Password Security içinden leaked password protection açılır; ardından signup/reset-password auth smoke tekrar çalıştırılır.

## Public Beta Kalan Gate

Critical:

- Critical blocker yok.

Important:

- Supabase leaked password protection Pro plan ve dashboard ayarı gerektiriyor. Mevcut public beta için kabul edilmiş risk olarak takip ediliyor; Pro plana geçilince açılacak ve auth smoke ile doğrulanacak. Owner: Ahmed.
- `npm audit` bulguları ayrı branch'te çözülmeli.
- Fresh Supabase bootstrap öncesi hosted/local migration baseline kontrol edilmeli.

## .env.local.example

Lokal örnek dosyada app'in kullandığı key adları ve E2E key'leri tutulur. Supabase SMTP, Google OAuth, Site URL ve redirect URL ayarları dashboard/Vercel tarafındadır; app runtime env'i gibi yazılmamalıdır.
