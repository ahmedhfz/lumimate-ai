# M0 Monorepo Readiness Plan

Bu dokuman mevcut Next.js web uygulamasini monorepo yapisina tasimadan once gerekli audit, risk ve M1 gecis planini ozetler.

## Ozet

- Bu phase sadece readiness audit ve plan dokumanidir.
- Kod tasima, Expo kurulumu, UI/mobile/design isi, migration degisikligi veya Supabase schema/RLS/RPC degisikligi yapilmaz.
- Hedef, mevcut web app'i ileride `apps/web` altina tasirken neyin kirilabilecegini onceden netlestirmektir.
- Package manager karari `npm workspaces`, orchestration karari Turborepo'dur.
- Ilk gercek migration M1'de yalnizca mevcut web app'i tasimaya odaklanmalidir; mobile app M1 kapsaminda da olusturulmamalidir.

## Hedef monorepo yapisi

```txt
gorev-takip/
  apps/
    web/        -> mevcut Next.js app
    mobile/     -> ileride Expo React Native app

  packages/
    shared/     -> ortak types, constants, validation, business rules
    design/     -> design tokens
    config/     -> ortak eslint/tsconfig/prettier/tailwind config
    api-client/ -> web/mobile ortak backend API client
```

Temel kararlar:

- `apps/web` mevcut Next.js uygulamasinin yeni evi olur.
- `apps/mobile` bu phase'de ve M1'de olusturulmaz.
- Web ve mobile UI componentleri ayri kalir.
- Ortak paketlere yalnizca framework bagimsiz kod alinir.
- Mobile veri erisimi dogrudan Supabase client yerine backend API contract uzerinden planlanir.
- Supabase Auth devam eder; Clerk migration yoktur.
- Yeni design gelmeden mobile redesign veya design token rewrite baslatilmaz.

## `apps/web` altina tasinacaklar

M1'de web uygulamasinin runtime ve build yuzeyi birlikte tasinmalidir:

- `app/`
- `components/`
- `lib/`
- `public/`
- `middleware.ts`
- `instrumentation.ts`
- `instrumentation-client.ts`
- `sentry.server.config.ts`
- `sentry.edge.config.ts`
- `next.config.ts`
- `next-env.d.ts`
- `tsconfig.json`
- `tailwind.config.ts`
- `postcss.config.mjs`

Not: `lib/` icinde hem UI'ya yakin kod hem domain/data kodu var. M1 icin toplu tasima daha guvenlidir; shared package ayrimi sonraki kucuk refactor adimlarinda yapilmalidir.

## Root'ta kalacaklar

Proje seviyesinde kalmasi gerekenler:

- `package.json`
- `package-lock.json`
- `turbo.json`
- `README.md`
- `AGENTS.md`
- `docs/`
- `supabase/`
- `tests/e2e/`
- `.env.local.example`
- `.github/` varsa workflow dosyalari

Root `package.json` workspace ve repo-level komutlari yonetir. `apps/web/package.json` ise Next app'e ait scriptleri ve app-level bagimliliklari tasir.

## Dikkat isteyen dosyalar

- `tsconfig.json`: Mevcut alias `@/* -> ./*`. `apps/web` altinda `@/* -> ./*` olarak kalabilir; root config ayrica workspace base config'e bolunmelidir.
- `tailwind.config.ts`: Mevcut content path'leri `./app`, `./components`, `./lib`. `apps/web` altina tasininca bu path'ler web package root'una gore korunmali veya root'ta kalacak config icin `./apps/web/...` olacak sekilde guncellenmelidir.
- `playwright.config.ts`: `testDir` su an `./tests/e2e`, webServer command ise root'tan `npm run dev`. Monorepo sonrasi web server command `npm --workspace apps/web run dev -- -p <port>` veya root script uzerinden calismalidir.
- `.env.local.example`: Root'ta kalmali; Vercel ve lokal onboarding icin app env key adlari degismemelidir.
- Sentry configleri: `@/lib/monitoring/...` alias kullandigi icin web app ile birlikte tasinmalidir.
- `middleware.ts`: Next root dosyasi oldugu icin `apps/web` altinda kalmalidir.
- Docs path referanslari: `app/`, `components/`, `lib/`, `public/` referanslari M1'de `apps/web/...` olacak sekilde gozden gecirilmelidir.

## Script/config riskleri

Mevcut root scriptleri:

```json
{
  "dev": "next dev",
  "build": "next build",
  "preview": "next build && next start -p 3001",
  "start": "next start",
  "lint": "next lint",
  "test:e2e": "playwright test",
  "test:e2e:headed": "playwright test --headed"
}
```

M1 sonrasi root script onerisi:

```json
{
  "workspaces": [
    "apps/*",
    "packages/*"
  ],
  "scripts": {
    "dev": "turbo dev",
    "build": "turbo build",
    "lint": "turbo lint",
    "test:e2e": "playwright test",
    "test:e2e:headed": "playwright test --headed",
    "audit": "npm audit"
  }
}
```

