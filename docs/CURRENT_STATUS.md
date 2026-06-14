# Current Status

Son güncelleme: 2026-06-13

Bu dosya güncel repo ve release durumunu tutar. Kalıcı mimari `ARCHITECTURE.md`, kararlar `DECISIONS.md`, env/deployment doğrulamaları `ENVIRONMENT_STATUS.md`, phase yönü `ROADMAP.md` içindedir.

## Aktif Odak

- Public beta release gate kapatma.
- Business logic, auth, AI cost guard, observability ve mevcut MVP flow'larını sağlam tutma.
- Yeni feature, büyük redesign, Clerk migration veya eski migration rewrite yok.

## Mevcut MVP

- Monorepo root: npm workspaces + Turborepo.
- Web app: `apps/web` altında Next.js 15 App Router + React 19.
- Mobile app: `apps/mobile` altında Expo TypeScript bootstrap.
- Shared package iskeletleri: `packages/shared`, `packages/design`, `packages/config`, `packages/api-client`.
- Supabase Auth ve Supabase Postgres.
- Auth flow'ları: login, signup, verify email, forgot/reset password, OAuth callback.
- Protected dashboard: Today, Gün Akışı, Plan, Streak, Reports, Suggestions, Settings.
- Task CRUD, completion, undo ve progress etkileri RPC/data layer ile yönetiliyor.
- XP/rank/streak ve reports/suggestions ağırlıklı olarak task verisinden türetiliyor.
- Server-side Gemini AI chat.
- AI thread/message persistence.
- Explicit Memory v1 ve Settings içinden memory yönetimi.
- `ai_logs` observability MVP.
- Sentry runtime exception monitoring.
- Playwright E2E smoke altyapısı.
- Public beta AI günlük kullanım limiti:
  - `user`: 5/gün
  - `tester`: 20/gün
  - `admin`: 100/gün

## Public Beta Gate'leri

Critical:

- Critical blocker yok.

Important:

- Supabase leaked password protection şu an aktif değil. Supabase bu ayarı Pro plan ve üzeri için sunduğu için public beta kapsamında bilinçli kabul edilmiş platform/plan limiti olarak takip ediliyor. Owner: Ahmed. Gelecek aksiyon: Supabase projesi Pro plana geçince ayar açılacak.
- `npm audit` bulguları ayrı dependency branch'inde çözülmeli.
- Hosted/local legacy migration baseline farkı yeni Supabase ortamı bootstrap edilmeden önce ayrıca doğrulanmalı.
- AI limit `429` targeted smoke manuel veya ayrı düşük maliyetli test olarak çalıştırılmalı.

Later:

- Habit/goal user-facing flow.
- Daily plan generation.
- Native mobile.
- Subscription/payment.
- Finance/health/partner integrations.

## Kapanan Public Beta Riskleri

- AI cost guard eklendi.
- Hosted Supabase migration uygulandı: `20260610104405_add_ai_daily_usage_limits`.
- Repo tarafında AI usage refund bypass hardening migration'ı hazırlandı; hosted uygulama ayrıca migration apply gerektirir.
- Explicit memory komutlarının Gemini'ye gitmeden ve AI günlük kotası tüketmeden işlenmesi kodda hazırlandı.
- Aktif memory limitinin kullanıcı başına 50 olarak uygulanması kod ve migration tarafında hazırlandı.
- Auth raw provider error mesajları sade Türkçe mesajlara map edildi.
- Rank fallback launch blocker değil.
- Eski `/dashboard/habits`, `/dashboard/goals`, `/dashboard/weekly`, `/dashboard/profile` route'ları smoke scope dışı.
- Lint, build ve E2E son kontroller geçti.

## Aktif Smoke Route Scope

- `/`
- `/login`
- `/signup`
- `/dashboard/today`
- `/dashboard/day-flow`
- `/dashboard/plan`
- `/dashboard/streak`
- `/dashboard/reports`
- `/dashboard/suggestions`
- `/dashboard/settings`
- `/dashboard/companion`

## Teknik Borç

- `apps/web/lib/dashboard-data.ts` reports/streak/suggestions için compatibility yükü taşıyor.
- Settings persistence kararı sadeleştirilmeli: Supabase-backed mi local-only mi?
- AI cevap kalitesi senaryo bazlı QA ile izlenmeli.
- Sentry client bundle etkisi takip edilmeli.
- Dependency audit ayrı task olarak ele alınmalı.
- Monorepo sonrası Vercel root directory/app root ayarı `apps/web` olarak doğrulanmalı.
- M2 ile shared/design/config/api-client paket iskeletleri oluşturuldu; Expo app hâlâ oluşturulmadı ve yeni feature/UI değişikliği yapılmadı.
- M3 ile Mobile / Expo readiness planı oluşturuldu. Expo app henüz başlatılmadı.
- M4 ile Expo mobile app bootstrap edildi. Auth, API entegrasyonu ve yeni design uygulanmadı.
- M5 ile mobile kalite altyapısı ve navigation/screen skeleton hazırlandı. Auth/API/design entegrasyonu yapılmadı.
- M6 ile Expo Go/device smoke uyumluluğu ele alındı. Auth/API/design entegrasyonu yapılmadı.
- M6.1 ile mobile app Expo SDK 55 hattına indirildi. Auth/API/design entegrasyonu yapılmadı.
- M6.2 ile mobile app Expo SDK 54 hattına indirildi. Auth/API/design entegrasyonu yapılmadı.
- M6.2 audit kararı: Expo Go fiziksel cihaz uyumluluğu için SDK 54 tercih edildi. `npm audit` SDK 54 transitive dependency zinciri nedeniyle 4 moderate vulnerability veriyor; NPM fix SDK 56'ya yükselttiği ve cihaz uyumluluğunu bozacağı için bu aşamada uygulanmadı. Risk geçici olarak kabul edildi; Expo Go/device uyumluluğu güncellenince SDK upgrade + audit cleanup ayrı PR olarak ele alınacak.
- M7 ile web + mobile bootstrap final smoke tamamlandı. Expo SDK 54 ile fiziksel telefonda Expo Go açılışı doğrulandı; auth/API/design entegrasyonu sonraki fazlara bırakıldı.

## Sıradaki En Doğru İşler

1. Mobile auth/deep link/API contract entegrasyonuna başlamadan önce küçük bir M8 planı çıkar.
2. Public beta auth smoke'u canlı ortamda tekrar çalıştır.
3. AI limit `429` targeted smoke'u çalıştır.
4. Expo Go/device uyumluluğu güncellenince SDK upgrade + audit cleanup için ayrı dependency PR'ı aç.
5. Supabase Pro plana geçilirse leaked password protection ayarını aç ve doğrula.
