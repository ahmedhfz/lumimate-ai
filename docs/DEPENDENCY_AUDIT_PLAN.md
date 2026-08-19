# Dependency Audit Plan

Son guncelleme: 2026-08-19

Bu dokuman public beta oncesi dependency audit temizligini ve uygulanan risk kararlarini kaydeder.

## Karar

Next.js 16.3.1 ve Expo SDK 57.0.14'e kontrollu major upgrade uygulanir. `npm audit fix --force` kullanilmaz.

Neden:

- Next.js ve Expo'nun onceki surumleri high/critical advisory tasiyordu.
- Expo 57, React Native 0.86.2 ve React 19.2.3 ile resmi uyumluluk hatti saglar.
- Major upgrade web/mobile gate, Expo Doctor, Android export ve smoke testleriyle birlikte ele alinir.

Dogru yol: Ayrilmis dependency branch'i, resmi uyumluluk surumleri ve her adimdan sonra mobile + web gate.

## Mevcut Audit Snapshot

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

Sadece su iki advisory CI allowlist'indedir:

- `GHSA-w3rx-r6r6-pgpr`
- `GHSA-5p2g-fcmc-qvqq`

Her ikisi de `image-size` paketinde sonsuz dongu ile DoS riskidir ve 2026-08-19 itibariyla patched npm surumu yoktur. Paket yalnizca Metro'nun yerel/CI bundle asamasinda repo icindeki guvenilir asset'leri inceler; production web veya mobil runtime'inda uzaktan gelen kullanici girdisini parse etmez. `scripts/audit-ci.mjs` bu iki kimlik disindaki her yeni high/critical advisory'de CI'i durdurur. Patched surum yayinlandiginda istisna kaldirilir.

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

- Yeni veya runtime-etkili critical/high audit bulgusu kalmadiysa; patched surumu olmayan ve build-only oldugu dogrulanan iki `image-size` advisory'si yazili istisnadir.
- Moderate bulgular ya kapandiysa ya da Expo/RN major upgrade gerektirdigi icin yazili deferred risk olarak ayrildiysa.
- Mobile ve web validation geciyorsa.

Merge edilmez:

- SDK major upgrade cihaz smoke olmadan geciyorsa.
- Auth/session veya task lifecycle davranisi kiriliyorsa.
- `package-lock.json` beklenenden genis ve aciklanamayan churn iceriyorsa.
