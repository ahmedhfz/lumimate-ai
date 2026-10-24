# Onboarding Implementation Plan

Son güncelleme: 2026-10-22

Bu doküman LumiMate AI onboarding implementation için güvenli rollout planını ve güncel akışı tutar. İlk hedef küçük PR'larla production seviyesinde veri kontratı, güvenli handoff ve çalışabilir placeholder flow kurmaktı.

2026-10-22 liquid glass redesign'ında misafir onboarding'i kaldırıldı; onboarding artık kayıttan sonra dashboard'da çalışır. Güncel akış aşağıdaki "Güncel Akış" bölümündedir. Sonraki bölümler (PR planı, ilk implementation) tarihsel kayıttır. Veri kontratı (`user_preferences`, `onboarding_responses`, `product_events`, RPC'ler) değişmedi.

## Güncel Akış (2026-10-22)

- Route'lar:
  - `/` auth-first'tür: session yoksa `/login`, varsa `/dashboard/today`.
  - `/onboarding` yalnız yönlendirir: oturumlu → `/dashboard/today`, oturumsuz → `/signup`.
  - Kayıt `/signup` → `/verify-email` (6 haneli kod) → `/dashboard/today`; Google OAuth `/auth/callback?next=/dashboard/today`.
- Tanışma (`components/onboarding`, tam ekran katman):
  - Ne zaman açılır: yeni hesapta, yani meta veride `intro_state` yok ve `profiles.onboarding_completed` false iken. Mevcut hesaplar tanışmayı görmez.
  - Adımlar: karşılama → cinsiyet (avatarlar) → doğum günü (gün/ay/yıl çarkı, yaş) → "Tanıştığımıza memnun oldum" → Bugün tanıtımı aynı katmanda. Cinsiyet ve doğum günü atlanabilir; kutlamadan bahsedilmez.
  - Kayıt Supabase auth `user_metadata`'ya yapılır: `sex`, `birth_date`, `intro_state` (`welcome: true`, sayfalar `false`). Şema değişikliği yoktur.
  - `product_events`'e `onboarding_completed` yazılır (`flow: "welcome"` ve yalnız atlanan adım bayrakları).
- Sayfa tanıtımları her sayfaya ilk girişte, `intro_state[page] === false` iken aynı katmanda açılır:
  - Bugün: ana zorlanma, destek biçimi → özet ve ilk görev önerisi.
  - Plan: planlama biçimi.
  - Asistan: AI tonu (sabit örnek cevapla) ve proaktiflik. Bellek sorusu yoktur, backend'de bellek aç/kapa ayarı olmadığı için.
  - İlerleme: motivasyon.
  - Beslenme: hedef kurulumu (`NUTRITION_PLAN.md` > Arayüz).
  - Gün Akışı ve Ayarlar'ın tanıtımı yoktur.
- Kayıt ve kapanış:
  - AI tercih cevapları mevcut tercihlerle birleştirilip `PATCH /api/user-preferences` (`update_user_preferences`) ile yazılır.
  - Tanıtım kapanınca `intro_state[page]` true olur.
  - Meta veya tercih kaydı başarısızsa "Şimdilik geç" katmanı yalnız bu oturum için kapatır; sonraki girişte tekrar açılır.
- Ayarlar:
  - "Tanıtımları yeniden göster" sayfa tanıtımlarını yeniden bekler duruma getirir; tanışmayı açmaz.
  - Profil paneli Cinsiyet ve Doğum günü'nü tek adımlık tam ekran düzenleme ile değiştirir; meta veri ve varsa beslenme profili birlikte güncellenir.
- İlk görev otomatik oluşturulmaz. Bugün tanıtımında ana zorlanma cevaplanırsa öneri yerel olarak saklanır ve Bugün'de kullanıcı onaylı CTA ile `TaskFormModal` açılır (`first_task_cta_*` olayları).
- Eski taslak: `lumimate:onboarding-draft:v1` artık yazılmaz. Dashboard'da geçerli bir taslak bulunursa `OnboardingDraftSubmitter` onu geriye uyum için `POST /api/onboarding/complete` → `complete_onboarding` ile bir kez gönderir.
- Testler:
  - `tests/e2e/onboarding.spec.ts`: yönlendirmeler, tanışma + Bugün tanıtımı, kayıt hatasında "Şimdilik geç". DB/RPC smoke testleri değişmedi.
  - `apps/web/tests/unit/onboarding-intro.test.mjs`.

