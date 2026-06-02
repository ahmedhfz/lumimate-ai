# Mimari

## Teknoloji Stack'i

`package.json` ve repo dosyalarından doğrulananlar:

- Next.js 15 App Router.
- React 19.
- TypeScript.
- Tailwind CSS.
- `@supabase/ssr` ve `@supabase/supabase-js`.
- Supabase Auth ve Supabase Postgres.
- Supabase RLS ve SQL migration dosyaları.
- Task/progress mutation için Supabase RPC.
- Dashboard chart'ları için Recharts.
- İkonlar için lucide-react.
- Server-side Next.js route üzerinden Gemini REST API.
- Runtime exception monitoring için `@sentry/nextjs`.

Canlı doğrulananlar:

- Supabase hosted project: `Görev Takip`, ref `rvxruspxuqgcdtsqfigh`, region `eu-west-2`, status `ACTIVE_HEALTHY`.
- Supabase project URL: `https://rvxruspxuqgcdtsqfigh.supabase.co`.
- Vercel deployment: `https://lumimateai.com` canlı, `Server: Vercel` header'ı dönüyor ve kök route `/login` sayfasına yönleniyor.
- Lokal checkout `.vercel/repo.json` üzerinden Vercel project `ahmed-hafizoglu-s-projects/gorev-takip` ile linkli görünüyor.
- Production Vercel env tarafında Supabase, Gemini ve Sentry env kayıtları mevcut.
- Preview env tarafında `feature/mobile-ready-refactor` branch'i için Supabase, Gemini ve Sentry env kayıtları mevcut.
- Resend SMTP uygulama kodu bağımlılığı değildir; Supabase Auth SMTP konfigürasyonu olarak ele alınır.

## Klasör Yapısı

Doğrulanan üst seviye yapı:

```txt
app/
  api/ai/chat/route.ts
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

instrumentation.ts
instrumentation-client.ts
sentry.server.config.ts
sentry.edge.config.ts

public/
  assets/
```

Önemli mimari not:

- `lib/features/tasks` ve `lib/features/profile` altında type, mapper, selector, calculation ve service yapıları mevcut.
- `lib/dashboard-data.ts` hâlâ compatibility/facade layer gibi çalışıyor ve reports, streak, suggestions builder'larını içeriyor.
- Bu ayrım gelecekte Expo/React Native ve monorepo geçişini kolaylaştırmak için korunmalı ve genişletilmelidir.

## Ana Route'lar / Sayfalar

Doğrulanan route'lar:

- `/` route'u `/login` sayfasına yönlendirir.
- `/login` e-posta/şifre login ve Google OAuth başlangıcı.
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

## Veri Akışı

Task akışı repodan doğrulandı:

1. Client component'ler `lib/use-dashboard-data.ts` hook'larını kullanır.
2. Hook'lar `lib/supabase/client.ts` browser Supabase client'ını kullanır.
3. Task reads `tasks`, `task_labels` ve `task_label_links` tablolarından gelir.
4. Supabase row'ları `lib/features/tasks/mappers.ts` ile app modeline map edilir.
5. Task create/update/complete/delete işlemleri RPC fonksiyonlarını kullanır.
6. Task completion XP/rank/streak değerlerini database logic tarafında günceller.
7. UI; Today, Plan, Reports, Streak ve Suggestions verilerini task bundle üzerinden türetir.

Mevcut sınırlama:

- Reports, streak ve suggestions logic'leri hâlâ kısmen `lib/dashboard-data.ts` içinde. Bunlar ileride dedicated `lib/features` modüllerine ayrılmalı.

## Mobile / Monorepo Hazırlığı

Mevcut implementasyon tek Next.js app'tir. Repoda şu an Expo, React Native, Capacitor veya monorepo kurulumu yoktur.

Uzun vadeli teknik yön:

- Web ve native mobile UI ayrı tutulabilir.
- Ortak business logic, type, mapper, selector, calculation, validation ve service katmanları taşınabilir olmalıdır.
- `lib/features` yapısı bu hedefe hazırlık olarak düşünülmelidir.
- Shared logic içine Tailwind class, DOM API, `window`, `document`, `localStorage`, React hook veya Next.js router bağımlılığı eklenmemelidir.
- Supabase client/server erişimleri domain service katmanlarında kalmalı; UI componentlerine yayılmamalıdır.
- Monorepo kurulumu gelecekte değerlendirilebilir, ancak mevcut fazda yapılmamalıdır.

## Auth Mimarisi

Doğrulananlar:

