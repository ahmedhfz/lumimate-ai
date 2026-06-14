# LumiMate

LumiMate, kişisel üretkenlik ve günlük yaşam yönetimi için geliştirilen bir dashboard uygulamasıdır.

Mevcut öncelik yeni feature sayısını artırmak değil; auth, task, progress, AI companion, memory, observability ve public beta güvenliğini sağlam tutmaktır.

## Mevcut Ürün

Repo gerçekliğine göre mevcut MVP:

- npm workspaces + Turborepo monorepo.
- `apps/web` altında Next.js 15 App Router + React 19 web app.
- `apps/mobile` altında Expo SDK 54 TypeScript bootstrap.
- Shared package iskeletleri: `packages/shared`, `packages/design`, `packages/config`, `packages/api-client`.
- Supabase Auth ve Supabase Postgres.
- Auth akışları: login, signup, verify email, forgot/reset password, OAuth callback.
- Dashboard route'ları: Today, Gün Akışı, Plan, Streak, Reports, Suggestions, Settings, Companion redirect.
- Task CRUD, completion, undo ve progress etkileri.
- XP/rank/streak ve task-derived reports/suggestions.
- Server-side Gemini destekli AI chat.
- AI thread/message persistence.
- Explicit Memory v1.
- `ai_logs` ile güvenli AI observability.
- Sentry runtime exception monitoring.
- Public beta AI kullanım limiti: `user` 5, `tester` 20, `admin` 100/gün.

## Public Beta Durumu

Kapatılan ana riskler:

- AI cost guard eklendi.
- AI usage refund bypass kapatıldı; explicit memory komutları AI kotası tüketmez.
- Kullanıcı başına 50 aktif explicit memory limiti eklendi.
- Auth raw provider error mesajları sade Türkçe mesajlara çekildi.
- Rank fallback launch blocker olmaktan çıkarıldı.
- Mobile bootstrap final smoke tamamlandı; Expo SDK 54 ile fiziksel cihaz Expo Go açılışı doğrulandı.
- Eski dashboard route'ları public beta smoke scope dışı bırakıldı.

Kalan önemli gate:

- Supabase leaked password protection mevcut Supabase planında açılamıyor. Pro plan ve üzeri gerektirdiği için public beta kapsamında kabul edilmiş platform/plan limiti olarak takip ediliyor.

## Başlangıç

```powershell
npm.cmd install
Copy-Item .env.local.example .env.local
npm.cmd run dev
```

Temel env key'leri:

```txt
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
SENTRY_ORG=
SENTRY_PROJECT=
```

Supabase SMTP, Google OAuth, Site URL ve redirect URL ayarları app env dosyasında değil, Supabase/Vercel dashboard'larında yönetilir.

## Doğrulama

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd run test:e2e
```

`npm audit` şu an bilinen dependency bulguları döndürüyor. `npm audit fix` bu branch'te çalıştırılmamalı; ayrı dependency branch'i açılmalı.

## Ana Route'lar

- `/`
- `/login`
- `/signup`
- `/verify-email`
- `/forgot-password`
- `/reset-password`
- `/auth/callback`
- `/dashboard/today`
- `/dashboard/day-flow`
- `/dashboard/plan`
- `/dashboard/streak`
- `/dashboard/reports`
- `/dashboard/suggestions`
- `/dashboard/settings`
- `/dashboard/companion`

Scope dışı eski route'lar:

- `/dashboard/habits`
- `/dashboard/goals`
- `/dashboard/weekly`
- `/dashboard/profile`

## Dokümantasyon

Önce okunacak dosyalar:

- `AGENTS.md`
- `docs/CURRENT_STATUS.md`
- `docs/DECISIONS.md`
- `docs/DOCS_INDEX.md`

Ana truth surface:

- Ürün bağlamı: `docs/PROJECT_CONTEXT.md`
- Güncel durum: `docs/CURRENT_STATUS.md`
- Mimari: `docs/ARCHITECTURE.md`
- Kararlar: `docs/DECISIONS.md`
- Env/deployment: `docs/ENVIRONMENT_STATUS.md`
- Roadmap: `docs/ROADMAP.md`
- AI: `docs/PHASE_3_AGENTIC_AI.md`

## Kapsam Disiplini

Açıkça istenmedikçe yapılmaz:

- Clerk migration.
- Eski migration rewrite.
- `npm audit fix`.
- Büyük dashboard redesign.
- Bottom navigation değişikliği.
- Mobile auth/API/deep link/design entegrasyonunu tek PR'da karıştırmak.
- Payment/subscription.
- Finance/health integration.
- Kullanıcı onayı olmadan data mutate eden AI action.

Native mobile bootstrap vardır; auth, gerçek API, deep link ve design entegrasyonu sonraki faz işidir. Bu yüzden domain logic UI katmanından ayrı tutulmalıdır.