## Implementation Status (2026-06-16, tarihsel)

Aşağıdaki misafir landing ve 6 adımlı misafir wizard 2026-10-22'de kaldırıldı. DB/RPC, AI context, Settings preference ve product events maddeleri geçerlidir.

2026-06-16 itibarıyla `feature/onboarding-implementation-plan` branch'inde repo implementation genişletildi:

- Shared onboarding enum/type/validator/preview contract eklendi.
- Supabase migration dosyası `user_preferences`, `onboarding_responses`, minimal `product_events`, `complete_onboarding`, `update_user_preferences` ve `track_product_event` RPC yüzeylerini içeriyor.
- Root `/` guest için placeholder landing; session varsa `/dashboard/today` redirect davranışı eklendi.
- `/onboarding` 6 step placeholder wizard, deterministic preview ve localStorage TTL draft restore akışı eklendi.
- Auth sonrası dashboard içinde draft submitter RPC adapter'a bağlandı; başarılı handoff sonrası draft temizleniyor.
- Today ekranında ilk küçük adım otomatik oluşturulmuyor; kullanıcı onaylı CTA ile TaskFormModal prefill ediliyor.
- Settings AI preference paneli DB-backed API/RPC akışına bağlandı; explicit memory paneli ayrı kaldı.
- AI context builder yalnızca `user_preferences` compact label context okuyor; raw onboarding answers/preview/draft id okumuyor.
- Product events onboarding/first-task CTA sinyalleri için `ai_logs` dışında ayrı tutuluyor.
- Hosted Supabase'e `20260616120000_add_onboarding_preferences` migration'ı uygulandı ve MCP post-apply smoke geçti.

Kalan rollout notu:

- DB smoke testleri hosted migration uygulanmış ortamda çalışacak şekilde E2E içine eklendi; env/test-user eksikse bilinçli skip eder.
- Mobile onboarding ayrı fazdır.

## Go / No-Go

Sonuç: Go, ama ilk PR sadece DB/RPC + shared contract olmalı.

P0/P1 security blocker bu plan seviyesinde görünmüyor. Implementation'a başlamadan önce ilk PR'da RLS, grants, idempotency ve cross-user rejection smoke net doğrulanmalı. Bu doğrulama geçmezse UI PR'ına geçilmemeli.

## Kesin Kararlar

2026-10-22'de değişenler (güncel hali "Güncel Akış" ve `DECISIONS.md`):

- Root `/` guest için placeholder landing olacaktı; artık `/login`'e yönlendirir.
- Landing ve onboarding UI placeholder olacaktı; redesign'da tam ekran tanışma ve sayfa tanıtımları olarak tasarlandı.
- Onboarding signup'tan önce çalışacaktı (guest landing → draft → preview → signup/login → handoff); artık kayıttan sonra dashboard'da çalışır.
- 6 step wizard ve deterministic preview kaldırıldı. Sorular sayfa tanıtımlarına dağıtıldı; onboarding'de LLM çağrısı yine yoktur.
- Guest draft (`localStorage` + TTL) artık yazılmaz; verify farklı cihazda tamamlanınca draft kaybı limitation'ı da kalktı.

Geçerli kalanlar:

- İlk görev otomatik oluşturulmayacak; Today içinde kullanıcı onaylı CTA ile mevcut task RPC akışı kullanılacak.
- Canonical write path RPC olacak; web API route sadece adapter olacak.
- Onboarding cevapları memory değil preference olacak; `user_memories` onboarding için kullanılmayacak.
- Raw onboarding answers AI prompt'una gitmeyecek.

## PR Planı

### PR 1: DB/RPC + Shared Contract

Amaç:

- Onboarding preference contract'ını web ve ileride mobile tarafından ortak kullanılabilir hale getirmek.
- Multi-table write'ı güvenli, transaction-safe ve idempotent RPC arkasına almak.

Muhtemel dosyalar:

- `packages/shared/src/onboarding.ts`
- `packages/shared/src/index.ts`
- `packages/api-client/src/endpoints.ts`
- `supabase/migrations/YYYYMMDDHHMMSS_add_onboarding_preferences.sql`
- Gerekirse `docs/DOCS_INDEX.md`, `docs/DECISIONS.md`

Yapılacaklar:

- Shared enum/type/validator ekle.
- `user_preferences`, `onboarding_responses`, ileride kullanılacaksa `product_events` tablolarını migration ile ekle.
- `public.complete_onboarding(...)` wrapper + `app_private.complete_onboarding(...)` private body ekle.
- `profiles.onboarding_completed` flag'i RPC içinde set edilsin.
- `user_id + draft_id` unique constraint ile duplicate submit idempotent olsun.
- `anon` erişimi kapalı, authenticated ownership RLS açık olsun.

Acceptance criteria:

- Invalid enum reject.
- Duplicate `draft_id` ikinci çağrıda yeni snapshot üretmeden success döner.
- User A, User B preference/response/event row'larını okuyamaz/yazamaz.
- RPC `auth.uid()` dışında user id kabul etmez.
- `git diff --check`, `npm.cmd run lint`, `npm.cmd run build` geçer.

Risk:

- Hosted/local migration baseline drift bu rollout öncesi repair edildi; yeni Supabase ortamı bootstrap edilmeden önce migration history yine ayrıca kontrol edilmeli.

### PR 2: Placeholder Landing / Onboarding / Handoff

Not: Bu PR'ın landing, misafir wizard ve handoff kısmı 2026-10-22'de kaldırıldı ("Güncel Akış").

Amaç:

- Product flow'u çalışır hale getirmek, ama tasarım polish'e girmemek.

Muhtemel dosyalar:

- `apps/web/app/page.tsx`
- `apps/web/app/onboarding/page.tsx`
- `apps/web/app/onboarding/handoff/page.tsx`
- `apps/web/app/signup/page.tsx`
- `apps/web/app/login/LoginClient.tsx`
- `apps/web/app/auth/callback/route.ts`
- `apps/web/app/api/onboarding/complete/route.ts`
- `apps/web/components/onboarding/*`
- `apps/web/lib/onboarding/*`

Yapılacaklar:

- Root guest için minimal landing göster; session varsa mevcut `/dashboard/today` redirect korunsun.
- 6 step onboarding wizard placeholder UI ile çalışsın.
- Draft `localStorage` içinde `draftId`, `schemaVersion`, `answers`, `preview`, `createdAt`, `expiresAt` olarak tutulsun.
- TTL dolduysa draft invalid sayılıp onboarding baştan başlasın.
- Signup/login sonrası `next=/onboarding/handoff` ile handoff'a gidilsin.
- Handoff API adapter, shared validator ile payload'u doğrulayıp RPC çağırarak draft'ı persist etsin.
- Başarılı handoff sonrası local draft silinsin ve `/dashboard/today?onboarding=completed` açsın.
- Verify-email farklı cihaz/browser draft kaybı accepted limitation olarak UI copy ve docs içinde kısa belirtilecek.

Acceptance criteria:

- Guest `/` -> landing.
- Authenticated `/` -> `/dashboard/today`.
- Guest onboarding refresh sonrası draft restore olur.
- Valid draft login/signup sonrası persist edilir ve temizlenir.
- Expired draft `410`/reset davranışı verir.

Risk:

- Signup/email verification akışında aynı browser session korunmazsa draft taşınmaz. Bu PR'da server-side anon draft storage eklenmeyecek; complexity ve abuse yüzeyi gereksiz.

### PR 3: AI Context + Settings Persistence

Amaç:

- Preference verisini AI context'e güvenli ve compact eklemek.
- Settings içindeki local-only AI/experience preference borcunu DB-backed hale getirmek.

Muhtemel dosyalar:

- `apps/web/lib/ai/context-builder.ts`
- `apps/web/lib/ai/today-assistant.ts`
- `apps/web/app/api/ai/chat/route.ts`
- `apps/web/app/dashboard/settings/page.tsx`
- `apps/web/lib/features/preferences/*`
- `docs/PHASE_3_AGENTIC_AI.md`
- `docs/AI_QA_PLAYWRIGHT.md`

Yapılacaklar:

- Context builder `user_preferences` okusun; hata olursa `preferences_context_unavailable` sinyali versin.
- Prompt'a sadece compact enum/label context gitsin; raw `answers`, `draft_id`, response id gitmesin.
- Prompt version bump yapılsın.
- Settings'te AI tone/planning/proactivity preference DB'den okunsun ve DB'ye yazılsın.
- Mevcut `lumimate:settings` localStorage sadece UI görünüm/density gibi local experience alanları için kalsın ya da migration-safe şekilde ayrıştırılsın.