- Supabase SSR/browser client'ları `lib/supabase/server.ts` ve `lib/supabase/client.ts` içinde.
- `middleware.ts`, `createServerClient` ile Supabase auth cookie refresh davranışını yönetir.
- `app/dashboard/layout.tsx`, dashboard route'larını `supabase.auth.getUser()` ile korur.
- Oturumsuz dashboard erişimi `/login` sayfasına yönlendirilir.
- Dashboard layout başarılı auth sonrası `bootstrap_user` RPC çağırır.
- Login `supabase.auth.signInWithPassword` kullanır.
- Signup `supabase.auth.signUp` kullanır.
- Login/signup Google OAuth'u `signInWithOAuth` ile başlatabilir.
- `/auth/callback`, `exchangeCodeForSession` ile code exchange yapar.
- E-posta doğrulama `verifyOtp` kullanır.
- Forgot/reset akışları Supabase recovery ve password update API'lerini kullanır.

Bilinen risk:

- Bazı auth UI error path'leri hâlâ provider `error.message` değerini fallback olarak gösterebilir. Production öncesi bu alanlar sade client mesajlarına çekilmeli.

## Database / Supabase Mimarisi

Migration dosyalarından doğrulananlar:

- Ana tablolar: `profiles`, `user_settings`, `goals`, `task_labels`, `tasks`, `task_label_links`, `habits`, `habit_logs`, `daily_checkins`, `daily_plans`, `daily_plan_blocks`, `streaks`, `xp_events`, `ai_threads`, `ai_messages`, `user_memories`, `ai_logs`.
- Public tablolarda RLS açık.
- Ownership policy'leri genel olarak authenticated user ownership mantığına dayanır.
- Rank seed 20 rank level oluşturur.
- `bootstrap_user` başlangıç profil/settings/rank/streak/default-label kayıtlarını hazırlar.
- Task write RPC'leri:
  - `create_task_with_label`
  - `update_task_with_label`
  - `set_task_completion`
  - `delete_task_with_progress`
- Sonraki migration privileged RPC gövdelerini `app_private` şemasına taşır ve public tarafta `security invoker` wrapper'lar bırakır.
- AI message policy'leri thread ownership etrafında sertleştirilmiştir.

Supabase MCP canlı doğrulaması:

- Hosted public schema'da yukarıdaki ana tablolar mevcut ve RLS açık.
- `ranks` seed'i hosted tarafta 20 satır olarak mevcut.
- `ai_threads` ve `ai_messages` tablolarında canlı veri mevcut; AI persistence sadece doküman düzeyinde değil, hosted DB'de de görülüyor.
- Public RPC wrapper'ları `security invoker`, `app_private` iç fonksiyonları `security definer` olarak ayrılmış durumda.
- Public task/progress RPC execute izinleri `authenticated` role ile sınırlı görünüyor.
- `ai_threads` ve `ai_messages` için `authenticated` role tarafında yalnızca `INSERT` ve `SELECT` grant'leri görünüyor.
- Supabase Edge Function bulunmuyor; AI akışı Next.js API route üzerinden ilerliyor.
- Hosted migration history, lokal `supabase/migrations` dosya listesiyle birebir aynı değildir; schema varlığı ayrıca doğrulansa da migration drift ihtimali göz ardı edilmemelidir.

Çelişki / boşluk:

- Rank seed `/assets/rank/rank-{n}.svg` referanslar, ancak `public/assets/rank` içinde şu an sadece `.gitkeep` var.
- Habits/goals/check-ins/daily-plans schema içinde var, fakat mevcut app route'larında görünür UI akışı doğrulanmadı.

## AI / LLM Mimarisi

Doğrulananlar:

- AI route: `app/api/ai/chat/route.ts`.
- Provider: Gemini REST API.
- Env değişkenleri:
- `GEMINI_API_KEY`
- `GEMINI_MODEL`, default `gemini-2.5-flash`.
- GET/POST için auth gerekir.
- Kullanıcı mesajı trim edilir ve 1200 karakterle sınırlanır.
- Modele gönderilen chat history son 10 mesajla sınırlıdır.
- Günlük thread, bugünün tarihiyle `ai_threads` içinde tutulur.
- User ve assistant mesajları `ai_messages` içine yazılır.
- Memory command sonucu oluşan assistant mesajları `ai_messages.metadata.memoryAction` alanında güvenli özet tutar; sayfa yenilenince chat içindeki "Bellek güncellendi" etkileşimi buradan geri yüklenir.
- Explicit memory komutları Gemini'ye gitmeden route-level rule-based servisle işlenir.
- Memory context `lib/ai/memory-builder.ts` üzerinden active `user_memories` kayıtlarından compact şekilde üretilir.
- Memory write/delete davranışı `lib/ai/memory-service.ts` içinde tutulur.
- `/api/ai/memories` authenticated kullanıcıya kendi memory kayıtlarını listeleme, manuel ekleme ve soft delete yönetimi sağlar.
- `/dashboard/settings?tab=ai-memory` AI kişiselleştirme notu ekleme ve aktif bellek kayıtlarını yönetme yüzeyidir.
- AI observability `lib/ai/ai-logger.ts` üzerinden `ai_logs` tablosuna yazılır.
- Prompt version `today-assistant-v3.6` olarak loglanır.
- Raw Gemini provider error'ları server-side loglanır, client'a generic mesaj döner.
- Prompt ve context helper'ları `lib/ai/today-assistant.ts` içindedir.

