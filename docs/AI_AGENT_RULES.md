# AI Agent Kuralları

Bu kurallar Codex, Cursor, Claude Code ve bu repoda çalışan diğer AI coding agent'ları için geçerlidir.

## Çalışma Modu

- Türkçe yaz.
- Düzenleme yapmadan önce gerçek repo durumunu incele.
- Her task öncesi `CURRENT_STATUS.md`, `DECISIONS.md` ve `DOCS_INDEX.md` kontrol et.
- Küçük ve odaklı değişiklikler yap.
- Mevcut çalışan davranışı koru.
- Açıkça istenmedikçe broad refactor yapma.
- Kullanıcı açıkça onaylamadıkça package install etme.
- Documentation-only görevde application code, package, migration, env veya runtime dosyalarına dokunma.
- Destructive komut çalıştırma.
- Kullanıcı değişikliklerini revert etme.
- Commit, push ve PR işlerinde `docs/GIT_PUBLISH_RULES.md` kurallarını uygula.

## Göreve Göre Docs Okuma

- AI işi: `PHASE_3_AGENTIC_AI.md`, `AI_OBSERVABILITY.md`, `AI_QA_PLAYWRIGHT.md`.
- AI tool/action işi: `AI_TOOL_CALLING_PLAN.md`, `PHASE_3_AGENTIC_AI.md`, `DECISIONS.md`.
- UI işi: `DESIGN_SYSTEM.md`.
- Commit/push/PR işi: `GIT_PUBLISH_RULES.md`.
- Supabase/env/deployment işi: `ARCHITECTURE.md`, `ENVIRONMENT_STATUS.md`, `DECISIONS.md`.

Detaylı indeks için `DOCS_INDEX.md` kullan.

## Docs Güncelleme Disiplini

Her task sonunda davranış, mimari, risk, phase veya karar değiştiyse ilgili docs güncellenmeli.

Commit istenirse commit atmadan önce:

- `CURRENT_STATUS.md`
- `DECISIONS.md`
- ilgili domain dosyası
- `ROADMAP.md`

kontrol edilmeli.

Kod değişikliği docs ile çelişiyorsa:

- Önce docs güncellenmeli, veya
- Çelişki final raporda açıkça belirtilmeli.

Documentation-only değişikliklerde doğrulama:

```powershell
git diff --check
```

Commit/push/PR sadece kullanıcı açıkça isterse yapılır.

## Kod Yazma Kuralları

- TypeScript okunabilir ve açık olmalı.
- Mevcut component ve utility'leri tekrar kullan.
- Duplicate system oluşturma.
- Domain hesaplarını mümkün olduğunca pure function olarak tut.
- Supabase erişimini service/hook/API route içinde tut; UI içine dağıtma.
- UI componentlerini ağırlıklı olarak render odaklı tut.
- Gelecekte Expo/React Native ve monorepo hedefi olduğu için yeni business logic framework bağımsız yazılmalı.
- Web'e özel Tailwind, DOM, `window`, `document`, `localStorage` ve Next.js router bağımlılıklarını shared logic içine koyma.
- Gerekli olmadıkça yeni dependency ekleme.
- Windows ortamında `npm.cmd` kullan.
- Karmaşık auth, database, AI, API entegrasyonu, validation ve veri işleme bloklarında kısa Türkçe yorum ekle.
- Yorumlar kodun ne yaptığını tekrar etmek yerine neden o sınırın/akışın gerektiğini açıklamalı.

Her kod değişikliği sonrası zorunlu doğrulama:

```powershell
npm.cmd run lint
npm.cmd run build
```

Interaction'lı test, browser QA ve E2E:

- Chrome eklentisi, Browser, Playwright, `npm.cmd run test:e2e` veya benzeri interaction'lı test araçları kullanıcı açıkça test/doğrulama istemedikçe çalıştırılmaz.
- Kod değişikliği yapılsa bile varsayılan doğrulama lint ve build'dir.

## UI Kuralları

- Sakin, premium, light-first lilac/purple yönünü koru.
- Büyük redesign veya visual overhaul açıkça istenmedikçe yapma.
- Business logic, AI veya backend tasklarında ilgisiz UI polish yapma.
- Today ekranını odaklı tut.
- AI destekleyici olmalı, görsel olarak baskın olmamalı.
- Mevcut desktop sidebar ve mobile floating nav davranışına saygı göster.
- Uygunsa `Card`, `Button`, `Progress` gibi mevcut UI primitive'lerini kullan.
- Component içine domain calculation veya data mapping gömme.

## Database / Supabase Kuralları

- Supabase RLS'e saygı göster.
- RLS bypass convenience fix değildir.
- XP, rank veya streak etkileyen task/progress mutation'larını atomic RPC akışında tut.
- Eski migration'ları rahatça düzenleme.
- Service role credential expose etme.
- RLS olmadan user-data tablosu ekleme.
- Database function değiştiriyorsan RPC permission'larını doğrula.
- Hosted DB state'i local migration dosyalarıyla aynı varsayma.
- SMTP/Resend gibi Supabase Auth dashboard ayarlarını repo package/env varlığıyla karıştırma.

## Auth Kuralları

- Login, signup, e-posta doğrulama, forgot password, reset password ve Google OAuth flow'larını kırma.
- Secret'ları client code içine koyma.
- Raw provider error'larını kullanıcıya gösterme.
- Auth redirect'lerini bilinçli ve açık tut.
- Dashboard protection server-side kalmalı.

## AI Feature Kuralları

- LLM çağrıları server-side kalmalı.
- `GEMINI_API_KEY` server-only kalmalı.
- Chat mesajlarını sadece authenticated ve owner-safe akışlarla persist et.
- Provider'a excessive history gönderme.
- Raw provider error'larını client'a sızdırma.
- Prompt'ları maintainable tut.
- Gerçek ve doğrulanmış backend action yoksa AI task veya plan değiştirdiğini iddia etmemeli.
- Gelecekteki agentic actions kullanıcı onayı, backend validation, RLS ve ownership kontrolü gerektirir.
- `ai_logs` raw prompt, raw context, raw user message veya raw memory content tutmamalı.
- Sentry runtime exception monitoring içindir; `ai_logs` yerine kullanılmamalı.
- Sentry capture extra/context alanlarına raw prompt, current context, memory context, kullanıcı mesajı, memory content veya secret ekleme.

## Roadmap Disiplini

- Önce stabilite.
- Gelecek agentic feature'ları erken overbuild etme.
- Açıkça istenmedikçe Expo/native app, monorepo, finance, health, marketplace, discount, subscription veya complex automation ekleme.
- Directional roadmap fikirlerini kullanıcı review'u olmadan implementation'a çevirme.
- Scope belirsizse en küçük faydalı MVP adımını seç.

## Düzenleme Sonrası Özet Formatı

Final yanıtta şunları yaz:

1. Değişen dosyalar.
2. Ne değişti.
3. Davranış etkisi.
4. Çalıştırılan doğrulama ve sonucu.
5. Bilinmeyenler veya takip riskleri.
6. Önerilen sonraki adım.
