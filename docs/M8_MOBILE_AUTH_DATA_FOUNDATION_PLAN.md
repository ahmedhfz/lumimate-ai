# M8 Mobile Auth + Data Foundation

Son guncelleme: 2026-06-26

Bu dokuman M8 mobile auth, Supabase client, Today data ve task RPC entegrasyonunun guvenlik review sonucunu ve mevcut uygulama kapsamni tutar.

## 1. Go / No-Go

Sonuc: Go.

P0/P1 guvenlik blocker bulunmadi. Implementation yapildi; hosted Supabase apply veya hosted DB degisikligi yapilmadi.

Dayanak:

- Mobile client guvenilmez kabul edildi.
- Mobile sadece `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` kullanir.
- Service role, Gemini key, Sentry private token veya baska private secret mobile bundle'a alinmadi.
- Task mutation'lari direct table write ile degil mevcut RPC'lerle yapilir.
- Lokal migration review sonucunda `bootstrap_user` parametresizdir ve `auth.uid()` kullanir.
- `create_task_with_label`, `update_task_with_label`, `set_task_completion`, `delete_task_with_progress` owner check'i `auth.uid()` ile yapar.
- `20260604211117_lock_down_task_profile_writes.sql` authenticated role icin direct `tasks` insert/update/delete grant'lerini kaldirir.

Hosted Supabase metadata bu turda degistirilmedi. 2026-06-26 `npm.cmd run smoke:m8-mobile-hosted` ile E2E smoke account login/bootstrap, task create/read/update/complete/duplicate complete/uncomplete/delete ve anon rejection gecti. `apps/mobile/.env.local` icindeki Expo public Supabase env key adlariyla Expo Android export da gecti. Ikinci kullanici gerektiren cross-user ownership negatif testi, ikinci smoke user env'i verilirse ayni scriptte calisir; mevcut ortamda skip kalir.

## 2. M8 Implementation Scope

Yapilanlar:

- `apps/mobile` icin Supabase React Native client eklendi.
- `@supabase/supabase-js`, `@react-native-async-storage/async-storage`, `react-native-url-polyfill` eklendi.
- `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false` ayarlandi.
- AppState foreground/background token refresh yonetimi eklendi.
- Email/password login eklendi.
- Minimum email/password signup eklendi.
- App restart sonrasi session restore eklendi.
- Logout eklendi.
- Login/session restore sonrasi `bootstrap_user` RPC cagrisi eklendi.
- Today task read eklendi.
- Task create/update/delete/complete/uncomplete RPC servisleri eklendi.
- `apps/mobile/app.json` icine stable scheme olarak `lumimate` eklendi.

Scope disi kalanlar:

- Google OAuth.
- Reset password full implementation.
- AI chat.
- Beslenme (kalori takibi): yalniz web/PWA'da (`NUTRITION_PLAN.md`).
- Offline cache.
- Push notification.
- UI redesign.
- Expo SDK upgrade.
- `npm audit fix`.
- Hosted migration apply veya hosted Supabase degisikligi.

## 3. Mobile Data Surface

Okunan tablolar:

- `tasks`: sadece bugunun user-owned task row'lari.
- `task_label_links`: bugunun task id'leri icin label linkleri.
- `task_labels`: bugunun task'larinda kullanilan label id'leri.
- `profiles`: M8 UI tarafinda zorunlu okunmuyor; `bootstrap_user` sonucu ve mevcut RLS modeliyle user-owned kalir.

Cagrilan RPC'ler:

- `bootstrap_user`
- `create_task_with_label`
- `update_task_with_label`
- `set_task_completion`
- `delete_task_with_progress`

Kullanilan env key'leri:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

Yasak mutationlar:

- `tasks` direct insert/update/delete.
- `profiles.total_xp`, `profiles.current_rank_id` gibi system-owned alanlara direct update.
- `xp_events`, `streaks`, rank/progress tablolarina direct mutation.
- AI, memory veya observability tablolarina mobile M8'den write.

## 4. Security Review

### `bootstrap_user`

Durum: Go.

- Parametre almaz; baska kullanici id'si gonderilerek manipule edilemez.
- `current_user_id := auth.uid()` ile sadece aktif kullanici icin calisir.
- Auth yoksa exception verir.
- `profiles`, `user_settings`, `streaks` ve default label hazirligini aktif kullanici icin yapar.
- Role/XP/rank gibi progress alanlari client input'undan gelmez.
- Public wrapper `SECURITY INVOKER`, private govde `app_private` schema altindadir.
- Execute grant authenticated role ile sinirlidir.

