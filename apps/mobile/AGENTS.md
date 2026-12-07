# LumiMate Mobile

- Supabase client `src/lib/supabase.ts` yalnız `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` kullanır; service-role, private ya da Anthropic key bundle'a girmez.
- Oturum `AsyncStorage` ile persist edilir (`src/auth/AuthProvider.tsx`). Web'in cookie/server auth modeli buraya kopyalanmaz; SecureStore'a geçiş ayrı bir hardening kararı.
- Task verisi `src/services/tasks.ts` üzerinden; mobile'da server-side AI route'u yok.
- `build` script'i yalnız `tsc --noEmit` (typecheck ile aynı). Cihaz/hosted smoke yalnız kapsam gerektirirse.
- `docs/M8_MOBILE_SMOKE_REPORT.md` kanıt raporudur, kodun yerine geçmez.
