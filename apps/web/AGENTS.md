# LumiMate Web

- Supabase browser/server ayrımı `lib/supabase/client.ts` ve `lib/supabase/server.ts`; cookie/session yenilemesi `proxy.ts`.
- Task verisi `lib/use-dashboard-data.ts` + `lib/dashboard-data.ts` üzerinden; sayfa içinde paralel veri kaynağı açılmaz.
- AI endpoint `app/api/ai/chat/`, mantığı `lib/ai/`. Anthropic key ve service-role yalnız server tarafında.
- Next paketi hoist edilmiş: dokümanlar kökteki `node_modules/next/dist/docs/` altında (`apps/web/node_modules/next` yok).
- `build` önce kökteki `scripts/validate-env.mjs build`'i çalıştırır; env eksikse düşer. E2E kökten `npm run test:e2e`.

## Canlı veriye dokunan komutlar

Çalıştırmadan önce `docs/AI_QA_PLAYWRIGHT.md`'yi oku.

- `test:live`, `session:*`: gerçek hesabın verisiyle. Tarayıcı yazmaları `tests/live/write-shield.ts` ile yutulur, sunucunun kendi yazmaları engellenmez.
- Gerçek yazma yalnız ajan test hesabıyla: `test-account:*`, `test:live:test-account`, `session:*:test`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
