# LumiMate AI

npm workspaces + Turbo monoreposu: `apps/web` (Next.js), `apps/mobile` (Expo), ortak kod `packages/*`, şema `supabase/`. Web ve mobile'ın kendi AGENTS.md'leri var.

Komutlar kök `package.json`'da; workspace komutları `npm --workspace apps/<ad> run <script>`. Node sürümü `.nvmrc` ve `engines`'te; başka yerde sabitlenmez.

## Sınırlar

- Migration'lar yalnız Supabase CLI ve `supabase/migrations/` ile; uygulanmış migration'lar ve history yeniden yazılmaz. Doğrulama `npm run test:schema`. RLS ve owner-scoped RPC sınırları korunur.
- Service-role ya da private key web/mobile bundle'ına girmez.
- `docs/AGENT_MISSIONS.md` yalnız görev bir mission'ı adıyla isterse uygulanır.

Hangi belgenin ne zaman okunacağı `docs/DOCS_INDEX.md`'de. `docs/CURRENT_STATUS.md` ve tarihli raporlar bağlamdır, otorite değil; kod ya da hosted durumla çelişirlerse yeniden doğrula.
