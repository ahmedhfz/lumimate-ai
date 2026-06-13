# Mobile / Expo Readiness Plan

Bu doküman M3 docs-only fazı için mobile / Expo geçiş hazırlığını özetler. Bu fazda Expo app oluşturulmaz, UI/mobile redesign yapılmaz, runtime davranışı değiştirilmez.

## Özet

- Mobile app hedefi Expo React Native'dir.
- Expo app M3'te oluşturulmayacak; M4 konusu olarak ele alınacaktır.
- Supabase Auth devam eder; Clerk migration yoktur.
- Mobile veri erişimi doğrudan Supabase client/RPC yüzeyine yayılmak yerine backend API contract üzerinden planlanır.
- Web ve mobile UI componentleri ayrı kalır.
- Ortak tipler, sabitler, token isimleri ve API contract adayları `packages/shared`, `packages/design` ve `packages/api-client` üzerinden yönetilir.
- Yeni design integration M3/M4 kapsamı değildir; design geldiğinde ayrı phase olarak ele alınmalıdır.

## Kararlar

- Mobile app Expo React Native olacak.
- Supabase Auth devam edecek.
- Clerk migration yapılmayacak.
- Mobile veri erişimi doğrudan Supabase yerine backend API üzerinden planlanacak.
- Web ve mobile UI componentleri ayrı olacak.
- Ortak framework bağımsız alanlar `packages/shared`, `packages/design` ve `packages/api-client` üzerinden yönetilecek.
- Expo app M3'te oluşturulmayacak; M4 konusu olacak.
- Yeni design integration M3/M4 kapsamı değildir; design geldiğinde ayrı phase açılacak.
- Supabase migration, schema, RLS veya RPC değişikliği bu planın kapsamı dışındadır.

## Hedef Mobil Mimari

```txt
apps/
  web/       -> mevcut Next.js web app
  mobile/    -> M4 veya sonrası Expo React Native app

packages/
  shared/    -> framework bağımsız type, constant, validation ve business rule adayları
  design/    -> web/mobile ortak design token isimleri
  api-client/-> backend API endpoint contract ve ileride typed client
  config/    -> ileride ortak tsconfig/eslint/tailwind/prettier config
```

Mobil mimaride business logic UI componentlerine gömülmemeli. XP, streak, rank, AI limit ve auth-sensitive mutation gibi kurallar server/API sınırında korunmalı. Mobile uygulama bu kuralları doğrudan Supabase RPC çağrılarını farklı ekranlara yayarak yürütmemeli.

## Web / Mobile Screen Map

```txt
/login                         -> LoginScreen
/signup                        -> SignupScreen
/forgot-password               -> ForgotPasswordScreen
/reset-password                -> ResetPasswordScreen

/dashboard/today               -> TodayScreen
/dashboard/plan                -> PlanScreen
/dashboard/streak              -> StreakScreen
/dashboard/reports             -> ReportsScreen
/dashboard/suggestions         -> SuggestionsScreen
/dashboard/settings            -> SettingsScreen
/dashboard/companion           -> CompanionScreen
```

Scope dışı eski route'lar:

```txt
/dashboard/habits
/dashboard/goals
/dashboard/weekly
/dashboard/profile
```

Bu eski route'lar mobile parity hedefi olarak alınmamalı. Önce aktif public beta route scope'u mobil ekran iskeletine yansıtılmalıdır.

## Auth ve Session Planı

- Email/password mobile'da desteklenecek.
- Google login mobile için deep link / redirect planı gerekir.
- Expo tarafında session SecureStore benzeri güvenli storage ile saklanmalı.
- Logout web/mobile'da tutarlı session temizliği yapmalı.
- Password reset flow mobile deep link açısından ayrıca test edilmeli.
- Supabase Auth devam eder; Clerk migration yapılmaz.
- Auth provider teknik hataları mobile UI'a raw şekilde taşınmamalı; web'deki güvenli mesaj yaklaşımı korunmalıdır.

## Deep Link Planı

- Google OAuth redirect URI'leri Expo scheme ve production URL stratejisiyle netleştirilmeli.
- Password reset linkleri mobile app açıkken ilgili reset ekranına, app yokken güvenli web fallback'e yönlenebilmelidir.
- Verify email ve auth callback akışları web/mobile ayrımında test edilmeden gerçek auth entegrasyonuna başlanmamalıdır.
- Deep link testleri development, preview ve production environment için ayrı doğrulanmalıdır.
- Secret/env değerleri dokümanlara yazılmamalı; sadece env key isimleri ve dashboard ayarları takip edilmelidir.