Mevcut davranış:

- Assistant öneri ve yönlendirme yapabilir.
- Task veya planları doğrudan mutate etmez.
- Kullanıcı açıkça "bunu hatırla" dediğinde güvenli memory kaydı oluşturabilir.
- Kullanıcı açıkça unutma komutu verdiğinde matching memory soft delete edilir.
- Belirsiz veya hassas memory komutlarında DB write yapılmaz.

## Monitoring / Observability

Doğrulananlar:

- `ai_logs`, ürün içi AI observability için kullanılır.
- `ai_logs` raw prompt, raw app context, raw memory content veya kullanıcı mesajı tutmaz.
- Sentry runtime/frontend/API exception monitoring için kullanılır.
- Sentry `ai_logs` yerine geçmez; iki sistem farklı amaçla paralel çalışır.
- Sentry config dosyaları:
  - `instrumentation-client.ts`
  - `instrumentation.ts`
  - `sentry.server.config.ts`
  - `sentry.edge.config.ts`
  - `app/global-error.tsx`
- `lib/monitoring/sentry-scrubber.ts`, Sentry event/breadcrumb içeriğinde hassas marker görürse drop/redact uygular.
- Source map upload `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` varsa aktiftir; env eksikse build patlamaz.

## Environment Variables

`.env.local.example` üzerinden doğrulananlar:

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

Bu checkout'ta `.env.local` içinde Supabase URL, publishable/anon key, `GEMINI_API_KEY`, `GEMINI_MODEL` ve Sentry env anahtarlarının varlığı doğrulandı. Secret değerleri dokümana yazılmamalıdır.

Bilinmiyor / mevcut repodan doğrulanmadı:

- Google OAuth client secret env değişkenleri.
- Supabase Auth dashboard içindeki Resend SMTP değerleri repo dosyalarından okunmaz; e-posta teslimi canlı akışla doğrulanmalıdır.

Public olmayan secret'ları browser'a expose etme.

## Deployment Notları

Doğrulananlar:

- Next.js app `npm.cmd run build` ile build edilebilir.
- Deployment'a özel `vercel.json` bulunmadı; mevcut yapı Vercel'in Next.js auto-detect davranışına uygundur.
- Lokal `.vercel/repo.json` checkout'ın Vercel project `ahmed-hafizoglu-s-projects/gorev-takip` ile linkli olduğunu gösterir.
- `https://lumimateai.com` ve `https://www.lumimateai.com` Vercel üzerinden cevap verir; `www` apex domaine yönlenir, apex kök route `/login` sayfasına gider.
- Production env tarafında Supabase, Gemini ve Sentry kayıtları Vercel CLI ile doğrulanmıştır.
- Preview env tarafında `feature/mobile-ready-refactor` branch'i için Supabase, Gemini ve Sentry kayıtları doğrulanmıştır.

Bilinmiyor / mevcut repodan doğrulanmadı:

- Production SMTP provider değerleri.
- Production Google OAuth provider konfigürasyonu.

## Riskler / Bilinmeyenler

- Mevcut dokümanlar ve kod MVP'nin aktif evrim halinde olduğunu gösteriyor; broad refactor'lardan kaçınılmalı.
- Bazı settings değerleri localStorage-backed, tamamen Supabase-backed değil.
- Habit/goal ürün yönü görünür UI implementation'ın önünde.
- Rank visual asset stratejisi eksik.
- AI cevap kalitesi sadece build check ile değil, gerçek senaryo testleriyle doğrulanmalı.
- Sentry client bundle boyutunu artırır; build çıktısında First Load JS artışı risk olarak takip edilmelidir.
- Preview env şu an branch scoped olduğu için yeni preview branch'lerde Vercel env kapsamı ayrıca ayarlanmalıdır.
- `npm audit` Playwright ve Next/PostCSS için uyarı verir; dependency upgrade ayrı task olarak ele alınmalıdır.
- Supabase security advisor leaked password protection'ın kapalı olduğunu bildiriyor.
- Supabase performance advisor çok sayıda unused index bilgisini `INFO` seviyesinde bildiriyor; düşük trafik nedeniyle erken optimize edilmemeli, gerçek kullanım arttığında tekrar kontrol edilmeli.
