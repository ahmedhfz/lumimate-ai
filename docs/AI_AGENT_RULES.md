# AI Agent Kuralları

Bu kurallar Codex, Cursor, Claude Code ve bu repoda çalışan diğer AI coding agent'ları için geçerlidir.

## Çalışma Modu

- Düzenleme yapmadan önce gerçek repo durumunu incele.
- Küçük ve odaklı değişiklikler yap.
- Mevcut çalışan davranışı koru.
- Açıkça istenmedikçe broad refactor yapma.
- Kullanıcı açıkça onaylamadıkça package install etme.
- Görev documentation-only ise application code değiştirme.
- Destructive komut çalıştırma.
- Kullanıcı değişikliklerini revert etme.
- Commit, push ve PR işlerinde `docs/GIT_PUBLISH_RULES.md` kurallarını uygula.

## Düzenleme Öncesi Checklist

İlgili dosyaları önce kontrol et:

- `package.json`
- `app/`
- `components/`
- `lib/`
- `supabase/migrations/`
- `.env.local.example`
- `tailwind.config.ts`
- `app/globals.css`
- `docs/`
- `.vercel/repo.json` varsa Vercel project linkini sadece doğrulama bağlamında kontrol et; secret veya env değeri gibi dokümante etme.

Supabase ile ilgili işlerde:

- Migration'ları ve mevcut data-access kodunu kontrol et.
- RLS'e saygı göster.
- Hosted DB state'i local migration dosyalarıyla aynı varsayma.
- Hosted doğrulama gerekiyorsa MCP/Supabase araçlarını tercih et.
- SMTP/Resend gibi Supabase Auth dashboard ayarlarını repo package/env varlığıyla karıştırma; e-posta teslimini canlı smoke test ile doğrula.
- Supabase advisor uyarılarını güvenlik/performance risk listesine ekle, ancak düşük trafikli unused index uyarılarını acele silme.

Vercel ile ilgili işlerde:

- Vercel MCP veya CLI erişimi varsa project/env/deployment bilgisini canlı doğrula.
- CLI/MCP yoksa `.vercel/repo.json`, public domain response header'ları ve DNS ile sınırlı doğrulama yap.
- `vercel.json` olmaması tek başına problem değildir; Next.js projelerinde Vercel auto-detect kullanılabilir.
- Vercel env değerlerini dokümante ederken sadece key ve scope yaz; secret veya public token değerlerini çıktı/markdown içine alma.
- Preview env'lerinin branch-scoped olabileceğini kontrol et; yeni branch için env kapsamı eksik kalabilir.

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
- Yeni veya değişen dosyalarda önemli işlev bloklarına kısa Türkçe yorum ekle; her satırı açıklama.
- Mevcut yorumları gereksiz yere yeniden yazma veya silme.
- Yorumlar kodun ne yaptığını tekrar etmek yerine neden o sınırın/akışın gerektiğini açıklamalı.
- Basit component, type-only dosya, config veya kendini açıklayan helper'lara sırf yorum olsun diye yorum ekleme.

Her kod değişikliği sonrası zorunlu doğrulama:

```powershell
npm.cmd run lint
npm.cmd run build
```

Interaction'lı test, browser QA ve E2E:

- Chrome eklentisi, Browser, Playwright, `npm.cmd run test:e2e` veya benzeri interaction'lı test araçları kullanıcı açıkça "test yap", "doğrula" veya eşdeğer bir talimat vermedikçe çalıştırılmaz.
- Kod değişikliği yapılsa bile varsayılan doğrulama sadece lint ve build'dir; test istenmediyse interaction'lı test çalıştırma.

Sadece dokümantasyon değişikliğinde:

```powershell
git diff --check
```

## UI Kuralları

- Sakin, premium, light-first lilac/purple yönünü koru.
- UI'ı generic, kalabalık veya gereksiz dark hale getirme.
- Çok fazla pasif açıklama metni ekleme.
- İlgisiz ekranları redesign etme.
- Today ekranını odaklı tut.
- AI destekleyici olmalı, her yerde görsel olarak baskın olmamalı.
- Açıkça istenmedikçe mevcut desktop sidebar ve mobile floating nav davranışına saygı göster.
- Uygunsa `Card`, `Button`, `Progress` gibi mevcut UI primitive'lerini kullan.
- Web UI ileride native UI'dan ayrı yeniden yazılabilir; bu yüzden component içine domain calculation veya data mapping gömme.

## Database Kuralları

- Supabase RLS'e saygı göster.
- RLS bypass'ı convenience fix olarak kullanma.
- XP, rank veya streak etkileyen task/progress mutation'larını atomic RPC akışında tut.
- Eski migration'ları rahatça düzenleme.
- Service role credential expose etme.
- RLS olmadan user-data tablosu ekleme.
- Database function değiştiriyorsan RPC permission'larını doğrula.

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
- Gelecekteki agentic actions kullanıcı onayı ve backend validation gerektirir.
- `ai_logs` raw prompt, raw context, raw user message veya raw memory content tutmamalı.
- Sentry runtime exception monitoring içindir; `ai_logs` yerine kullanılmamalı.
- Sentry capture extra/context alanlarına raw prompt, `CURRENT_USER_CONTEXT`, `USER_MEMORY_CONTEXT`, kullanıcı mesajı, memory content veya secret ekleme.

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
