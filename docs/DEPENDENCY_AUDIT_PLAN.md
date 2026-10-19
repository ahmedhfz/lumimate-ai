# Dependency Audit Plan

Son guncelleme: 2026-10-19

Bu dokuman public beta oncesi dependency audit temizligini ve uygulanan risk kararlarini kaydeder.

## Karar

Next.js 16.3.1 ve Expo SDK 57.0.14'e kontrollu major upgrade uygulanir. `npm audit fix --force` kullanilmaz.

Neden:

- Next.js ve Expo'nun onceki surumleri high/critical advisory tasiyordu.
- Expo 57, React Native 0.86.2 ve React 19.2.3 ile resmi uyumluluk hatti saglar.
- Major upgrade web/mobile gate, Expo Doctor, Android export ve smoke testleriyle birlikte ele alinir.

Dogru yol: Ayrilmis dependency branch'i, resmi uyumluluk surumleri ve her adimdan sonra mobile + web gate.

## Mevcut Audit Snapshot

2026-10-19 patch turu sonrasi `npm.cmd audit --json` sonucu:

- Toplam: 30 zincir bulgusu (once 39)
- Critical: 0 (once 2)
- High: 22 (once 29); hepsi asagidaki uc patch'siz kok advisory'nin transitive etkisidir
- Moderate: 8 (Expo SDK zincirindeki `uuid`/`xcode` ve dev-only `postcss-selector-parser`)

`npm.cmd run audit:ci` yesildir: kalan high bulgular yalnizca asagidaki "Gecici Audit Istisnasi" bolumundeki patch'siz, build/CLI-only advisory'lerdir.

### 2026-10-19 Patch Turu

`overrides` eklenmedi; tum transitive yamalar mevcut semver araliklari icinde lockfile guncellemesiyle uygulandi. Expo SDK ve `apps/mobile/package.json` degismedi.

| Paket | Once | Sonra | Kapanan advisory |
| --- | --- | --- | --- |
| `next` (direct, web) | 16.3.1 | 16.3.8 | GHSA-p293-qw3h-jr36, GHSA-2xp9-vwfh-vxw4, GHSA-vcvr-r3jv-pc5j (critical), GHSA-cjq9-62q9-8jv4 (high), 16.3.8 oncesi moderate'ler |
| `eslint-config-next` (direct, web dev) | 16.3.1 | 16.3.8 | Next ile ayni hatta tutuldu |
| `shell-quote` | 1.10.0 | 1.12.0 | GHSA-pqg4-j6r4-53mv (critical) |
| `sharp` | 0.35.3 | 0.35.5 | GHSA-rgj7-g3m4-5g8c, GHSA-wq5f-xc86-pv6w |
| `source-map-js` | 1.2.1 | 1.2.2 | GHSA-68fv-2mgg-jv7q |
| `compression` | 1.8.1 | 1.8.2 | GHSA-vc2v-76pw-4v95 |
| `fast-uri` | 3.1.5 | 3.1.8 | GHSA-f65p-4m7j-42xc ve ilgili SSRF/host confusion advisory'leri |
| `js-yaml` | 4.3.1 | 4.3.2 | GHSA-2883-xcg3-v3hh |
| `@xmldom/xmldom` | 0.8.14 / 0.9.11 | 0.8.15 / 0.9.12 | 0.8.x ve 0.9.x high advisory kumesi |
| `brace-expansion` | 1.1.18 / 5.0.9 | 1.1.21 / 5.0.12 | GHSA-qhr7-859c-m2p7, GHSA-6j4f-fj2g-mc7p |

### 2026-08-19 Snapshot (arsiv)

2026-08-19 upgrade sonrasi `npm.cmd audit --json` sonucu:

