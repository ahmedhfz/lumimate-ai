# M8 Mobile Smoke Report

Son guncelleme: 2026-06-26

Bu rapor M8 mobile auth + data foundation release gate smoke sonucunu tutar. Secret, credential veya env degeri yazilmaz.

## Karar

M8 release gate kapanmadi.

Neden:

- Android cihaz/emulator/ADB erisimi bu agent ortaminda yok.
- Mobile Expo public Supabase env key'leri process env veya `apps/mobile/.env.local` icinde kalici runtime env olarak yuklu degil.
- Gercek cihazda app acilis, cold start, foreground/background, keyboard/safe area/navigation ve session restore/logout akislari manuel dogrulanamadi.
- Ikinci test kullanicisi olmadigi icin cross-user task ownership negatif testi tamamlanamadi.

## Smoke Matrisi

| Alan | Sonuc | Kanit / not |
| --- | --- | --- |
| PR #26 merge dogrulamasi | pass | PR #26 `MERGED`, merge commit `c8d30706d5e223934106ade7e2b0f879678e3f24` |
| Branch baslangici | pass | `fix/m8-mobile-smoke-hardening`, guncel `main` uzerinden acildi |
| Mobile config review | pass | `apps/mobile/app.json` scheme `lumimate`, Expo SDK 54, only public Supabase env contract |
| Secret/log surface static check | pass | `apps/mobile` icinde service role/Gemini/private secret kullanimi bulunmadi; console log bulunmadi |
| Mobile env key varligi | blocked | `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` process env'de ve `apps/mobile/.env.local` icinde yok; root public Supabase key'leri temp process env'e map edilince Android export pass |
| Android ADB/emulator | blocked | `adb` ve `emulator` komutlari PATH'te yok |
| `npm.cmd --workspace apps/mobile run lint` | pass | Expo lint pass |
| `npm.cmd --workspace apps/mobile run build` | pass | TypeScript `tsc --noEmit` pass |
| `npx.cmd expo install --check` | pass | Dependencies up to date |
| `npx.cmd expo-doctor` | pass | 18/18 checks passed |
| Expo Android export | pass | Root public Supabase env key'leri temp `EXPO_PUBLIC_*` process env'e map edilerek `npx.cmd expo export --platform android --clear --output-dir <temp>` pass |
| Root lint | pass | `npm.cmd run lint` pass |
| Root build | pass | `npm.cmd run build` pass; mevcut Supabase Edge Runtime warning devam ediyor |
| Existing E2E | pass | `npm.cmd run test:e2e`: 24 passed, 2 skipped |
| Hosted M8 RPC smoke script | pass | `npm.cmd run smoke:m8-mobile-hosted` pass; gecici task temizlendi |
| Hosted login/bootstrap RPC | pass | E2E smoke account ile `signInWithPassword` ve `bootstrap_user` pass |
| Hosted task create/read/update | pass | `create_task_with_label`, task read, `update_task_with_label` pass |
| Hosted complete/uncomplete | pass | `set_task_completion(true)`, duplicate complete, `set_task_completion(false)` pass |
| Hosted delete cleanup | pass | `delete_task_with_progress` pass, gecici task temizlendi |
| Anon rejection | pass | anon `bootstrap_user` rejected; anon task read rejected veya empty |
| Cross-user isolation | blocked | `smoke:m8-mobile-hosted` ikinci kullanici env'i yokken `skipped_missing_second_user` raporlar; A kullanicisinin task id'si B session ile denenemedi |
| Device app open/cold start | blocked | Cihaz/emulator erisimi yok |
| Foreground/background token refresh | blocked | Cihaz/emulator erisimi yok |
| Login invalid/signup/session restore/logout | blocked | Cihaz/emulator ve mobile env yok |
| Today loading/empty/data/error | partially pass | Hosted data RPC pass; gercek mobile UI state'leri cihazda dogrulanamadi |
| Mobile task lifecycle UI | blocked | Hosted RPC pass; mobile UI create/update/complete/delete cihazda dogrulanamadi |
| Offline/reconnect | blocked | Cihaz/emulator erisimi yok |
| Mobile ergonomi | blocked | Keyboard, safe area, navigation ve kucuk ekran cihazda dogrulanamadi |

## Bulgular

| ID | Severity | Akis | Reproduction | Root cause | Yapilan fix | Validation | Durum |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M8-B01 | blocker | Android device smoke | `adb devices`, `emulator -list-avds` ve yaygin Android SDK kurulum yollarini kontrol et | Android SDK platform-tools/emulator PATH'te yok ve yaygin lokal kurulum yollarinda bulunmuyor | Kod fix yok; ortam/manual cihaz gerekir | Static/config/export/hosted kontroller tamamlandi | blocked |
| M8-B02 | blocker | Mobile Expo env | Process env ve `apps/mobile/.env.local` icinde `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` key adlarini kontrol et | Mobile runtime env bu checkout'ta kalici yuklu degil | Secret/env degeri yazilmadi; kod fix yok | Key adlari missing; root public key'ler temp env'e map edilince Android export pass | blocked |
| M8-B03 | blocker | Cross-user ownership | Kullanici A task id'sini Kullanici B session ile `set_task_completion`, `update_task_with_label`, `delete_task_with_progress` icin dene | Bu ortamda ikinci smoke/test kullanicisi yok | `scripts/m8-mobile-hosted-smoke.mjs` ikinci kullanici env'i varsa negatif testi otomatik calistiracak sekilde eklendi | Tek kullanici RPC smoke pass; cross-user adimi `skipped_missing_second_user` | blocked |

## Manuel Cihaz Adimlari

1. `apps/mobile/.env.local` icine yalnizca public mobile key adlarini ekle: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
2. Android cihaz veya emulatoru ADB ile gorunur hale getir.
3. Ikinci smoke/test kullanicisi varsa `E2E_SECOND_USER_EMAIL` ve `E2E_SECOND_USER_PASSWORD` key'lerini local env'e ekle.
4. `npm.cmd run smoke:m8-mobile-hosted` ile hosted RPC ve varsa cross-user negatif testi calistir.
5. `npm.cmd --workspace apps/mobile run android` veya Expo Go ile app'i ac.
6. App open, cold start, background/foreground ve session restore akisini dogrula.
7. Invalid login, login success, signup uygunsa, logout ve tekrar login akisini dogrula.
8. Today empty/data/error state'lerini kontrol et.
9. Benzersiz test task ile create, read, update, complete, duplicate complete, uncomplete ve delete akisini dogrula.
10. Guvenli ise offline/reconnect davranisini dene.

## Sonuc

Kod tarafinda bu turda duzeltilecek P0/P1 bug bulunmadi. M8 release gate, cihaz/env/ikinci kullanici gerektiren manuel smoke maddeleri tamamlanmadan kapatilmaz.
