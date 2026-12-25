# LumiMate AI

LumiMate AI, kişisel üretkenlik ve günlük yaşam yönetimi için geliştirilen bir dashboard uygulamasıdır.

Mevcut öncelik yeni feature sayısını artırmak değil; auth, task, progress, AI companion, memory, observability ve public beta güvenliğini sağlam tutmaktır.

## Mevcut Ürün

Repo gerçekliğine göre mevcut MVP:

- npm workspaces + Turborepo monorepo.
- `apps/web` altında Next.js 16 App Router + React 19 web app.
- `apps/mobile` altında Expo SDK 54 TypeScript bootstrap.
- Shared package iskeletleri: `packages/shared`, `packages/design`, `packages/config`, `packages/api-client`.
- Supabase Auth ve Supabase Postgres.
- Auth akışları: login, signup, verify email, forgot/reset password, OAuth callback.
- Liquid glass web arayüzü (2026-10 redesign; `docs/DESIGN_SYSTEM.md`): mobilde gooey alt nav, web'de cam kenar çubuğu ve ⌘K komut paleti.
- Dashboard hedefleri: Bugün (alt görünümü Gün Akışı), Plan, Asistan, Beslenme, İlerleme; Ayarlar mobilde avatardan, web'de profil satırından açılır.
- Onboarding: kayıttan sonra dashboard'da tam ekran tanışma ve sayfa tanıtımları.
- AI destekli beslenme (kalori) takibi.
- Task CRUD, completion, undo ve progress etkileri.
- XP/rank/streak ve task-derived reports/suggestions.
- Server-side Anthropic Claude destekli AI chat (resmi `@anthropic-ai/sdk`, varsayılan model `claude-haiku-5-5`). Asistan araçlarla görev, beslenme ve Google Takvim verisini okur ve değiştirir; küçük işler doğrudan yapılır ve geri alınabilir, silme, toplu değişiklik ve takvim yazmaları onay ister (`docs/AI_TOOL_CALLING_PLAN.md`, `docs/GOOGLE_CALENDAR_INTEGRATION.md`).
- AI thread/message persistence.
- Explicit Memory v1.
- `ai_logs` ile güvenli AI observability.
- Sentry runtime exception monitoring.
- Public beta AI kullanım limiti: `user` 5, `tester` 20, `admin` 100/gün; kullanıcı bazlı override (en fazla 1000/gün) rol limitinin yerine geçer.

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

- Supabase leaked password protection kod/migration yüzeyi değildir; public beta kapsamında accepted external platform limitation olarak kabul edildi.

## Başlangıç

Gereksinim: Node.js 24 LTS (`.nvmrc`) ve repo tarafından pinlenen npm 11.12.1.

```powershell
npm.cmd install
Copy-Item .env.local.example .env.local
npm.cmd run dev
```

Temel env key'leri:

```txt
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
SENTRY_ORG=
SENTRY_PROJECT=
```

Supabase SMTP, Google OAuth, Site URL ve redirect URL ayarları app env dosyasında değil, Supabase/Vercel dashboard'larında yönetilir.

## Doğrulama

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run test:e2e
npm.cmd run audit:ci
```

Güncel audit snapshot'ı, kabul edilen istisnalar ve deferred riskler `docs/DEPENDENCY_AUDIT_PLAN.md` içinde tutulur; `npm audit fix --force` çalıştırılmaz.

## Ana Route'lar

- `/` (auth-first yönlendirme: `/login` veya `/dashboard/today`)
- `/login`
- `/signup`
- `/verify-email`
- `/forgot-password`
- `/reset-password`
- `/auth/callback`
- `/onboarding` (yönlendirme: `/signup` veya `/dashboard/today`)
- `/dashboard/today`
- `/dashboard/day-flow`
- `/dashboard/plan`
- `/dashboard/companion`
- `/dashboard/nutrition`
- `/dashboard/progress`
- `/dashboard/settings`

`/dashboard/streak`, `/dashboard/reports` ve `/dashboard/suggestions` `/dashboard/progress`'e yönlenir. Ayrıntı `docs/ARCHITECTURE.md` > Route Scope.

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
- Yeni büyük redesign veya navigasyon yapısı değişikliği. 2026-10 liquid glass redesign'ı kullanıcı isteğiyle yapıldı; kararlar `docs/DECISIONS.md` içindedir.
- Mobile auth/API/deep link/design entegrasyonunu tek PR'da karıştırmak.
- Payment/subscription.
- Finance integration ve beslenme takibi dışındaki health integration. Beslenme takibi kullanıcının kendi hesabı için kapsamdadır (`docs/DECISIONS.md`, `docs/NUTRITION_PLAN.md`).
- Asistanın onay kuralını gevşetmek: silme, toplu değişiklik ve takvim yazması onaysız yapılmaz (kurallar `docs/AI_TOOL_CALLING_PLAN.md`).

Mobile M8 auth ve task data foundation vardır; manual device smoke ve production-grade secure token storage ayrı hardening alanıdır. Domain logic UI katmanından ayrı tutulmalıdır.

## Lisans

MIT; tam metin [`LICENSE`](LICENSE) dosyasındadır.