- Toplam: 18 zincir bulgusu
- High: 11 (iki kok advisory'nin transitive etkileri)
- Moderate: 7
- Critical: 0

Ana kumeler:

| Kume | Ornek paket | Not |
| --- | --- | --- |
| Mobile SDK zinciri | `expo@57.0.14`, `react-native@0.86.2` | Resmi guncel uyumluluk hatti. |
| Metro build zinciri | `metro -> image-size@1.2.1` | Iki high DoS advisory icin patched release yoktur; asagidaki dar istisna uygulanir. |
| Runtime/transitive HTTP | `undici` | `undici@6.27.0` override ile high bulgu kapandi. |
| Observability/transitive | `@opentelemetry/core`, `@opentelemetry/resources`, `@opentelemetry/sdk-trace-base` | `2.8.0` override ile moderate transitive bulgular kapandi. |

## Gecici Audit Istisnasi

Sadece su dort advisory CI allowlist'indedir (`scripts/audit-ci.mjs`). Hepsi upstream'de patched surumu olmayan, yalnizca build/CLI arac zincirinde kalan bulgulardir. `audit:ci` bu kimlikler disindaki her yeni high/critical advisory'de CI'i durdurur. Patched surum yayinlandiginda ilgili istisna allowlist'ten kaldirilir ve paket guncellenir.

| Advisory | Paket | Eklenme | Yeniden kontrol | Gerekce |
| --- | --- | --- | --- | --- |
| `GHSA-w3rx-r6r6-pgpr` | `image-size@1.2.1` | 2026-08-19 | 2026-11-19 | ICNS sonsuz dongu DoS. Yalnizca Metro'nun yerel/CI bundle asamasinda repo icindeki guvenilir asset'leri inceler; runtime'da kullanici girdisi parse etmez. |
| `GHSA-5p2g-fcmc-qvqq` | `image-size@1.2.1` | 2026-08-19 | 2026-11-19 | JXL/HEIF sonsuz dongu DoS; ayni Metro build-only gerekce. |
| `GHSA-vfj7-8cjw-p6xm` | `braces@3.0.3` | 2026-10-19 | 2026-11-19 | Derin ic ice glob ile stack-exhaustion DoS (`<= 3.0.3`, patch yok). Yalnizca `tailwindcss@3` -> `chokidar`/`micromatch` ve Metro `metro-file-map` build zincirinde, repo icindeki guvenilir glob pattern'leriyle calisir; web/mobil runtime'ina girmez. |
| `GHSA-86w9-cpqp-85rv` | `node-forge@1.4.0` | 2026-10-19 | 2026-11-19 | RSA PKCS#1 v1.5 imza dogrulama bypass'i (`<= 1.4.0`, patch yok). Yalnizca `expo` -> `@expo/cli` ve `@expo/code-signing-certificates` CLI/dev arac zincirinde; app bundle'ina girmez, `expo-updates` code signing kullanilmiyor. `expo@57.0.30` de `node-forge ^1.4.0` kullaniyor. |

Yeniden kontrol tarihinde `npm.cmd audit --json` ile patched surum aranir; yoksa tarih bir ay ileri alinir, varsa istisna kaldirilir.

## Scope

Yapilacak:

1. Ayrilmis dependency branch'i ac.
2. Audit snapshot'i tekrar al.
3. Major upgrade gerektirmeyen transitive patch/override adaylarini dene. Tamamlandi: `undici@6.27.0` ve OpenTelemetry `2.8.0`.
4. Expo 57 / React Native 0.86.2 ve Next.js 16.3.1 upgrade'ini ayri dependency PR'inda tamamla.

Yapilmayacak:

- PR #28 veya release smoke branch'i icinde dependency upgrade.
- `npm audit fix --force`.
- Cihaz/emulator imkani varsa smoke yapmadan Expo/RN major upgrade merge'i.
- Supabase leaked password protection'i dependency audit isine dahil etmek. Bu repo dependency konusu degil; accepted external platform limitation olarak kalir.

## Uygulama Sirasi

### Faz 1: Siniflandirma

Komutlar:

```powershell
npm.cmd audit --json
npm.cmd audit fix --dry-run --json
```

Cikti su sekilde ayrilir:

- Production runtime etkisi olanlar.
- Build/dev/test tooling etkisi olanlar.
- Mobile SDK uyumlulugu gerektirenler.
- Lockfile-only veya `overrides` ile cozulme ihtimali olanlar.

### Faz 2: Dusuk Riskli Transitive Patch

Hedef:

- `undici >= 6.27.0`
- `@opentelemetry/* >= 2.8.0`
- `js-yaml >= 4.2.0`

Yontem:

- `undici` ve OpenTelemetry icin dar `overrides` uygulandi.
- `js-yaml` mevcut registry latest hattinda major upgrade'e gittigi ve React Native audit fix'i `react-native@0.86.0` onerisine bagli kaldigi icin bu fazda uygulanmadi.
- Her override gerekcesi PR aciklamasinda yazilir.
- Override Expo/RN resolver davranisini bozarsa geri alinir.

### Faz 3: Expo / React Native Upgrade Karari

Audit temizligi Expo 57 / React Native 0.86 gerektirdigi icin:

- Ayri dependency upgrade branch'i acilir.
- Expo release uyumlulugu, Android export ve device smoke birlikte dogrulanir.
- Expo Go / emulator / physical device uyumlulugu gorulmeden merge edilmez.

## Validation Gate

Dependency PR'i icin minimum:

```powershell
git diff --check
npm.cmd install
npm.cmd audit --json
npm.cmd run lint
npm.cmd run build
npm.cmd --workspace apps/mobile run lint
npm.cmd --workspace apps/mobile run build
npx.cmd expo install --check
npx.cmd expo-doctor
npx.cmd expo export --platform android --clear --output-dir <temp>
npm.cmd run test:e2e
```

Expo/RN major upgrade varsa ek olarak:

- Android cihaz/emulator app open smoke.
- Login/session restore/logout.
- Today task read.
- Task create/update/complete/delete lifecycle.
- M8 hosted smoke ve varsa second-user cross-user negatif smoke.

## Merge Kriteri

Merge edilebilir:

- Yeni veya runtime-etkili critical/high audit bulgusu kalmadiysa; patched surumu olmayan ve build/CLI-only oldugu dogrulanan `image-size`, `braces` ve `node-forge` advisory'leri "Gecici Audit Istisnasi" bolumunde yazili istisnadir.
- Moderate bulgular ya kapandiysa ya da Expo/RN major upgrade gerektirdigi icin yazili deferred risk olarak ayrildiysa.
- Mobile ve web validation geciyorsa.

Merge edilmez:

- SDK major upgrade cihaz smoke olmadan geciyorsa.
- Auth/session veya task lifecycle davranisi kiriliyorsa.
- `package-lock.json` beklenenden genis ve aciklanamayan churn iceriyorsa.
