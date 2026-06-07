# Mimari

Bu dosya kalıcı teknik mimari için source of truth'tur. Canlı/env/deployment durumu `ENVIRONMENT_STATUS.md`, güncel blocker ve teknik borç listesi `CURRENT_STATUS.md` içinde tutulur.

## Stack

Repo dosyalarından doğrulanan ana stack:

- Next.js 15 App Router.
- React 19.
- TypeScript.
- Tailwind CSS.
- `@supabase/ssr` ve `@supabase/supabase-js`.
- Supabase Auth ve Supabase Postgres.
- Supabase RLS ve SQL migration dosyaları.
- Task/progress mutation için Supabase RPC.
- Gemini REST API, server-side Next.js route üzerinden.
- `@sentry/nextjs` runtime exception monitoring.
- Recharts.
- lucide-react.
- motion.
- Playwright E2E smoke test altyapısı.

## Klasör Yapısı

```txt
app/
  api/ai/chat/route.ts
  api/ai/memories/route.ts
  auth/callback/route.ts
  dashboard/
  login/
  signup/
  forgot-password/
  reset-password/
  verify-email/

components/
  dashboard/
  layout/
  mascot/
  rank/
  reports/
  tasks/
  ui/

lib/
  ai/
  features/
  monitoring/
  supabase/
  dashboard-data.ts
  task-data.ts
  use-dashboard-data.ts

supabase/
  config.toml
  migrations/

tests/e2e/

instrumentation.ts
instrumentation-client.ts
sentry.server.config.ts
sentry.edge.config.ts
```

## Ana Route'lar

- `/` route'u geçerli session varsa `/dashboard/today`, yoksa `/login` sayfasına yönlendirir.
- `/login` e-posta/şifre login ve Google OAuth başlangıcı; geçerli session varsa server-side `/dashboard/today` yönlendirmesi yapar.
- `/signup` e-posta/şifre signup ve Google OAuth başlangıcı.
- `/verify-email` 6 haneli OTP doğrulama.
- `/forgot-password` recovery code flow ve password update.
- `/reset-password` callback/session exchange sonrası password reset.
- `/auth/callback` Supabase auth code exchange.
- `/dashboard/today` ana günlük dashboard.
- `/dashboard/plan` haftalık/aylık planlama.
- `/dashboard/streak` task-derived streak ve rank progress.
- `/dashboard/reports` haftalık task/XP raporları.
- `/dashboard/suggestions` read-only içgörüler.
- `/dashboard/settings` profil, AI/bellek yönetimi, görünüm, yoğunluk ve gizlilik temelleri.
- `/dashboard/companion` route'u `/dashboard/today` sayfasına yönlendirir.

## Data Flow

Task akışı:

1. Client component'ler `lib/use-dashboard-data.ts` hook'unu kullanır.
2. Hook, browser Supabase client ile task/profile data layer'a erişir.
3. Task reads `tasks`, `task_labels` ve `task_label_links` tablolarından gelir.
4. Supabase row'ları `lib/features/tasks/mappers.ts` ile app modeline map edilir.
5. Task create/update/complete/delete işlemleri RPC fonksiyonları üzerinden yapılır.
6. Task completion XP/rank/streak etkisi database logic tarafında güncellenir.
7. Today, Plan, Reports, Streak ve Suggestions verileri task bundle üzerinden türetilir.

Önemli sınır:

- UI componentleri domain calculation ile şişirilmemeli.
- `lib/features` altında type, mapper, selector, calculation ve service ayrımı korunmalı.
- `lib/dashboard-data.ts` compatibility/facade yükü taşıyor; genişletmek yerine zamanla dedicated feature module'lerine ayrılmalı.

## Auth Mimarisi

- Supabase server/browser client'ları `lib/supabase/server.ts` ve `lib/supabase/client.ts` içindedir.
- `middleware.ts`, Supabase auth cookie refresh davranışını yönetir.
- `app/dashboard/layout.tsx`, dashboard route'larını `supabase.auth.getUser()` ile korur.
- `app/page.tsx` ve `app/login/page.tsx`, geçerli session varsa server-side `/dashboard/today` yönlendirmesi yapar.
- Oturumsuz dashboard erişimi `/login` sayfasına yönlendirilir.
- Dashboard layout auth sonrası `bootstrap_user` RPC çağırır.
- Login `signInWithPassword`, signup `signUp`, OAuth `signInWithOAuth` kullanır.
- `/auth/callback`, `exchangeCodeForSession` ile code exchange yapar.
- Verify/forgot/reset akışları Supabase OTP/recovery/password update API'lerini kullanır.