`apps/web/package.json` script onerisi:

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "preview": "next build && next start -p 3001",
    "start": "next start",
    "lint": "next lint"
  }
}
```

Riskler:

- `next lint` Next 15 tarafinda kirilgan veya destek disi davranabilir; M1 oncesi mevcut lint komutu dogrulanmali, gerekirse ayri bir lint modernizasyon task'i acilmalidir.
- Root ve app-level dependency dagilimi dikkatli yapilmalidir. `next`, `react`, `react-dom`, `@sentry/nextjs`, `@supabase/*`, `lucide-react`, `motion`, `recharts`, `tailwindcss` ve app build'e ait paketler `apps/web` sorumluluguna alinabilir.
- `package-lock.json` workspace'a geciste degisecektir; M1'de tek commit icinde kontrollu tutulmalidir.

## Import path riskleri

- Repo genelinde `@/` alias yogun kullaniliyor.
- Alias M1'de web app icinde ayni semantikle korunmalidir; aksi halde cok sayida import ayni anda kirilir.
- `lib/task-data.ts` compatibility facade olarak birden fazla feature helper'i re-export ediyor; shared package ayrimi sirasinda aceleyle parcalanmamalidir.
- `components/` icindeki importlar React, DOM, Tailwind ve lucide bagimli oldugu icin `packages/shared` icine alinmamalidir.
- `lib/supabase/server.ts` ve `lib/supabase/client.ts` platform-specific kalmalidir; shared package'a alinmamalidir.
- Test helper'lari root `.env.local` ve Supabase anon key ile calisiyor; monorepo sonrasi env loader path'i bozulabilir.

## Shared package adaylari

`packages/shared` icin uygun adaylar:

- `lib/features/tasks/types.ts`
- `lib/features/tasks/calculations.ts`
- `lib/features/tasks/selectors.ts`
- `lib/features/date/today-key.ts`
- `lib/features/date/range.ts`
- `lib/features/date/formatting.ts`
- `lib/features/profile/types.ts`
- AI limit role/limit contract tipleri
- Task priority/status/scope gibi UI'dan bagimsiz enum/string union tipleri
- API request/response contract tipleri

Kismen uygun ama dikkat isteyenler:

- `lib/features/tasks/constants.ts`: Icinde label ve domain default'lari var, fakat Tailwind className tasiyan alanlar ayrilmadan shared'a alinmamalidir.
- `lib/features/tasks/mappers.ts`: Supabase row shape ve app model arasinda kopru kuruyor; shared'a alinacaksa DB row tipleri ile API model tipleri net ayrilmalidir.
- `lib/dashboard-data.ts`: Compatibility/facade yuku tasiyor; once API contract netlesmeli, sonra parcalanmali.

Shared'a girmemesi gerekenler:

- React componentleri.
- Next.js route handler'lari.
- React hook'lari.
- Supabase server/browser client wrapper'lari.
- Tailwind `className` degerleri.
- `window`, `document`, `localStorage`, Next router veya cookie bagimli kod.
- Sentry runtime configleri.

## Design package adaylari

`packages/design` icin yalnizca token yapisi planlanmalidir:

- colors
- typography
- spacing
- radius
- shadow
- zIndex
- motion

Bu phase'de yeni token uretilmez. Mevcut gercek kaynaklar `app/globals.css`, `tailwind.config.ts` ve `docs/DESIGN_SYSTEM.md` icinde kalir. M1'de design package bos/iskelet olarak acilacaksa bile web UI'yi yeniden tasarlamamali ve mevcut lila-beyaz marka hissini degistirmemelidir.

## API contract adaylari

Mobile ileride backend API uzerinden calisacagi icin minimum aday contract:

```txt
GET /api/dashboard/today
POST /api/tasks
PATCH /api/tasks/:id/complete
PATCH /api/tasks/:id/uncomplete
DELETE /api/tasks/:id
POST /api/ai/chat
GET /api/ai/usage
```

Mevcut web akislari:

- Dashboard auth guard server-side Supabase session ile calisiyor.
- Task read akisi client tarafinda `tasks`, `task_labels`, `task_label_links` okumalarina dayaniyor.
- Task create/update/complete/delete akislari RPC uzerinden yurutuluyor.
- XP, rank, streak ve progress etkileri client UI icine yayilmadan RPC/data layer sinirinda tutuluyor.
- AI chat `app/api/ai/chat/route.ts` uzerinden server-side Gemini ve Supabase persistence ile calisiyor.
- AI usage limit `consume_ai_daily_usage` RPC'siyle server-side uygulanir; authenticated refund RPC public beta icin kapali tutulur.

Mobile icin alinmasi gerekenler:

- Task CRUD ve completion API route arkasina alinmali.
- Dashboard today read model tek endpoint olarak sunulmali.
- AI chat mevcut server route uzerinden korunmali.
- AI usage bilgisi frontend role bilgisine guvenmeden server-side endpoint ile donmelidir.
- XP, streak, rank ve AI limit kurallari backend/RPC sinirinda kalmalidir.

## Vercel/deploy riskleri

- Monorepo sonrasi Vercel app root directory `apps/web` olarak ayarlanmalidir.
- Build command web app icin `npm run build` veya root Turborepo stratejisine gore `npm --workspace apps/web run build` olmalidir.
- Install command varsayilan `npm install` olarak kalabilir; npm workspaces root lockfile uzerinden calisir.
- Env variable isimleri degismemelidir:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `GEMINI_API_KEY`
  - `GEMINI_MODEL`
  - `NEXT_PUBLIC_SENTRY_DSN`
  - `SENTRY_AUTH_TOKEN`
  - `SENTRY_ORG`
  - `SENTRY_PROJECT`
- `.env.local.example` root'ta kalmali; gerekirse `apps/web/.env.local` yerine root onboarding dokumaniyla yonlendirme yapilmalidir.
- Sentry source map upload env'leri web build environment'inda bulunmaya devam etmelidir.

## Playwright/E2E riskleri

Varsayilan tercih: `tests/e2e` root'ta kalsin.

Gerekce:

- E2E testleri app-level unit test degil, urun smoke testidir.
- Root'ta kalmasi web/mobile ayrimi sonrasi da production flow'u test etmeyi kolaylastirir.
- Supabase test helper'lari root env dosyasina bakiyor.

M1'de guncellenecekler:

- `playwright.config.ts` `webServer.command` monorepo scriptlerine uyarlanir.
- `testDir: "./tests/e2e"` korunur.
- `loadLocalEnv()` root `.env.local` okumaya devam eder.
- Trace/screenshot/video output path'leri workspace root'u kirletmeyecek sekilde kontrol edilir.

Alternatif olan `apps/web/tests/e2e` bu repo icin ilk tercih degildir; testleri web package'a gomerek ileride mobile/API smoke kapsamindan koparabilir.

## Supabase klasoru karari

`supabase/` root'ta kalmalidir.

Gerekce:

- Migration history proje seviyesindedir.
- Web ve gelecekteki mobile ayni veri modelini kullanacaktir.
- `apps/web` altina tasinmasi mobile geldikce yanlis sahiplik algisi yaratir.
- Hosted/local legacy baseline farki zaten ayri risk olarak takip ediliyor; klasor tasimak bu riski artirir.

Supabase schema, RLS, RPC veya migration dosyalari M0 ve M1 kapsaminda degistirilmemelidir.

## M1 uygulama plani

1. Temiz branch ac.
2. `apps/web` klasorunu olustur.
3. Mevcut Next app dosyalarini `apps/web` altina tasi.
4. Root `package.json` dosyasini npm workspaces yapisina cevir.
5. `apps/web/package.json` olustur.
6. `turbo.json` ekle.
7. `tsconfig` ve `@/*` alias davranisini web app icinde koru.
8. Tailwind content path'lerini yeni konuma gore duzelt.
9. Playwright `webServer.command` degerini monorepo scriptlerine gore duzelt.
10. Vercel root directory kararini docs'a yaz.
11. `npm install` calistir ve lockfile'i kontrollu guncelle.
12. `npm run lint`, `npm run build`, `npm run test:e2e`, `npm audit` calistir.
13. Docs path referanslarini yeni yapidaki gercek path'lerle uyumlu hale getir.

## Riskler

Critical:

- Alias, Tailwind content veya Next root dosyalari yanlis tasinirsa app build tamamen kirilir.
- Vercel root directory yanlis kalirsa production deploy app'i bulamaz.
- Supabase client/env path'leri bozulursa auth ve dashboard akislari calismaz.

Important:

- `npm audit` bulgulari mevcut public beta gate olarak zaten ayri dependency branch'i gerektiriyor.
- `next lint` komutu mevcut Next 15 kurulumunda ayrica dogrulanmali; lint modernizasyonu M1 ile karistirilmamali.
- Playwright dev server command root'tan web workspace'e gecirilmezse E2E localde baslamaz.
- Docs icindeki eski path referanslari M1 sonrasi yaniltici kalabilir.
- `lib/dashboard-data.ts` ve `lib/task-data.ts` compatibility rolleri shared ayriminda aceleyle bozulabilir.

Later:

- `packages/shared` icin validation/schema katmani eklemek.
- `packages/api-client` icin typed fetch wrapper olusturmak.
- `packages/design` icin token export formatini web/mobile ortak hale getirmek.
- Expo app'i ancak web monorepo migration stabil olduktan sonra acmak.

## M1'e gecis onerisi

M1'e gecilebilir ama su riskler not edilmeli:

- Once mevcut validation sonuclari temiz veya bilinen/kabul edilmis hale getirilmeli.
- M1 tek seferde shared package refactor'una donusmemeli; once web app tasinmali.
- Vercel root directory ve Playwright webServer command degisikligi M1'in en kritik iki deploy/test adimidir.
- `supabase/` root'ta kalmali ve migration history rewrite edilmemelidir.

## M2 notu

M2 ile `packages/shared`, `packages/design`, `packages/config` ve `packages/api-client` paket iskeletleri olusturuldu.

- Bu paketler web/mobile ortak types, constants, design token kategorileri ve API contract alani icin kullanilacak.
- Expo app hala olusturulmadi.
- Yeni feature veya UI degisikligi yapilmadi.
