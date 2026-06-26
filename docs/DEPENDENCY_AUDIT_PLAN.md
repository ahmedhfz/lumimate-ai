# Dependency Audit Plan

Son guncelleme: 2026-06-26

Bu dokuman public beta oncesi dependency audit temizligini nasil ele alacagimizi planlar. Bu branch docs-only'dir; package, lockfile veya runtime kod degistirmez.

## Karar

`npm audit fix` dogrudan calistirilmayacak.

Neden:

- Audit fix onerileri Expo 56 ve React Native 0.86 gibi major mobile upgrade hattina kayiyor.
- Mobile M8 dogrulama henuz cihaz/emulator ve ikinci test kullanicisi tarafinda tam kapanmadi.
- Blind fix, SDK uyumlulugu ve mobile smoke zincirini bozabilir.

Dogru yol: Ayrilmis dependency branch'i, kucuk adimlar, her adimdan sonra mobile + web gate.

## Mevcut Audit Snapshot

2026-06-26 hardening cleanup sonrasi `npm.cmd audit --json` sonucu:

- Toplam: 10 bulgu
- High: 0
- Moderate: 10
- Critical: 0

Ana kumeler:

| Kume | Ornek paket | Not |
| --- | --- | --- |
| Mobile SDK zinciri | `expo`, `@expo/cli`, `@expo/metro-config`, `postcss` | Fix onerisi `expo@56.0.12`; major SDK hattidir. |
| React Native test/tool zinciri | `react-native`, `babel-jest`, `babel-plugin-istanbul`, `js-yaml` | Fix onerisi `react-native@0.86.0`; mobile uyumluluk smoke ister. |
| Runtime/transitive HTTP | `undici` | `undici@6.27.0` override ile high bulgu kapandi. |
| Observability/transitive | `@opentelemetry/core`, `@opentelemetry/resources`, `@opentelemetry/sdk-trace-base` | `2.8.0` override ile moderate transitive bulgular kapandi. |

## Scope

Yapilacak:

1. Ayrilmis dependency branch'i ac.
2. Audit snapshot'i tekrar al.
3. Major upgrade gerektirmeyen transitive patch/override adaylarini dene. Tamamlandi: `undici@6.27.0` ve OpenTelemetry `2.8.0`.
4. Expo/React Native major upgrade gerekiyorsa bunu ayri alt faz olarak ele al.

Yapilmayacak:

- PR #28 veya release smoke branch'i icinde dependency upgrade.
- `npm audit fix --force`.
- Cihaz smoke olmadan Expo/RN major upgrade merge'i.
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

Eger audit temizligi Expo 56 / React Native 0.86 gerektirirse:

- Ayrica SDK upgrade branch'i acilir.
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

- Critical/high audit bulgusu kalmadiysa.
- Moderate bulgular ya kapandiysa ya da Expo/RN major upgrade gerektirdigi icin yazili deferred risk olarak ayrildiysa.
- Mobile ve web validation geciyorsa.

Merge edilmez:

- SDK major upgrade cihaz smoke olmadan geciyorsa.
- Auth/session veya task lifecycle davranisi kiriliyorsa.
- `package-lock.json` beklenenden genis ve aciklanamayan churn iceriyorsa.
