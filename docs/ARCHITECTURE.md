# Mimari

Bu dosya kalıcı teknik mimariyi özetler. Canlı/env durumu `ENVIRONMENT_STATUS.md`, güncel gate'ler `CURRENT_STATUS.md`, kararlar `DECISIONS.md` içindedir.

## Stack

- npm workspaces + Turborepo monorepo.
- Node.js 24 LTS + npm 11.12.1.
- `apps/web` altında Next.js 16 App Router.
- `apps/mobile` altında Expo SDK 57 + React Native 0.86 TypeScript uygulaması.
- React 19 + TypeScript.
- Tailwind CSS.
- Supabase Auth, Supabase Postgres, RLS ve RPC.
- Anthropic Claude API, resmi `@anthropic-ai/sdk` ile server-side route üzerinden.
- Sentry runtime exception monitoring.
- Playwright E2E smoke.

## İsimlendirme ve Kalıcı Kimlikler

- Kullanıcıya görünen ürün adı `LumiMate AI`.
- GitHub ve Vercel project slug'ı `lumimate-ai`.
- Production domain `lumimateai.com` olarak kalır.
- Workspace package scope'u `@lumimate/*`, browser storage prefix'i `lumimate:*` ve mobile deep-link scheme'i `lumimate://` olarak korunur.
- Supabase project ref ve bu ref'ten türeyen API URL'leri yeniden adlandırılmaz.
- GitHub Actions credential'sız PR quality/schema gate'i ve ayrı hosted release smoke.

## Ana Klasörler

```txt
apps/web/app/         App Router route'ları
apps/web/components/  UI ve feature componentleri
apps/web/lib/         data layer, AI, monitoring, Supabase client'ları
apps/mobile/          Expo TypeScript mobile bootstrap
packages/shared/      framework bağımsız type/constant/business rule iskeleti
packages/design/      ortak design token kategori iskeleti
packages/config/      ileride ortak configler için yer tutucu
packages/api-client/  ileride backend API contract/client alanı
supabase/migrations/ SQL migration geçmişi
tests/e2e/           Playwright smoke testleri
docs/                source-of-truth dokümantasyon
```

## Route Scope

Public beta aktif route'ları:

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

Eski `/dashboard/habits`, `/dashboard/goals`, `/dashboard/weekly`, `/dashboard/profile` route'ları şu an public beta scope dışıdır.

## Auth

- Supabase server/browser client'ları `apps/web/lib/supabase/server.ts` ve `apps/web/lib/supabase/client.ts` içindedir.
- Mobile Supabase React Native client `apps/mobile/src/lib/supabase.ts` içindedir.
- `apps/web/proxy.ts` Supabase auth cookie refresh akışını yönetir.
- Dashboard route'ları server-side auth guard ile korunur.
- Auth sonrası `bootstrap_user` RPC kullanılır.
- Mobile M8 auth sonrası da `bootstrap_user` RPC kullanır; auth state `onAuthStateChange` event'i, tek in-flight bootstrap ve epoch guard ile uygulanır.
- Auth provider teknik hataları kullanıcıya raw gösterilmez.
- SMTP/OAuth ayarları Supabase Dashboard tarafında doğrulanır.
- Mobile M8 session persistence AsyncStorage ile yapılır; SecureStore / Keychain / Keystore production öncesi ayrı security hardening adayıdır.

## Task / Progress Data Flow

- UI `apps/web/lib/use-dashboard-data.ts` ve data layer üzerinden çalışır.
- Mobile Today `apps/mobile/src/services/tasks.ts` içindeki sade Supabase service layer üzerinden çalışır.
- Web/mobile task reads yalnız `list_tasks_in_date_range` bounded cursor RPC'sinden gelir; eski şema için direct-table fallback yoktur.
- Web dashboard sayfaları ihtiyaç duydukları tarih aralığını `useDashboardTaskRange` / `useDashboardDefaultTaskRange` ile bildirir; Plan'ın seçtiği aralık diğer sayfalara taşınmaz ve yalnız en son task/analytics isteği state'e yazar.
- App modeli `apps/web/lib/features/tasks` mapper/selector katmanında üretilir.
- Task create/update/complete/archive/restore RPC/service sınırında kalır.
- XP/rank/streak etkileri client UI içine yayılmaz.
- Reports/Streak `get_task_dashboard_analytics` üzerinden exact 14 günlük haftalık ve 10 günlük recent aggregate okur; güncel seri istek günü (`p_today`) üzerinden canlı hesaplanır, `streaks.current_count` mutation olmayan günlerde bayat kalabileceği için okunmaz. Incomplete/error durumda sahte sıfır metrik render edilmez.
- Aynı kullanıcı progress mutation'ları `app_private.lock_user_progress` transaction advisory lock'u ile serialize edilir. Delete undo `app_private.task_delete_snapshots` üzerinden aynı task ID ve ilişkileri korur.
- `@lumimate/shared` generated Supabase type'ları ile task category/priority/status/color/date contract'ının source-of-truth'udur.

