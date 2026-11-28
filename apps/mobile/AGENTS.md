# LumiMate Mobile

- Expo/React Native; giriş noktaları `App.tsx`, `index.ts` ve `src/`.
- Supabase client `src/lib/supabase.ts`: yalnız `EXPO_PUBLIC_SUPABASE_URL` ve
  `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Service-role, private ya da Anthropic key
  bundle'a girmez.
- Oturum `AsyncStorage` ile persist edilir, `src/auth/AuthProvider.tsx` yükler.
  Web'in cookie/server auth modelini buraya kopyalamayın; SecureStore'a geçiş
  ayrı bir hardening kararıdır.
- Task verisi `src/services/tasks.ts` üzerinden. Mobile'da web'in server-side
  AI route'u yok.

## Doğrulama

`npm --workspace apps/mobile run lint`, `typecheck` ve `test`. Buradaki
`build` script'i de yalnız `tsc --noEmit` çalıştırır (typecheck ile aynı).
Cihaz/hosted smoke yalnız kapsam gerektiriyorsa.

## Dokümanlar

Auth/data kapsamı `docs/M8_MOBILE_AUTH_DATA_FOUNDATION_PLAN.md`.
`docs/M8_MOBILE_SMOKE_REPORT.md` kanıt raporudur, kodun yerine geçmez.
