# Current Status

Son güncelleme: 2026-06-26

Bu dosya güncel repo ve release durumunu tutar. Kalıcı mimari `ARCHITECTURE.md`, kararlar `DECISIONS.md`, env/deployment doğrulamaları `ENVIRONMENT_STATUS.md`, phase yönü `ROADMAP.md` içindedir.

## Aktif Odak

- Release/M8 remote hardening phase main üzerinde kapandı.
- Yeni feature phase'i temiz branch/worktree üzerinden başlayabilir.
- Business logic, auth, AI cost guard, observability ve mevcut MVP flow'larını sağlam tutma.
- Onboarding implementation repo tarafında tamamlandı; hosted Supabase onboarding migration apply ve MCP smoke bu branch'te geçti.
- Büyük redesign, payment, tool calling, AI DB mutation, Clerk migration veya eski migration rewrite yok.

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
- Onboarding placeholder landing + 6 step draft + auth handoff flow'u repo tarafında eklendi.
- AI preference source-of-truth için `user_preferences` contract/RPC/API/web settings akışı eklendi.
- `product_events` onboarding/first-task CTA sinyalleri için `ai_logs` dışı minimal event yüzeyi olarak eklendi.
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

- `npm audit` kalan moderate bulguları Expo/RN major upgrade hattına bağlıdır; `DEPENDENCY_AUDIT_PLAN.md` içinde deferred olarak tutulur.
- Hosted/local legacy migration baseline farkı yeni Supabase ortamı bootstrap edilmeden önce ayrıca doğrulanmalı.
- Supabase leaked password protection kod/migration yüzeyi değildir; mevcut public beta kapsamında accepted external platform limitation olarak kalır.

Later:

- Habit/goal user-facing flow.
- Daily plan generation.
- Native mobile.
- Subscription/payment.
- Finance/health/partner integrations.

## Kapanan Public Beta Riskleri

- AI cost guard eklendi.
- Hosted Supabase migration uygulandı: `20260610104405_add_ai_daily_usage_limits`.
- Hosted Supabase migration uygulandı: `20260614165445_harden_ai_usage_and_memory_limits`.
- Hosted Supabase migration uygulandı: `20260616120000_add_onboarding_preferences`.
- Hosted/local legacy migration baseline drift repair edildi: `001 002 003 004 005 006 008` remote history'de applied olarak işaretlendi; `007_task_atomic_rpc_and_progress.sql` hosted history ile eşleşmek için `20260522161655_task_atomic_rpc_and_progress.sql` adına taşındı.
- Hosted onboarding MCP smoke geçti: `user_preferences`, `onboarding_responses`, `product_events`, RPC wrappers, RLS, idempotency, invalid payload rejection, PII guard ve rollback temizliği doğrulandı.
- Explicit memory komutlarının Gemini'ye gitmeden ve AI günlük kotası tüketmeden işlenmesi tamamlandı.
- Aktif memory limitinin kullanıcı başına 50 olarak uygulanması kod, migration ve hosted Supabase tarafında tamamlandı.
- Auth raw provider error mesajları sade Türkçe mesajlara map edildi.
- Production auth/env/redirect smoke 2026-06-14 canlı ortamda tekrar geçti.
- Hosted Supabase task RPC lifecycle smoke 2026-06-14 canlı ortamda tekrar geçti.
- AI limit `429` targeted smoke 2026-06-14 production ortamında geçti; limit doluyken normal chat 429 döndü, sayaç artmadı ve mesaj persist edilmedi.
- Limit doluyken explicit memory command 2026-06-14 production ortamında quota tüketmeden işlendi.
- Rank fallback launch blocker değil.
- Eski `/dashboard/habits`, `/dashboard/goals`, `/dashboard/weekly`, `/dashboard/profile` route'ları smoke scope dışı.
- Lint, build ve E2E son kontroller geçti.
- M8 remote/static/hosted smoke infrastructure PR #28 ile main'e alındı; bu PR M8 full manual gate kapatma işi değildir.
- Dependency audit high `undici` ve OpenTelemetry transitive patch cleanup tamamlandı; audit sonucu high/critical bulgu kalmadı.

## Aktif Smoke Route Scope

- `/`
- `/onboarding`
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
- Settings persistence ayrımı: AI preference DB-backed, appearance/density localStorage. Geniş settings migration ayrı fazda değerlendirilmeli.
- AI cevap kalitesi senaryo bazlı QA ile izlenmeli.
- Sentry client bundle etkisi takip edilmeli.
- Dependency audit ayrı task olarak ele alınmalı.
- Monorepo sonrası Vercel root directory/app root ayarı `apps/web` olarak doğrulanmalı.
- Mobile bootstrap hattı M0-M7 tamamlandı. Web app `apps/web`, mobile app `apps/mobile`, shared/design/config/api-client paket iskeletleri ve Expo SDK 54 cihaz smoke'u hazır.
- M8 mobile auth + data foundation kodu eklendi: Supabase RN client, AsyncStorage session persistence, email/password login/signup, session restore, logout, Today read ve task create/update/delete/complete RPC akışları.
- M8 mobile static/config validation ve hosted auth/task lifecycle smoke 2026-06-26 geçti: Expo Doctor, Expo Android export temp env map ile, mobile lint/build, root lint/build, E2E ve `npm.cmd run smoke:m8-mobile-hosted` doğrulandı.
- M8 mobile manual device smoke ve ikinci kullanıcı cross-user negative smoke Codex Remote ortamında external/manual checklist olarak kalır; yeni feature phase'ini bloke eden aktif repo işi değildir. `apps/mobile/.env.local` key adları bu çalışma alanında doğrulandı; secret değerler yazdırılmadı.
- Dependency audit kalan moderate bulguları Expo SDK 56 / React Native 0.86 major upgrade hattındadır; güncel snapshot ve kararlar `DEPENDENCY_AUDIT_PLAN.md` içinde tutulur. `npm audit fix --force` veya Expo SDK major upgrade bu phase kapsamında yapılmadı.
- Mobile AsyncStorage token persistence public beta / M8 için kabul edildi; production öncesi SecureStore / Keychain / Keystore audit'i future security hardening item olarak takip edilmeli.

## Sıradaki En Doğru İşler

1. Yeni feature phase'i için temiz branch/worktree aç.
2. AI read-only insights implementation planlanacaksa `AI_READ_ONLY_INSIGHTS_PLAN.md` contract'ını takip et.
3. Kalan dependency audit moderate bulguları için Expo/RN major upgrade planı gerektiğinde `DEPENDENCY_AUDIT_PLAN.md` doğrultusunda ayrı branch aç.

## External / Manual Checklist

- Android cihaz/emulator hazırlanarak M8 manual device smoke'u çalıştır.
- İkinci test kullanıcısıyla mobile task cross-user ownership negatif testini tamamla.
- Vercel production auto-deploy sonrası route smoke'u tekrar doğrula.