## Supabase

Önemli tablolar:

- `profiles`, `user_settings`
- `tasks`, `task_labels`, `task_label_links`
- `ranks`, `xp_events`, `streaks`
- `ai_threads`, `ai_messages`
- `user_memories`
- `ai_logs`
- `ai_usage_daily`
- `app_private.ai_usage_overrides`: kullanıcı bazlı AI günlük limit override'ı; RLS açık, policy yok, yalnız owner (`postgres`) yetkili.
- Beslenme (`NUTRITION_PLAN.md`): `nutrition_profiles`, `foods`, `meal_entries`, `weight_logs`, `water_logs`. Hepsi `profiles` üzerinden cascade ile silinir; authenticated yalnız kendi satırlarını select eder, direkt yazma yetkisi yoktur.

Önemli RPC'ler:

- `bootstrap_user`
- `create_task_with_label`
- `update_task_with_label`
- `set_task_completion`
- `delete_task_with_progress`
- `archive_task_with_progress`
- `restore_task_with_progress`
- `list_tasks_in_date_range`
- `get_task_dashboard_analytics`
- `consume_ai_daily_usage`
- Beslenme yazma: `upsert_nutrition_profile`, `add_meal_entries`, `update_meal_entry`, `delete_meal_entry`, `upsert_food`, `delete_food`, `add_water_log`, `delete_water_log`, `upsert_weight_log`, `delete_weight_log` (`app_private` security definer gövde + public security invoker wrapper).
- Beslenme okuma: `get_nutrition_day` (günlük özet jsonb), `get_nutrition_week` (7 günlük satırlar); security invoker, RLS altında çalışır.
- `refund_ai_daily_usage` legacy/private function olarak kalabilir ama authenticated kullanıcıya execute açık değildir.

Kurallar:

- Public user-owned tablolarda RLS açık olmalı.
- Frontend sorununu çözmek için RLS zayıflatılmaz.
- Eski migration history rewrite edilmez.
- Hosted migration state'i lokal dosyalarla aynı varsayılmaz.

## AI / LLM

- Ana route: `apps/web/app/api/ai/chat/route.ts`.
- Provider: Anthropic Claude API (`@anthropic-ai/sdk`); chat modeli `ANTHROPIC_MODEL` env'inden okunur, varsayılan `claude-sonnet-5-5`. Safety classifier reddi için server-side fallback (`fallbacks: "default"`) açıktır.
- GET/POST auth gerektirir.
- Beslenme ayrıştırma route'u: `apps/web/app/api/nutrition/parse/route.ts` (POST, auth zorunlu). Öğün metnini (`kind: "meal"`) veya paket besin tablosu fotoğrafını (`kind: "label"`) structured output (JSON schema) ile ayrıştırır, çıktıyı `lib/ai/nutrition/` validator'larıyla ayrıca doğrular ve yalnız sonucu döner; kayıt yapmaz. Model `ANTHROPIC_NUTRITION_MODEL` env'inden okunur, varsayılan `claude-opus-5-5`, effort `medium`, server-side fallback açık. Chat ile aynı günlük AI kotasını tüketir. İstek gövdesinde yalnız metin (veya görsel) gelir; öğün bağlamı (bugünkü kayıtlar ve en fazla 50 kütüphane kalemi) route'ta oturum sahibinin verisinden `get_nutrition_day` ve `foods` ile okunur (`lib/ai/nutrition/context.ts`), okunamazsa kota tüketilmeden 500 döner.
- Beslenme UI akışı (`/dashboard/nutrition`, Bugün ekranındaki "Ne yedin?" kartı): `components/nutrition/MealLogComposer` metni parse route'una gönderir, dönen kalemler `MealConfirmDialog` onay kartında düzenlenir; kayıt yalnız "Ekle" ile `add_meal_entries` (source `ai`) RPC'siyle yapılır, işaretlenen düzeltmeler `upsert_food` (`ai_correction`) ile kütüphaneye yazılır. İstemci servisleri ve saf dönüşümler `lib/features/nutrition/` altındadır (`DataResult`/`MutationResult`, RPC hata kodları Türkçe mesaja eşlenir, gün anahtarı İstanbul).
- Ortak Anthropic client (60 sn timeout, 1 retry, `logLevel: "warn"`), SDK hata eşleme ve token toplama `lib/ai/anthropic-client.ts` içindedir.
- Normal chat ve explicit memory akışları persist edilir.
- Chat title ilk kullanıcı mesajından deterministic türetilir.
- Explicit Memory v1 açık komutlarla çalışır; implicit extraction yoktur.
- AI task/plan mutate etmez.
- Günlük AI limitleri server-side RPC ile uygulanır:
  - `user`: 5/gün
  - `tester`: 20/gün
  - `admin`: 100/gün