Acceptance criteria:

- AI response raw onboarding payload sızdırmaz.
- Preference, safety/read-only/system kurallarını override edemez.
- Settings edit persistence browser refresh sonrası kalır.
- Memory kayıtları preference edit ile değişmez.

Risk:

- Settings localStorage -> DB geçişi mevcut kullanıcı deneyimini kırabilir. Bu yüzden PR 3 içinde ayrı alt faz olmalı: önce read + fallback, sonra write migration, en son local key cleanup.

### PR 4: Product Events + E2E

Amaç:

- Onboarding funnel sinyallerini `ai_logs` ile karıştırmadan izlemek.
- Flow ve güvenlik regression testlerini eklemek.

Muhtemel dosyalar:

- `apps/web/app/api/product-events/route.ts` veya RPC adapter
- `apps/web/lib/product-events.ts`
- `tests/e2e/onboarding.spec.ts`
- `tests/e2e/helpers/onboarding.ts`
- `docs/AI_OBSERVABILITY.md`

Karar:

- Product events PR 2'ye alınmamalı. Core flow ve data contract stabil olduktan sonra PR 4'te eklenmeli.
- AI context PR 3'e alınmalı; çünkü preference kaydı tamamlanınca AI davranışının bunu güvenli okuması product value için gerekli.

Event scope:

- `onboarding_started`
- `onboarding_step_completed`
- `onboarding_preview_shown`
- `signup_after_preview`
- `draft_restored`
- `onboarding_completed`
- `first_task_confirmed`

Acceptance criteria:

- Events raw answers, raw prompt, token, email veya secret içermez.
- E2E: auth redirect, draft restore, duplicate idempotency, onboarding completed flag, AI raw leak yok, Settings persistence.

Risk:

- Event sistemi büyüyüp analytics platformuna dönüşebilir. Bu PR sadece minimal product events storage/flush olmalı.

### PR 5: Mobile Onboarding Later

Amaç:

- Native UI implementation'ı bugünkü web PR'larından ayırmak.

Muhtemel dosyalar:

- `apps/mobile/src/onboarding/*`
- `apps/mobile/src/auth/AuthProvider.tsx`
- `apps/mobile/src/lib/supabase.ts`
- `packages/shared/src/onboarding.ts`

Yapılacaklar:

- React Navigation onboarding stack.
- AsyncStorage guest draft.
- Native auth handoff.
- Aynı RPC/shared validator contract kullanımı.

Acceptance criteria:

- Mobile, web contract'ını yeniden yazmadan kullanır.
- Service role, AI provider key veya private secret mobile bundle'a girmez.

Risk:

- AsyncStorage public beta için kabul edilmiş olsa da production öncesi SecureStore/Keychain/Keystore audit tekrar gerekir.

## DB / RLS Notları

Önerilen enumlar:

```txt
ai_tone: friend | life_coach | calm_supporter | direct_assistant
support_style: shrink_scope | pick_priority | starter_step | simplify_plan
planning_style: next_step | top_three | time_blocks | flexible_list
motivation_driver: clarity | small_progress | gentle_reminder | accountability
proactivity_level: on_demand | balanced | active
main_struggle: unclear_priority | starting | too_many_tasks | low_energy
source_platform: web | mobile
```

Önerilen tablo sınırları:

- `profiles`: sadece `onboarding_completed` flag'i.
- `user_preferences`: aktif AI/personality/planning source-of-truth.
- `onboarding_responses`: versioned snapshot ve idempotency kaydı.
- `product_events`: product analytics; `ai_logs` ile karışmaz.
- `user_memories`: onboarding dışı kalır.

Account deletion/export:

- Yeni user-owned tablolar `profiles(id) on delete cascade` ile silinmeli.
- `user_preferences`, `onboarding_responses`, `product_events` export kapsamına personal data olarak dahil edilmeli.

## İlk Implementation PR Önerisi

İlk PR: `DB/RPC + shared contract`.

Neden:

- Güvenlik ve data contract netleşmeden UI flow yapmak kırılgan olur.
- RPC idempotency ve RLS doğrulanmadan signup/login handoff'a geçmek doğru değil.
- Shared contract ilk PR'da oturursa web ve ileride mobile aynı enum/validation yüzeyini kullanır.
