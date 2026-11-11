# Current Status

Son güncelleme: 2026-11-11

Bu dosya güncel repo ve release durumunu tutar. Kalıcı mimari `ARCHITECTURE.md`, kararlar `DECISIONS.md`, env/deployment doğrulamaları `ENVIRONMENT_STATUS.md`, phase yönü `ROADMAP.md` içindedir.

## Aktif Odak

- Production hardening üç sıralı PR olarak yürütülüyor; guardrail/security/CI fazı PR #32 ile tamamlandı.
- Data integrity ile web/mobile correctness fazı aktif; forward migration 2026-10-19'da hosted ortama uygulandı, PR #33 merge ve production smoke bekliyor.
- Business logic, auth, AI cost guard, observability ve mevcut MVP flow'larını sağlam tutma.
- Onboarding implementation repo tarafında tamamlandı; hosted Supabase onboarding migration apply ve MCP smoke bu branch'te geçti.
- Kullanıcı isteğiyle yapılan liquid glass web redesign'ı `redesign/liquid-glass` dalında uygulandı; commit/PR yok. Durum aşağıdaki "Liquid Glass Redesign (2026-10-22)" bölümündedir.
- Payment, Clerk migration veya eski migration rewrite yok. Asistanın araç çağırması (AI'ın veri yazması dahil) `feat/agentik-asistan` dalında hazır, yayında değil (aşağıda).

## Asistan Eylemleri ve Google Takvim (2026-11-11)

- Kapsam: asistan araçlarla görev, beslenme ve Google Takvim verisini okur ve değiştirir; işler cevabın altında "Geri al" / "Onayla" kartlarıyla görünür. Google Takvim Ayarlar > AI > Bağlantılar'dan ayrı bir OAuth akışıyla bağlanır. İşleyiş `AI_TOOL_CALLING_PLAN.md`, takvim `GOOGLE_CALENDAR_INTEGRATION.md`, kararlar `DECISIONS.md` > AI.
- Durum: kod `feat/agentik-asistan` dalında hazır ve `main` ile birleştirildi; PR açılmadı.
- Hosted'a uygulanmadı: `20261111160000_create_ai_tool_calls` ve `20261111160100_add_google_calendar_connections` hosted'da yok; web deploy'undan önce uygulanmalı (`ENVIRONMENT_STATUS.md`).
- Google tarafı kurulmadı: ayrı GCP projesi ve OAuth client'ı yok, Vercel'de takvim env'leri tanımlı değil; production'da özellik kapalı olacak.
- Denenmedi: gerçek modelle (varsayılan `claude-haiku-5-5`) ve gerçek Google hesabıyla hiç çalıştırılmadı. Araçlı Playwright senaryosu yazıldı ama koşulmadı; elle doğrulama listesi `AI_QA_PLAYWRIGHT.md`.
- Kapanan açıklar: takvim okunduktan sonraki onay kuralı artık sohbet boyunca zincirlenmiyor (son 10 mesajlık pencere), E2E senaryosunun temizliği uygulamanın silme RPC'sine geçti, `POST /api/ai/chat` aynı köken istiyor (ayrıntı `AI_TOOL_CALLING_PLAN.md`, `ARCHITECTURE.md` > Auth). Çerezli oturumla durum değiştiren diğer bazı route'larda köken denetimi henüz yok (liste `ARCHITECTURE.md` > Auth).

## Liquid Glass Redesign (2026-10-22)

- Kapsam: web'in bütün ekranları. Auth, kabuk (gooey nav, kenar çubuğu, Lumi adası, komut paleti), Bugün, Gün Akışı, Plan, Asistan, Beslenme, İlerleme, Ayarlar ve tam ekran tanışma/sayfa tanıtımları.
  - Tasarım sistemi `DESIGN_SYSTEM.md`, kararlar `DECISIONS.md` > UX/UI, route haritası `ARCHITECTURE.md`.
  - Supabase şeması, RPC'ler ve API route'ları değişmedi. `apps/mobile` değişmedi.
- Kaldırılanlar:
  - Eski UI primitive'leri ve ekran bileşenleri, misafir landing ve 6 adımlı misafir onboarding.
  - Geçici `/dashboard/ui-preview` route'u.
  - `lucide-react`, `recharts`, `motion` bağımlılıkları.
- Doğrulama (aşama raporları):
  - Her ekran fixture verisiyle görsel olarak prototiple karşılaştırıldı. Production'a yazma ve ücretli AI çağrısı yapılmadı; denetim Chromium'da yapıldı.
  - Web `typecheck` ve `lint` temiz, unit testler 104/104 geçti (2026-10-23'te yeniden koşuldu).
  - PWA güvenli alan payları dikey ekranda Chromium taklidiyle doğrulandı.
- Açık riskler ve eksikler:
  - Gerçek iPhone/Android cihazda, Safari'de ve Firefox'ta doğrulama yok. Safari cam kuralı, goo filtresi ve PWA standalone yalnız Chromium'da görüldü.
  - Yatay ekranda sol/sağ güvenli alan payı alınmıyor; çentikli iPhone'da kenar içerik çentiğin altına girebilir. Komut paleti 640 px altında üst güvenli alan payı almıyor.
  - Mevcut iOS ana ekran kurulumları yeni `theme-color` için yeniden eklenmeli.
  - Commit öncesi Codex review, tam `next build` ve E2E (responsive matris dahil) bu not kapsamında doğrulanmadı.
  - `lib/features` içinde kullanılmayan yardımcılar kaldı: `calculateTaskCompletionSummary`, `selectTasksForDateKeys`, `scopeLabel`.

## Mevcut MVP

- Canonical ürün adı `LumiMate AI`; repository ve hosted project slug'ı `lumimate-ai` olarak standardize edildi.
- Monorepo root: npm workspaces + Turborepo.
- Web app: `apps/web` altında Next.js 16 App Router + React 19.
- Mobile app: `apps/mobile` altında Expo SDK 57 + React Native 0.86 TypeScript uygulaması.
- Shared package iskeletleri: `packages/shared`, `packages/design`, `packages/config`, `packages/api-client`.
- Supabase Auth ve Supabase Postgres.
- Auth flow'ları: login, signup, verify email, forgot/reset password, OAuth callback.
- Protected dashboard: Bugün, Gün Akışı (Bugün'ün alt görünümü), Plan, Asistan, Beslenme, İlerleme, Ayarlar. Eski Streak, Reports ve Suggestions route'ları İlerleme'ye yönlenir.
- Task CRUD, completion, undo ve progress etkileri RPC/data layer ile yönetiliyor.
- XP/rank/streak source-of-truth DB progress mutation katmanıdır; Reports/Streak bounded aggregate RPC sonucunu kullanır.
- Server-side Anthropic Claude AI chat (Gemini'den taşındı; main'de varsayılan model `claude-sonnet-5-5`, `feat/agentik-asistan` ile `claude-haiku-5-5`).
- AI thread/message persistence.
- Explicit Memory v1 ve Settings içinden memory yönetimi.
- Onboarding kayıttan sonra dashboard'da tam ekran tanışma (cinsiyet, doğum günü) ve sayfa tanıtımlarıyla çalışır (2026-10-22). Kişisel bilgiler ve tanıtım durumu auth `user_metadata`'dadır. Eski placeholder landing + 6 step draft akışı kaldırıldı; cihazda kalmış eski taslaklar geriye uyum için gönderilir.
- AI preference source-of-truth için `user_preferences` contract/RPC/API/web settings akışı eklendi.
- `product_events` onboarding/first-task CTA sinyalleri için `ai_logs` dışı minimal event yüzeyi olarak eklendi.
- `ai_logs` observability MVP.
- Sentry runtime exception monitoring.
- Web PWA manifest'i ve ikonları: Android Chrome ve iOS Safari'den ana ekrana kurulabilir; telefonda kurulum henüz doğrulanmadı. Service worker hatırlatma bildirimlerini, çevrimdışı açılış için dashboard kabuğu ve statik dosya önbelleğini ve paylaş menüsünü taşır (#70; `/api/**`, RSC ve Supabase istekleri önbelleğe girmez; ayrıntı `ARCHITECTURE.md` > Service Worker).
- Playwright E2E smoke altyapısı.
- Responsive sözleşmesi (320–1920px; web dashboard, auth ve onboarding katmanı; mobile Auth/Today ekranları) ve opt-in Playwright responsive matrisi (`RESPONSIVE_E2E=1`, 12 route × 11 viewport). Gerçek iOS/Android cihazda (PWA standalone dahil) doğrulama henüz yapılmadı.
- Public beta AI günlük kullanım limiti:
  - `user`: 5/gün
  - `tester`: 20/gün
  - `admin`: 100/gün
- Kullanıcı bazlı AI limit override'ı (en fazla 1000/gün) eklendi; `20261019120000_add_ai_usage_overrides` 2026-10-19'da hosted ortama uygulandı ve iki sahip hesabı 1000/gün ile eklendi.

## Public Beta Gate'leri

Critical:

- Critical blocker yok.

Important:

- `npm run audit:ci` 2026-10-30 itibarıyla yeşil. Geçici allowlist'te yalnız upstream patch'i olmayan build/CLI-only `image-size` (x2) ve `zod@3` advisory'leri kaldı; `braces` ve `node-forge` istisnaları 2026-10-30'da kapandı. Ayrıntı ve yeniden kontrol tarihleri `DEPENDENCY_AUDIT_PLAN.md`.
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
- Hosted Supabase migration uygulandı: `20260714173000_harden_task_integrity_and_queries` (2026-10-19, PR #33 merge'ünden önce).
- Hosted/local legacy migration baseline drift repair edildi: `001 002 003 004 005 006 008` remote history'de applied olarak işaretlendi; `007_task_atomic_rpc_and_progress.sql` hosted history ile eşleşmek için `20260522161655_task_atomic_rpc_and_progress.sql` adına taşındı.
- Hosted onboarding MCP smoke geçti: `user_preferences`, `onboarding_responses`, `product_events`, RPC wrappers, RLS, idempotency, invalid payload rejection, PII guard ve rollback temizliği doğrulandı.
- Explicit memory komutlarının AI sağlayıcısına gitmeden ve AI günlük kotası tüketmeden işlenmesi tamamlandı.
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
- Dependency audit high `undici` ve OpenTelemetry transitive patch cleanup tamamlandı.
- 2026-10-19 dependency patch turu: `next` 16.3.8 ve semver aralığı içinde `shell-quote`, `sharp`, `source-map-js`, `compression`, `fast-uri`, `js-yaml`, `@xmldom/xmldom`, `brace-expansion` yamaları uygulandı; critical bulgu kalmadı, override eklenmedi.
- Node.js 24 LTS repo seviyesinde pinlendi; npm `11.12.1` pini korundu.
- Web strict TypeScript, workspace typecheck, ESLint CLI ve deterministic Node unit test kapıları eklendi.
- Credential gerektirmeyen PR CI ile credential zorunlu hosted auth/AI release smoke birbirinden ayrıldı.
- Sentry scrubber request/error/breadcrumb/span/trace fixture'larıyla doğrulandı; URL query/hash, auth/cookie header'ları, prompt/user message, recovery code ve email redaction kapsamına alındı.
- Security header'ları login/dashboard/AI route local smoke'unda geçti; CSP preview/development için report-only, yalnız production build için enforce edilir.
- Hosted/local Supabase migration listesi 2026-07-14 tarihinde birebir uyumlu ve linked schema lint hatasız doğrulandı.
- Data integrity migration'ı aynı kullanıcı progress mutation'larını tek advisory lock altında serialize eder; archive/restore aynı task ID, status, completion, link ve XP etkisini korur.
- Task read yüzeyi 63 günlük bounded range, 500 kayıtlık cursor sayfalama ve Reports/Streak aggregate RPC'lerine ayrıldı; veri sonucu `ready|incomplete|error` olarak taşınır.
- Web/mobile task kategori, priority, status, renk ve İstanbul tarih sözleşmeleri `@lumimate/shared` altında birleştirildi; yalnız exact legacy `Is` değeri `İş` olarak normalize edilir.
- Mobile auth restore/sign-in/sign-out akışı event-driven state machine, tek kullanıcı bootstrap promise'i ve stale async sonuçları engelleyen session epoch guard kullanır.

## Aktif Smoke Route Scope

- `/` (yönlendirme: `/login` veya `/dashboard/today`)
- `/onboarding` (yönlendirme: `/signup` veya `/dashboard/today`)
- `/login`
- `/signup`
- `/verify-email`
- `/forgot-password`
- `/reset-password`
- `/dashboard/today`
- `/dashboard/day-flow`
- `/dashboard/plan`
- `/dashboard/companion`
- `/dashboard/nutrition`
- `/dashboard/progress`
- `/dashboard/settings`
- `/dashboard/streak`, `/dashboard/reports`, `/dashboard/suggestions` (yönlendirme: `/dashboard/progress`)

## Teknik Borç

- Settings persistence ayrımı: AI preference DB-backed. Görünüm, yoğunluk, şeffaflığı azalt ve hareketi azalt localStorage'da; cinsiyet, doğum günü ve tanıtım durumu auth `user_metadata`'da. Geniş settings migration ayrı fazda değerlendirilmeli.
- AI cevap kalitesi senaryo bazlı QA ile izlenmeli.
- Sentry client bundle etkisi takip edilmeli.
- Vercel root directory `apps/web` olarak doğrulandı (2026-10-30, `ENVIRONMENT_STATUS.md`).
- Mobile bootstrap hattı M0-M7 tamamlandı. Web app `apps/web`, mobile app `apps/mobile`, shared/design/config/api-client paket iskeletleri ve Expo SDK 54 cihaz smoke'u hazır.
- M8 mobile auth + data foundation kodu eklendi: Supabase RN client, AsyncStorage session persistence, email/password login/signup, session restore, logout, Today read ve task create/update/delete/complete RPC akışları.
- M8 mobile static/config validation ve hosted auth/task lifecycle smoke 2026-06-26 geçti: Expo Doctor, Expo Android export temp env map ile, mobile lint/build, root lint/build, E2E ve `npm.cmd run smoke:m8-mobile-hosted` doğrulandı.
- M8 mobile manual device smoke ve ikinci kullanıcı cross-user negative smoke Codex Remote ortamında external/manual checklist olarak kalır; yeni feature phase'ini bloke eden aktif repo işi değildir. `apps/mobile/.env.local` key adları bu çalışma alanında doğrulandı; secret değerler yazdırılmadı.
- Dependency audit güncel snapshot'ı ve kalan moderate/patch'siz high bulgular `DEPENDENCY_AUDIT_PLAN.md` içinde tutulur. `npm audit fix --force` veya Expo SDK major upgrade bu phase kapsamında yapılmadı.
- Mobile AsyncStorage token persistence public beta / M8 için kabul edildi; production öncesi SecureStore / Keychain / Keystore audit'i future security hardening item olarak takip edilmeli.

## Sıradaki En Doğru İşler

1. Data integrity ve web/mobile correctness PR'ını CI/preview smoke ile kapat ve production deploy sonrası hosted smoke'u çalıştır; forward migration hosted ortama merge öncesinde uygulandı.
2. Son olarak AI write boundary ve retry-safe lifecycle PR'ını güncel `main` üzerinden yürüt.

## External / Manual Checklist

- Android cihaz/emulator hazırlanarak M8 manual device smoke'u çalıştır.
- İkinci test kullanıcısıyla mobile task cross-user ownership negatif testini tamamla.
- Vercel production auto-deploy sonrası route smoke'u tekrar doğrula.