- Kullanıcı bazlı override (`app_private.ai_usage_overrides`, 1–1000/gün) varsa rol limitinin yerine geçer. Efektif limit `consume_ai_daily_usage` içinde çözülür ve yanıttaki `limit` alanında döner; `profiles.ai_daily_limit` yalnız rol varsayılanını tutar.
- Override'lar Supabase SQL editor'dan yönetilir; değişiklik bir sonraki istekte geçerli olur, günün sayacı sıfırlanmaz:

  ```sql
  -- Ekle veya güncelle
  insert into app_private.ai_usage_overrides (user_id, daily_limit, reason)
  values ('<auth-user-uuid>', 1000, 'Sahip hesap')
  on conflict (user_id) do update
  set daily_limit = excluded.daily_limit,
      reason = excluded.reason;

  -- Kaldır (rol limitine döner)
  delete from app_private.ai_usage_overrides
  where user_id = '<auth-user-uuid>';
  ```

- Limit doluysa LLM çağrısı yapılmadan `429` döner.
- Explicit memory komutları AI sağlayıcısına gitmez ve günlük AI kotası tüketmez.
- Normal chat için limit provider çağrısından önce enforce edilir; consume sonrası provider/persistence hatasında quota refund edilmez.
- `ai_threads` ve `ai_messages` RLS ile user-owned kalır. `ai_messages.role` DB tarafında `user` ve `assistant` ile sınırlıdır. Route ve direkt DB insert aynı authenticated rolü kullandığı için assistant metadata direct insert'i tamamen ayrılamaz; bu cost doğurmaz ama history/observability kirliliği accepted limitation'dır.
- `user_memories` aktif kayıt limiti kullanıcı başına 50'dir; soft-delete edilen kayıtlar sayılmaz.

## Monitoring

- `ai_logs` AI ürün observability içindir.
- Sentry runtime/frontend/API/edge exception monitoring içindir.
- Sentry ve `ai_logs` birbirinin yerine geçmez.
- Raw prompt, raw context, raw user message, raw memory content ve secret loglanmaz.
- Mobile M8 AI chat içermez; ileride mobile AI için cookie yerine Bearer-token destekli ayrı server API contract gerekir.

## CI / Security Header

- PR quality gate: temiz `npm ci`, ESLint CLI, strict typecheck, deterministic unit test, build ve high-level npm audit.
- PR schema gate: migration filename/content kontrolü, local Supabase migration reset ve schema lint.
- Hosted auth/AI/LLM smoke manual/scheduled release workflow'unda çalışır; gerekli credential eksikse workflow fail eder.
- E2E Turbo cache kapalıdır.
- Security header'ları Next.js route header contract'ından uygulanır. CSP preview/development için report-only, production için enforce edilir.

## PWA

- `apps/web/app/manifest.ts` Next metadata route'u olarak `/manifest.webmanifest` sunar; `<link rel="manifest">` Next tarafından eklenir. `start_url` `/dashboard/today`, `scope` `/`, `display` `standalone`; renkler `globals.css` canvas/lilac token'larındandır.
- İkonlar `apps/web/public/icons/` altındadır (192/512 `any`, 512 `maskable`, 180x180 `apple-touch-icon`) ve `scripts/generate-pwa-icons.mjs` ile `public/assets/logo-icon.svg`'den üretilir; elle düzenlenmez.
- iOS meta'ları (`appleWebApp`, apple-touch-icon) ve `theme-color` root `layout.tsx` içindeki `metadata`/`viewport` export'larındadır.
- `proxy.ts` matcher'ı `.webmanifest` ve görsel uzantılarını hariç tutar; manifest ve ikonlar oturum yenilemesi yapılmadan public sunulur. Dashboard auth guard'ı bundan etkilenmez. CSP `manifest-src 'self'` ve `img-src 'self'` ile bunlara izin verir.
- Service worker ve offline önbellek yoktur: AI ve veri akışları zaten ağ gerektirir. Chrome menüden kurulum ("Uygulamayı yükle") için service worker istemez; otomatik kurulum istemi gelmeyebilir, kurulum menüden yapılır.

## Env

Env key yüzeyi `ENVIRONMENT_STATUS.md` içinde tutulur.

Kurallar:

- Secret değerleri markdown'a yazılmaz.
- `NEXT_PUBLIC_*` dışındaki secret'lar browser'a expose edilmez.
- Mobile için yalnızca `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` public env olarak kullanılır.
- Supabase Auth SMTP/OAuth ve redirect ayarları dashboard üzerinden doğrulanır.

## Kısa Riskler

- Supabase leaked password protection kod/migration yüzeyi değildir; public beta kapsamında accepted external platform limitation olarak kalır.
- Dependency audit ayrı branch ister.
- Habit/goal/daily plan schema var ama görünür product flow yok.
- Hosted/local legacy migration baseline yeni ortam bootstrap öncesi doğrulanmalı.