## Backend API Contract Planı

Mobile için başlangıç endpoint contract adayları:

```txt
GET /api/dashboard/today
POST /api/tasks
PATCH /api/tasks/:id/complete
PATCH /api/tasks/:id/uncomplete
DELETE /api/tasks/:id
POST /api/ai/chat
GET /api/ai/usage
```

AI limit, XP, streak, rank, logging ve auth-sensitive mutation server tarafında korunmalı. Mobile bu işleri doğrudan Supabase RPC üzerinden dağınık şekilde yürütmemeli.

Contract planı:

- Request/response tipleri önce `packages/api-client` ve `packages/shared` içinde framework bağımsız olarak tanımlanmalı.
- Web runtime davranışı değiştirilmeden API yüzeyi küçük adımlarla netleştirilmeli.
- Task mutation endpointleri ownership, auth ve server-side validation sınırını korumalı.
- AI chat ve usage endpointleri frontend role bilgisine güvenmemeli.
- API contract değişiklikleri E2E ve targeted smoke testlerle doğrulanmadan mobile entegrasyonuna bağlanmamalı.

## Shared Package Kullanım Planı

`packages/shared`:

- role types/constants
- AI daily limit constants
- task/profile/AI message types
- rank thresholds/helpers
- validation schemas

Kurallar:

- React component, hook, Next route handler, Supabase client veya Tailwind `className` bu pakete taşınmamalı.
- `window`, `document`, `localStorage`, Next router veya cookie bağımlı kod shared içine girmemeli.
- İlk gerçek taşıma küçük, test edilebilir ve geriye uyumlu yapılmalı.

## Design Token Kullanım Planı

`packages/design`:

- color token names
- spacing scale
- typography scale
- radius/shadow/motion token names

Kurallar:

- M3/M4'te yeni design integration yapılmaz.
- Web ve mobile UI componentleri ortak component seti paylaşmaz; yalnızca token isimleri ve tasarım kararları ortaklaştırılabilir.
- Mevcut web UI görünümü bu fazda değiştirilmemelidir.
- Design geldiğinde ayrı phase açılıp token değerleri, Figma/design source ve platform mapping birlikte ele alınmalıdır.

## Feature Parity Checklist

Web ve mobile'da aynı davranması gereken ana akışlar:

- signup/login/logout
- password reset
- today dashboard
- task create/complete/uncomplete/delete
- XP/progress/streak consistency
- AI chat
- AI usage limit
- settings
- companion route behavior

Parity kontrolü mobile UI polish anlamına gelmez. Önce auth, data contract ve business rule tutarlılığı doğrulanmalıdır.

## Expo Bootstrap Öncesi Gerekenler

- PR #M3 merge edildikten sonra `main` güncellenmeli.
- `apps/mobile` oluşturulmadan önce workspace ve package import stratejisi net kalmalı.
- Expo app için TypeScript, npm workspace ve Metro package import davranışı küçük bir bootstrap PR'ında doğrulanmalı.
- Auth/deep link env key isimleri listelenmeli, secret değerleri dokümanlara yazılmamalı.
- Mobile gerçek API entegrasyonuna geçmeden önce placeholder navigation/screen iskeleti ile build doğrulanmalı.
- Supabase migration/schema/RLS/RPC değişikliği mobile bootstrap PR'ına karıştırılmamalı.

## M4 Uygulama Planı

1. PR #M3 merge sonrası main güncelle.
2. `apps/mobile` Expo TypeScript app oluştur.
3. npm workspace içine dahil et.
4. Expo app içinde `packages/shared` import testi yap.
5. `packages/design` import testi yap.
6. Basit placeholder navigation/screen iskeleti oluştur.
7. Auth veya gerçek API entegrasyonuna başlamadan validation al.
8. Yeni design uygulanmayacaksa sadece Expo bootstrap yap.

## M4 Tamamlanma Notu