Risk:

- Raw provider auth error'ları client'a sızmamalı.
- Supabase Auth SMTP/OAuth dashboard ayarları repo dosyalarından var/yok diye yorumlanmamalı; canlı smoke test gerekir.

## Database / Supabase Mimarisi

Migration dosyalarında ana tablolar:

- `profiles`, `user_settings`
- `goals`
- `task_labels`, `tasks`, `task_label_links`
- `habits`, `habit_logs`
- `daily_checkins`, `daily_plans`, `daily_plan_blocks`
- `streaks`, `xp_events`, `ranks`
- `ai_threads`, `ai_messages`
- `user_memories`
- `ai_logs`

Kalıcı kararlar:

- Public user-owned tablolarda RLS açık olmalı.
- Ownership policy'leri authenticated user ownership mantığına dayanmalı.
- XP/rank/streak etkileyen task mutation'ları atomic RPC akışında kalmalı.
- Privileged RPC internals public execution surface dışında tutulmalı; public wrapper'lar kontrollü kalmalı.
- Eski migration history rahatça düzenlenmez; yeni değişiklik için yeni migration tercih edilir.

Önemli RPC'ler:

- `bootstrap_user`
- `create_task_with_label`
- `update_task_with_label`
- `set_task_completion`
- `delete_task_with_progress`

## AI / LLM Mimarisi

- AI route: `app/api/ai/chat/route.ts`.
- Memory management route: `app/api/ai/memories/route.ts`.
- Provider: Gemini REST API.
- `GEMINI_API_KEY` server-side kalır.
- GET/POST auth gerektirir.
- User message trim edilir ve limitlenir.
- Chat history sınırlı tutulur.
- Chat thread'leri `ai_threads` içinde tutulur; aynı tarihte birden fazla thread açılabilir ve UI gün gruplu, açılır/kapanır geçmiş panelinden thread seçebilir.
- Thread konu başlığı ek AI çağrısı yapmadan ilk kullanıcı mesajından deterministic olarak türetilir; custom title varsa korunur.
- User ve assistant mesajları `ai_messages` içine yazılır.
- Context builder `lib/ai/context-builder.ts`.
- Memory context builder `lib/ai/memory-builder.ts`.
- Explicit memory service `lib/ai/memory-service.ts`.
- Prompt helper'ları `lib/ai/today-assistant.ts`.
- AI observability logger `lib/ai/ai-logger.ts`.

Mevcut davranış:

- Assistant öneri ve yönlendirme yapabilir.
- Task veya planları doğrudan mutate etmez.
- Açık "hatırla" komutları memory kaydı oluşturabilir.
- Açık "unut" komutları matching memory soft delete edebilir.
- Belirsiz veya hassas memory komutlarında DB write yapılmaz.

Tool calling planı için `AI_TOOL_CALLING_PLAN.md` okunmalı.

## Monitoring Mimarisi

- `ai_logs`, ürün içi AI observability için kullanılır.
- `ai_logs` raw prompt, raw app context, raw memory content veya kullanıcı mesajı tutmaz.
- Sentry runtime/frontend/API/edge exception monitoring için kullanılır.
- Sentry `ai_logs` yerine geçmez.
- Sentry scrubber `lib/monitoring/sentry-scrubber.ts` içindedir.
- Sentry config dosyaları:
  - `instrumentation-client.ts`
  - `instrumentation.ts`
  - `sentry.server.config.ts`
  - `sentry.edge.config.ts`
  - `app/global-error.tsx`

## Environment Variables

Env key yüzeyi ve canlı doğrulama durumu `ENVIRONMENT_STATUS.md` içinde tutulur.

Kalıcı kural:

- Public olmayan secret'lar browser'a expose edilmez.
- Env değerleri markdown içine yazılmaz.
- `NEXT_PUBLIC_*` dışındaki secret key'ler server-only kalır.

## Kısa Riskler

- Habit/goal/daily plan schema var ama görünür product flow yok.
- Rank SVG asset stratejisi eksik.
- Settings persistence kısmen localStorage-backed.
- Hosted migration drift canlı doğrulama gerektirir.
- AI cevap kalitesi senaryo bazlı QA gerektirir.
