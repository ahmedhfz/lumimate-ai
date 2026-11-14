# LumiMate Web

## Sınırlar ve kanonik akışlar

- Next App Router kodu `apps/web/app/` altındadır. Supabase browser/server
  ayrımı `lib/supabase/client.ts` ve `lib/supabase/server.ts` ile korunur;
  cookie/session yenilemesi `proxy.ts` içindedir.
- Dashboard sayfaları server auth/bootstrap kararlarını kullanır. Task veri
  katmanı `lib/use-dashboard-data.ts` ve `lib/dashboard-data.ts` üzerinden
  ilerler; doğrudan sayfa içinde paralel bir veri kaynağı oluşturmayın.
- AI endpoint ve thread akışı `app/api/ai/chat/` ile `lib/ai/` altındadır.
  Anthropic API key, service-role ve diğer private env değerleri yalnız server
  tarafında kalır; browser bundle'ına veya client env'e taşınmaz.
- Supabase RLS ve kullanıcı sahipliği web sorgu/mutation'larında korunur.
  Cookie tabanlı web oturumu mobile'ın AsyncStorage modelinden ayrıdır.

## Doğrulama

Komutların kaynağı `apps/web/package.json` ve kök `package.json` dosyasıdır.
İlgili değişiklikte `npm --workspace apps/web run lint`, `typecheck`, `test`
ve gerekirse `build` çalıştırın; web E2E için kök Playwright yapılandırmasını
ve `test:e2e` script'ini kullanın. Environment doğrulaması kökteki
`env:check:*` scriptleriyle yapılır.

## Kanonik dokümantasyon

Web veri/auth mimarisi için `docs/ARCHITECTURE.md`; AI route, gözlemlenebilirlik
ve QA sınırları için `docs/AI_OBSERVABILITY.md` ve `docs/AI_QA_PLAYWRIGHT.md`
kanoniktir. Asistan araçları için `docs/AI_TOOL_CALLING_PLAN.md`, Google Takvim için `docs/GOOGLE_CALENDAR_INTEGRATION.md`,
hava durumu için `docs/WEATHER_INTEGRATION.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