- `apps/mobile` altında Expo TypeScript bootstrap oluşturuldu.
- Mobile app npm workspace içine dahil edildi.
- `@lumimate/shared`, `@lumimate/design` ve `@lumimate/api-client` importları placeholder ekran üzerinden doğrulandı.
- Auth, gerçek API entegrasyonu, Supabase değişikliği ve yeni design uygulanmadı.

## Expo Go / Device Smoke

M6.2 ile mobile app Expo SDK 54 hattına indirildi. Telefonda Expo Go açılışında görülen `Project is incompatible with this version of Expo Go` hatası, cihazdaki Expo Go sürümünün SDK 54 desteklemesi nedeniyle ele alındı. SDK 54 hattı `expo@~54.0.0`, `react-native@0.81.5` ve `react@19.1.0` ile hizalandı.

Bu fazda Expo Go fiziksel cihaz uyumluluğu audit temizliğinden öncelikli tutuldu. `npm audit` SDK 54 transitive dependency zinciri nedeniyle 4 moderate vulnerability veriyor. NPM fix SDK 56'ya yükselttiği ve mevcut cihaz Expo Go uyumluluğunu bozacağı için `npm audit fix` uygulanmadı. Bu risk geçici olarak kabul edildi; Expo Go/device uyumluluğu güncellendiğinde SDK upgrade + audit cleanup ayrı PR olarak ele alınacak.

Telefonda smoke test için önce Metro cache temizlenmelidir:

```powershell
npm --workspace apps/mobile run start -- --clear
```

Aynı ağda cihaz bağlantısı sorunluysa tunnel ile denenmelidir:

```powershell
npm --workspace apps/mobile run start -- --tunnel
```

Bu smoke yalnızca Expo Go açılışını doğrular. Auth, gerçek API entegrasyonu, deep link, Supabase veya yeni design entegrasyonu bu fazın kapsamına alınmadı.

## M7 Final Smoke Sonucu

- Expo SDK 54 ile fiziksel telefonda Expo Go açıldı.
- Web build, mobile TypeScript build, Playwright E2E ve Expo Android export doğrulandı.
- `npm audit` 4 moderate vulnerability vermeye devam ediyor ve bu M6.2 kararındaki temporary accepted risk olarak korunuyor.
- Auth, gerçek API entegrasyonu, deep link, Supabase değişikliği ve design entegrasyonu sonraki fazlara bırakıldı.
- Mobile bootstrap fazı, mevcut scope için kapanmış kabul edilir.

## Riskler

### Critical

- Mobile'ın doğrudan Supabase RPC/client yüzeyine dağılması XP, streak, AI limit ve auth-sensitive mutation kurallarını kırabilir.
- Deep link / OAuth redirect planı netleşmeden mobile auth entegrasyonu başlarsa login ve password reset production'da kırılabilir.
- Expo bootstrap ile Supabase schema/RLS/API davranış değişikliklerinin aynı PR'a karışması rollback ve debug maliyetini yükseltir.

### Important

- Web ve mobile UI componentlerini ortaklaştırmaya çalışmak React Native / DOM farkları nedeniyle gereksiz karmaşıklık üretir.
- `packages/shared` içine platform bağımlı kod girerse mobile build erken aşamada kırılır.
- API contract tipleri netleşmeden mobile ekran geliştirmek mock ile gerçek backend arasında davranış farkı yaratır.
- Turbo/Metro workspace import davranışı M4'te ayrıca doğrulanmalıdır.

### Later

- Typed fetch wrapper `packages/api-client` içine eklenebilir.
- Shared validation schemas eklenebilir.
- Design token değerleri gerçek design source geldikten sonra platformlara map edilebilir.
- Mobile E2E/smoke stratejisi Expo bootstrap sonrası ayrı planlanmalıdır.

## M4'e Geçiş Kriteri

- PR #M3 merge edilmiş ve `main` güncel olmalı.
- `docs/MOBILE_EXPO_READINESS_PLAN.md` source-of-truth olarak kabul edilmeli.
- `docs/CURRENT_STATUS.md` M3'ün docs-only tamamlandığını belirtmeli.
- M4 scope'u sadece Expo bootstrap, workspace kaydı, shared/design import testi ve placeholder navigation/screen iskeleti ile sınırlı tutulmalı.
- Auth, gerçek API entegrasyonu, UI redesign, Supabase migration ve Clerk migration M4 bootstrap PR'ına alınmamalı.
