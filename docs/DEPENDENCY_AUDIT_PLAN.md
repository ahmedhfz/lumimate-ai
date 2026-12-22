# Dependency Audit Plan

Son guncelleme: 2026-12-07

Bu dokuman public beta oncesi dependency audit temizligini ve uygulanan risk kararlarini kaydeder.

## Karar

Next.js 16.3.1 ve Expo SDK 57.0.14'e kontrollu major upgrade uygulanir. `npm audit fix --force` kullanilmaz.

Neden:

- Next.js ve Expo'nun onceki surumleri high/critical advisory tasiyordu.
- Expo 57, React Native 0.86.2 ve React 19.2.3 ile resmi uyumluluk hatti saglar.
- Major upgrade web/mobile gate, Expo Doctor, Android export ve smoke testleriyle birlikte ele alinir.

Dogru yol: Ayrilmis dependency branch'i, resmi uyumluluk surumleri ve her adimdan sonra mobile + web gate.

## Mevcut Audit Snapshot

2026-12-07 patch turu sonrasi `npm audit --json` sonucu:

- Toplam: 18 zincir bulgusu (tur oncesi 20)
- Critical: 0 (tur oncesi 1, `cross-spawn`)
- High: 3 (`@expo/cli`, `image-size`, `zod`); hepsi asagidaki uc patch'siz kok advisory'nin (`image-size` x2, `zod@3`) etkisidir
- Moderate: 15. Expo zinciri: `@expo/config-plugins` -> `xcode` -> `uuid@7` (GHSA-w5hq-g745-h8pq), `@expo/fingerprint` -> `minimatch`, `node-forge@1.4.2` (Expo CLI). Lint zinciri: `typescript-eslint` -> `minimatch`. Web derleme zinciri: `@sentry/nextjs` -> `@sentry/bundler-plugins` -> `glob@13` / `minimatch@10` / `webpack` -> `terser@5.51.2` (yalnizca `next build` sirasinda calisan webpack eklentisi; sunucu ve istemci bundle'ina girmez).
- Low: 0

High/critical bulgularin tamami mobil/Expo arac zincirindedir; web bundle'ina ya da web sunucu bagimliliklarina giren high/critical audit bulgusu yoktur. `npm run audit:ci` yesildir: kalan high bulgular yalnizca asagidaki "Gecici Audit Istisnasi" bolumundeki patch'siz, build/CLI-only advisory'lerdir. Moderate bulgular CI'i durdurmaz; ayri bir turda degerlendirilir.

### 2026-12-07 Patch Turu

Aralik basinda yayimlanan dort advisory (`cross-spawn` x3, `ws`) `audit:ci`'i durdurdu. Hepsinin ayni ana surum hattinda yamasi vardi; `overrides` eklenmedi, `npm update cross-spawn ws` ile mevcut semver araliklari icinde yalnizca lockfile guncellendi. Expo SDK ve `apps/mobile/package.json` degismedi.

| Paket | Once | Sonra | Kapanan advisory | Kim cekiyor |
| --- | --- | --- | --- | --- |
| `cross-spawn` | 7.0.6 | 7.1.2 | GHSA-ghv9-86vm-4v8m (critical), GHSA-m6qr-m48x-3xhh (high), GHSA-w3gc-668g-rf8f (high); hepsi yalnizca Windows'ta `cmd.exe` uzerinden calisan komutlar | `eslint` (web + mobile dev), `@expo/spawn-async` (Expo CLI), `@react-native/debugger-shell` |
| `ws` | 7.5.13 | 7.5.14 | GHSA-37g9-w4hg-h9qr (high) | `metro`, `react-native`, `@react-native/dev-middleware`, `react-devtools-core` (yerel dev sunucusu/arac zinciri) |
| `@expo/cli/node_modules/ws` | 8.21.3 | 8.23.1 | GHSA-37g9-w4hg-h9qr (high) | `@expo/cli`, `@expo/ws-tunnel` |

Web uretim agacinda (`npm ls --omit=dev --workspace apps/web`) bu paketlerin hicbiri yok. `cross-spawn` 7.1.x Windows'ta davranis degistirir (satir sonu iceren argumani `cmd.exe` uzerinden reddeder, `.bat`/`.cmd` dosyalarini cozumlenmis yoluyla calistirir, `%VAR%` genislemesini engeller). Windows'ta dogrulandi: `@expo/spawn-async` ve `@expo/package-manager` uzerinden `npm`/`npx`/`git` cagrilari; `%~dp0` + `%*` kullanan (gradlew/npm kalibi) bosluklu klasordeki bir `.cmd`'ye bosluk, tirnak, ters egik cizgi, `%`, `&`, `^`, `|`, `<`, `!` iceren argumanlar birebir ulasti; `npx expo export --platform android` bundle uretti; `expo start` dev sunucusu yamali iki kopyayi da yukledi (Expo CLI mesaj soketi ws 8.23.1, React Native dev-middleware/Metro ws 7.5.14) ve `/message`, `/hot`, `/events` uclari iki istemci surumuyle baglanti ve ping/pong'da calisti.

`GHSA-fc5q-39xc-vjpf` (`picomatch`, 2026-11-17'de `scripts/audit-ci.mjs`'e eklenmisti) 2026-11-18'de GitHub tarafindan geri cekildi ve `npm audit` artik raporlamiyor; istisna allowlist'ten kaldirildi.

Not: Next.js kendi icine gomdugu `next/dist/compiled/ws` kopyasini `npm audit` gormez ve bu kopya 16.4.5'te yamasizdir. Yalnizca `globalThis.WebSocket` yoksa ve dev HMR sunucusunda yuklenir; Node 24'te yerel `WebSocket` oldugu icin uretim sunucusunda kullanilmaz. Next'in yama surumunde guncellenmesi beklenir.

### 2026-10-30 Patch Turu

Tur sonrasi snapshot: 12 zincir bulgusu (once 14), critical 0, high 4 (`expo`, `@expo/cli`, `image-size`, `zod`), moderate 3 (`uuid@7` Expo zinciri), low 5 (`deepmerge@4.3.1` Expo zinciri).

`overrides` eklenmedi; yamalar mevcut semver araliklari icinde lockfile guncellemesiyle uygulandi. Expo SDK ve `apps/mobile/package.json` degismedi.

| Paket | Once | Sonra | Sonuc |
| --- | --- | --- | --- |
| `node-forge` (Expo CLI zinciri) | 1.4.0 | 1.4.2 | GHSA-86w9-cpqp-85rv (high) kapandi; istisna allowlist'ten kaldirildi |
| `postcss-selector-parser` (tailwindcss@3, web dev) | 6.1.2 | 6.1.5 | GHSA-rj75-hqrm-r3gf (moderate) ve GHSA-w9m9-85wc-3x92 (low) kapandi; Tailwind CSS ciktisi byte bazinda ayni |
| `@playwright/test` (direct, web dev) | 1.60.0 | 1.64.1 | Advisory degil; Ubuntu 26.04 destegi icin (Release Smoke `ubuntu-latest`e dondu) |

`braces@3.0.3` (GHSA-vfj7-8cjw-p6xm) surum degismeden `npm audit` ciktisindan cikti; istisna allowlist'ten kaldirildi. Advisory yeniden gorunurse `audit:ci` CI'i durdurur ve yeniden degerlendirilir.

### 2026-10-19 Patch Turu

Tur sonrasi snapshot: 30 zincir bulgusu (once 39), critical 0 (once 2), high 22 (once 29), moderate 8.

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

Sadece su dort advisory CI allowlist'indedir (`scripts/audit-ci.mjs`). Hepsi kullanilan surum hattinda upstream patched surumu olmayan, yalnizca build/CLI arac zincirinde kalan bulgulardir. `audit:ci` bu kimlikler disindaki her yeni high/critical advisory'de CI'i durdurur. Patched surum yayinlandiginda ilgili istisna allowlist'ten kaldirilir ve paket guncellenir.

| Advisory | Paket | Eklenme | Yeniden kontrol | Gerekce |
| --- | --- | --- | --- | --- |
| `GHSA-w3rx-r6r6-pgpr` | `image-size@1.2.1` | 2026-08-19 | 2027-01-07 | ICNS sonsuz dongu DoS. Yama yalnizca 2.0.3+'da; `metro` `image-size ^1.0.2` istedigi icin 1.x hattinda patch yok. Yalnizca Metro'nun yerel/CI bundle asamasinda repo icindeki guvenilir asset'leri inceler; runtime'da kullanici girdisi parse etmez. |
| `GHSA-5p2g-fcmc-qvqq` | `image-size@1.2.1` | 2026-08-19 | 2027-01-07 | JXL/HEIF sonsuz dongu DoS; ayni 1.x patch'siz, Metro build-only gerekce. |
| `GHSA-mrhx-c7xc-m3w5` | `zod@3.25.76` | 2026-10-24 | 2027-01-07 | Buyuk kisitli koleksiyon dogrulamasinda bellek tuketimi (`< 4.6.6`). `@expo/cli` `zod ^3.25.76` istiyor ve 3.x icin patch yok. Etkilenen tek kopya `@expo/cli/node_modules/zod`; CLI/dev arac zincirindedir, app bundle'ina girmez. Web `zod@4.6.7` kullanir. |
| `GHSA-rwwr-mcmf-whxp` | `plist@3.1.1` | 2026-12-22 | 2027-01-07 | Ikili plist cozucusunde (`parseBinary`) bellek tuketimi (`< 5.0.1`). Kilitli 3.1.1'de bu cozucu yok, yalniz XML okur. `simple-plist` `plist ^3.0.5` istiyor, 5.x yalniz ESM. Expo config-plugins (build/CLI) zincirindedir; app bundle'ina girmez. |

2026-12-07 kontrolu: `image-size` 1.x ve `zod` 3.x icin hala yama yok. Ancak mevcut semver araliklari icinde tuketiciler bu paketleri birakti: `@expo/cli` 57.0.33+ `zod`'a, `@expo/metro` 56.0.1+ (metro 0.84.5+) `image-size`'a bagimli degil (`expo@57.0.14` `@expo/cli ^57.0.16` ve `@expo/metro ~56.0.0` istiyor). Bu guncelleme Metro ailesini toplu kaydirdigi icin ayri bir mobil arac zinciri turunda (Expo export + cihaz smoke) yapilir; o turda bu uc istisna (`image-size`, `zod`) da kaldirilabilir.

Kapanan istisnalar (2026-12-07): `GHSA-fc5q-39xc-vjpf` (`picomatch`; advisory 2026-11-18'de geri cekildi, `npm audit` artik raporlamiyor).

Kapanan istisnalar (2026-10-30): `GHSA-vfj7-8cjw-p6xm` (`braces`, `npm audit` artik raporlamiyor) ve `GHSA-86w9-cpqp-85rv` (`node-forge` 1.4.2'ye guncellendi).

Yeniden kontrol tarihinde `npm.cmd audit --json` ile patched surum aranir; yoksa tarih bir ay ileri alinir, varsa istisna kaldirilir. `audit:ci`, artik raporlanmayan allowlist girdilerini uyari olarak yazar; boyle bir girdi hem script'ten hem bu tablodan kaldirilir.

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

- Yeni veya runtime-etkili critical/high audit bulgusu kalmadiysa; patched surumu olmayan ve build/CLI-only oldugu dogrulanan `image-size` ve `zod@3` advisory'leri "Gecici Audit Istisnasi" bolumunde yazili istisnadir.
- Moderate/low bulgular ya kapandiysa ya da Expo/RN major upgrade gerektirdigi icin yazili deferred risk olarak ayrildiysa.
- Mobile ve web validation geciyorsa.

Merge edilmez:

- SDK major upgrade cihaz smoke olmadan geciyorsa.
- Auth/session veya task lifecycle davranisi kiriliyorsa.
- `package-lock.json` beklenenden genis ve aciklanamayan churn iceriyorsa.
