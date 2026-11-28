# LumiMate Web

- Next App Router kodu `app/` altında. Supabase browser/server ayrımı
  `lib/supabase/client.ts` ve `lib/supabase/server.ts`; cookie/session
  yenilemesi `proxy.ts`.
- Task veri katmanı `lib/use-dashboard-data.ts` + `lib/dashboard-data.ts`;
  sayfa içinde paralel bir veri kaynağı açmayın.
- AI endpoint `app/api/ai/chat/`, mantığı `lib/ai/`. Anthropic key ve
  service-role yalnız server tarafında kalır.
- Next dokümanları kökteki `node_modules/next/dist/docs/` altında (paket
  hoist edilmiş; `apps/web/node_modules/next` yok).

## Doğrulama

`npm --workspace apps/web run lint`, `typecheck`, `test`; gerekirse `build`
(önce `scripts/validate-env.mjs build` çalışır, env eksikse düşer). E2E kökten
`npm run test:e2e`.

## Canlı veriye dokunan komutlar

Çalıştırmadan önce `docs/AI_QA_PLAYWRIGHT.md`:

- `test:live`, `session:*`: gerçek hesabın verisiyle. Tarayıcı yazmaları
  `tests/live/write-shield.ts` ile yutulur, sunucunun kendi yazmaları
  engellenmez.
- Gerçek yazma yalnız ajan test hesabıyla: `test-account:*`,
  `test:live:test-account`, `session:*:test`.

## Dokümanlar

Veri/auth mimarisi `docs/ARCHITECTURE.md`; AI route ve gözlemlenebilirlik
`docs/AI_OBSERVABILITY.md`; asistan araçları `docs/AI_TOOL_CALLING_PLAN.md`;
Google Takvim `docs/GOOGLE_CALENDAR_INTEGRATION.md`; hava durumu
`docs/WEATHER_INTEGRATION.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
