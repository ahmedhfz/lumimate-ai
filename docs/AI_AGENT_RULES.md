# AI Agent Kuralları

Bu kurallar Codex, Cursor, Claude Code ve bu repoda çalışan diğer AI coding agent'ları için geçerlidir.

## Temel Çalışma Modu

- Türkçe yaz.
- Değişiklik yapmadan önce repo durumunu oku.
- Her task öncesi `CURRENT_STATUS.md`, `DECISIONS.md`, `DOCS_INDEX.md` kontrol et.
- Küçük, odaklı, geri alınabilir değişiklikler yap.
- Kullanıcının mevcut değişikliklerini revert etme.
- Açıkça istenmedikçe commit, push veya PR yapma.
- Karışık worktree'de `git add -A` kullanma; explicit path stage et.
- Documentation-only görevde application code, migration, package veya env dosyalarına dokunma.

## Hangi Docs Okunur?

- Genel durum: `CURRENT_STATUS.md`, `DECISIONS.md`, `DOCS_INDEX.md`.
- Mimari/Supabase/auth: `ARCHITECTURE.md`, `ENVIRONMENT_STATUS.md`, `DECISIONS.md`.
- AI: `PHASE_3_AGENTIC_AI.md`, `AI_OBSERVABILITY.md`, `AI_QA_PLAYWRIGHT.md`.
- Tool/action planı: `AI_TOOL_CALLING_PLAN.md`.
- UI: `DESIGN_SYSTEM.md`.
- Commit/push/PR: `GIT_PUBLISH_RULES.md`.

## Kod Kuralları

- TypeScript sade, okunabilir ve type-safe olmalı.
- Mevcut component, hook, service ve utility'ler tercih edilmeli.
- Gereksiz dependency, abstraction veya broad refactor ekleme.
- UI componentleri render ve minimum UI state odaklı kalmalı.
- Domain calculation, mapping ve validation mümkün olduğunca `lib/features` veya service katmanında kalmalı.
- Supabase erişimini UI içine yayma.
- Web'e özel Tailwind/DOM/router/localStorage kullanımı shared logic'e taşınmamalı.
- Windows ortamında `npm.cmd` kullan.

Kod değişikliği sonrası minimum doğrulama:

```powershell
npm.cmd run lint
npm.cmd run build
```

E2E/browser testleri kullanıcı açıkça istediğinde veya risk bunu gerektirdiğinde çalıştırılır.

## MCP / CLI Auth Blokajları

- MCP, connector veya CLI `reauthentication`, expired token, OAuth refresh, device login ya da benzer kimlik doğrulama hatası verirse tool'a bağlı işi durdur.
- Bu durumda tahminle, cache'le veya kısmi bilgiyle implementasyona devam etme.
- Kullanıcıya hangi bağlantının yenilenmesi gerektiğini, nereden yapılacağını ve işlem bitince hangi komut/tool'un tekrar deneneceğini net yaz.
- Secret, token veya private key isteme; kullanıcı bağlantıyı ilgili UI, provider dashboard'u veya CLI login akışıyla kendisi yenilemelidir.
- Kullanıcı reauth tamamlandı demeden aynı tool'a bağımlı işi tamamlanmış gibi raporlama.

## UI Kuralları

- Light-first, sakin, premium lilac/purple yönünü koru.
- Büyük redesign açıkça istenmedikçe yapma.
- Business logic, AI veya backend işlerinde ilgisiz UI polish yapma.
- Today ana flow'dur; kalabalıklaştırma.
- AI destekleyici olmalı, ürünü görsel olarak domine etmemeli.
- Mevcut desktop sidebar ve mobile floating nav davranışına saygı göster.

## Supabase / Auth

- RLS zayıflatma.
- Service role veya secret expose etme.
- User-owned tablo ekliyorsan RLS/policy tasarla.
- XP/rank/streak etkileyen task mutation'ları RPC/service sınırında tut.
- Eski migration history rewrite etme.
- Hosted DB state'ini local migration dosyalarıyla aynı varsayma.
- Login/signup/verify/forgot/reset/OAuth flow'larını kırma.
- Raw provider error mesajlarını kullanıcıya gösterme.
- SMTP/OAuth ayarlarını repo package/env varlığıyla yorumlama; dashboard ve smoke test gerekir.

## AI

- LLM çağrıları server-side kalmalı.
- `GEMINI_API_KEY` server-only kalmalı.
- Provider'a excessive history gönderme.
- AI gerçek backend action yoksa task veya plan değiştirdiğini iddia etmemeli.
- Gelecekteki data mutation'lar kullanıcı onayı, backend validation, RLS ve ownership kontrolü gerektirir.
- `ai_logs` raw prompt, raw context, raw user message veya raw memory content tutmamalı.
- Sentry runtime exception içindir; AI observability yerine kullanılmaz.

## Roadmap Disiplini

- Önce stabilite.
- Açıkça istenmedikçe Clerk, native app, monorepo, payment, finance, health, marketplace veya complex automation ekleme.
- Directional roadmap fikirlerini kullanıcı review'u olmadan implementation'a çevirme.

## Final Rapor

Kısa yaz:

1. Değişen dosyalar.
2. Ne değişti.
3. Davranış etkisi.
4. Çalıştırılan doğrulama.
5. Kalan risk veya sonraki adım.