Not: `display_name` ve `avatar_url` icin user metadata okunmasi yetkilendirme karari degildir; sadece profil baslangic degeri olarak kullanilir.

### Task RPC'leri

Durum: Go.

- Tum task RPC'leri auth zorunlu kilar.
- Update/complete/delete akislari `tasks.id = p_task_id and user_id = auth.uid()` kontrolu yapar.
- Baska kullanicinin task id'siyle islem "Task not found" / error ile kapanmalidir.
- XP/rank/streak etkileri DB tarafinda recalculation ile yurutulur.

### Direct Supabase Mobile

Durum: Kabul edildi.

Mobile direct Supabase sadece client-safe auth + user-owned data + guvenli RPC yuzeyi icin kullanilir. Public anon key secret degildir; guvenlik RLS, grant ve RPC ownership kontrollerindedir.

## 5. AsyncStorage Karari

M8'de Supabase session persistence icin AsyncStorage kullanilacak.
Bu baslangic icin kabul edilen pratik cozumdur.
Ancak token storage guvenligi production oncesi tekrar audit edilmelidir.
SecureStore / Keychain / Keystore tabanli daha guvenli storage adapter M8 sonrasi security hardening adayidir.

Accepted limitation:

- AsyncStorage secure enclave degildir.
- Root/jailbreak veya compromise olmus cihazda refresh token riski artar.
- Public beta / M8 icin bu risk kabul edildi.
- Production oncesi SecureStore veya daha guvenli adapter ayrica degerlendirilecek.

## 6. Deep Link Preparation

- Mobile scheme: `lumimate`.
- Supabase Dashboard redirect allowlist icin ileride eklenmesi gereken pattern:

```txt
lumimate://**
```

M8'de reset password veya Google callback handler implemente edilmedi.

Accepted limitation:

- Custom scheme production OAuth/reset icin tek basina yeterli guvence degildir.
- Production OAuth/reset oncesi universal link / app link degerlendirmesi gerekir.

## 7. AI Notu

Mobile AI chat M8 kapsaminda yoktur.

Mevcut `/api/ai/chat` web cookie-based session ile calisir. Mobile AI icin ileride Bearer-token destekli ayri server API contract tasarlanmalidir. AI provider key'i (`ANTHROPIC_API_KEY`) mobile'a cikmayacak.

## 8. Accepted Limitations

- Hosted Supabase metadata bu turda degistirilmedi.
- Ikinci kullanici gerektiren hosted cross-user ownership negatif testi manual follow-up olarak kalir.
- `MOBILE_EXPO_READINESS_PLAN.md` repoda yok; hayalet docs referansi birakilmadi.
- `npm audit` SDK 54 transitive dependency zinciri nedeniyle mevcut accepted risk olarak kalir; `npm audit fix` calistirilmadi.
- Manual device smoke kullanici credential/device gerektirir.
- Reset password ve Google OAuth sadece deep link hazirlik seviyesinde bekler.

## 9. Validation Plan

Otomatik:

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
npm.cmd --workspace apps/mobile run lint
npm.cmd --workspace apps/mobile run build
npx.cmd expo install --check
npm.cmd run smoke:m8-mobile-hosted
```

Manual/device:

- Mobile app acilis smoke.
- Login fail/success.
- Signup.
- Session restore.
- Logout.
- Today task read.
- Task create/update/delete.
- Task complete/uncomplete.
- Baska kullanici task id'siyle RPC denemesi reject.
- Mobile bundle/env icinde service role, AI provider key veya private secret olmadigini kontrol.

Cross-user RPC rejection checklist:

- Kullanici A ile mobile/web session ac.
- Kullanici A icin bir task olustur ve task id'yi not et.
- Kullanici B ile ayri session ac.
- Kullanici B session'i ile `set_task_completion(A_task_id, true)` dene.
- Beklenen sonuc: RPC `Task not found` / rejected donmeli; Kullanici A task status, XP, streak ve progress verisi degismemeli.
- Ayni negatif kontrol `update_task_with_label(A_task_id, ...)` ve `delete_task_with_progress(A_task_id)` icin de uygulanmali.

## 10. References

- Supabase React Native Auth quickstart: https://supabase.com/docs/guides/auth/quickstarts/react-native
- Supabase JavaScript client initialization: https://supabase.com/docs/reference/javascript/initializing
- Supabase startAutoRefresh: https://supabase.com/docs/reference/javascript/auth-startautorefresh
