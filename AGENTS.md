# LumiMate AI

npm workspaces + Turbo monoreposu: `apps/web` (Next.js), `apps/mobile`
(Expo), ortak kod `packages/*`, şema `supabase/`. Web ve mobile'ın kendi
AGENTS.md dosyaları var.

## Komutlar

Kanonik komutlar kök `package.json`'dadır (`dev`, `build`, `lint`,
`typecheck`, `test`, `test:schema`, `test:e2e`, `env:check:*`); workspace
komutları `npm --workspace apps/<ad> run <script>` ile. Node sürümü `.nvmrc`
ve `engines`'tedir; başka yerde sürüm sabitlemeyin.

## Sınırlar

- Migration'lar yalnız Supabase CLI ve `supabase/migrations/` üzerinden;
  uygulanmış migration'ları ve history'yi yeniden yazmayın. `npm run
  test:schema` migration doğrulamasıdır. RLS ve owner-scoped RPC sınırlarını
  koruyun.
- Public client env ile server/private secret'ları ayırın; service-role ya da
  private key web/mobile bundle'ına girmez.
- `docs/AGENT_MISSIONS.md` yalnız görev açıkça bir mission adlandırırsa
  uygulanır.

## Dokümanlar

Hangi belgenin ne zaman okunacağı `docs/DOCS_INDEX.md`'de; mimari
`docs/ARCHITECTURE.md`, ortam/hosted durum `docs/ENVIRONMENT_STATUS.md`.
`docs/CURRENT_STATUS.md` ve tarihli raporlar bağlamdır, otorite değil: kod,
manifest ya da hosted durumla çelişirlerse güncel kaynağı yeniden doğrulayın.
