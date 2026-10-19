# LumiMate Mobile

## Sınırlar ve kanonik akışlar

- Expo/React Native uygulaması `apps/mobile/` altında; giriş noktaları `App.tsx`,
  `index.ts` ve `src/`'dir.
- Supabase mobile client `src/lib/supabase.ts` içindedir. Yalnız public
  `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` değerlerini
  kullanın; private key, service-role veya Anthropic/API key bundle'a girmez.
- Oturum mevcut uygulamada `AsyncStorage` ile persist edilir ve
  `src/auth/AuthProvider.tsx` tarafından yüklenir. Web'deki cookie/server auth
  modelini mobile'a kopyalamayın; SecureStore ayrı bir hardening kararıdır.
- Task veri erişimi `src/services/tasks.ts` ve auth provider üzerinden yapılır;
  kullanıcı sahipliği, RLS ve owner-scoped RPC sınırlarını koruyun. Mobile'da
  web'in server-side AI route'u bulunmaz.

## Doğrulama

Komutların kaynağı `apps/mobile/package.json` ve kök workspace manifestidir.
İlgili değişiklikte `npm --workspace apps/mobile run lint`, `typecheck` ve
`build` çalıştırın. Cihaz/hosted smoke yalnız kapsam gerektiriyorsa çalıştırılır;
`docs/M8_MOBILE_SMOKE_REPORT.md` kanıt raporu, kodun yerine geçen bir otorite
değildir.

## Kanonik dokümantasyon

Mobile auth/data kapsamı için `docs/M8_MOBILE_AUTH_DATA_FOUNDATION_PLAN.md`,
smoke sonuçları için `docs/M8_MOBILE_SMOKE_REPORT.md`, ortak sınırlar için
`docs/ARCHITECTURE.md` kullanılır.
