# Agent Çalışma Rehberi

Bu dosya Codex, Cursor, Claude Code ve bu repoda çalışan diğer agent'lar için ana giriş noktasıdır.

## Temel Kural

- Türkçe yaz.
- Önce mevcut repo durumunu oku, sonra değişiklik yap.
- En küçük doğru çözümü seç; gereksiz refactor, dependency veya UI polish ekleme.
- Documentation-only görevlerde application code, migration, package, env veya runtime dosyalarına dokunma.
- Secret, token, service role key veya private env değerlerini asla yazma.
- Windows ortamında repo komutları için `npm.cmd` kullan.
- Commit, push veya PR sadece kullanıcı açıkça isterse yapılır.
- MCP, connector veya CLI tarafında reauthentication/token/OAuth/device-login blokajı varsa işi varsayımla sürdürme. Tool'a bağlı işi durdur, hangi bağlantının yenilenmesi gerektiğini ve kullanıcıdan beklenen adımı net yaz; kullanıcı bağlantıyı yenilediğini söyleyince devam et.

## Mission Mode

- Büyük veya çok aşamalı görevlerde `docs/AGENT_MISSIONS.md` içindeki ilgili mission okunur.
- Mission mode'da agent tek promptla tüm phase'i bitirmeye çalışır; routine validation için tekrar tekrar kullanıcıya dönmez.
- Sadece blocker, scope belirsizliği, yetki/auth blokajı veya destructive/final aksiyon ihtiyacı varsa durur.
- Destructive DB işlemi, production deploy, merge, plan/billing değişikliği ve secret/env değişikliği açık izin gerektirir.
- Kullanıcı commit/push/PR izni verdiyse mission sonunda `docs/GIT_PUBLISH_RULES.md` kurallarıyla publish yapılabilir.

## Her Task Öncesi Oku

Her işten önce mutlaka:

1. `docs/CURRENT_STATUS.md`
2. `docs/DECISIONS.md`
3. `docs/DOCS_INDEX.md`

Sonra göreve göre aşağıdaki dosyaları seç:

| Görev tipi | Okunacak dosyalar |
| --- | --- |
| Ürün bağlamı, scope, MVP yönü | `docs/PROJECT_CONTEXT.md`, `docs/ROADMAP.md`, `docs/FUTURE_PRODUCT_AREAS.md` |
| Mimari, route, data flow, auth, database | `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` |
| AI chat, context, memory, observability | `docs/PHASE_3_AGENTIC_AI.md`, `docs/AI_OBSERVABILITY.md`, `docs/AI_QA_PLAYWRIGHT.md` |
| AI tool calling veya data mutation planı | `docs/AI_TOOL_CALLING_PLAN.md`, `docs/PHASE_3_AGENTIC_AI.md`, `docs/DECISIONS.md` |
| Supabase, RLS, migration, hosted state | `docs/ARCHITECTURE.md`, `docs/ENVIRONMENT_STATUS.md`, `docs/DECISIONS.md` |
| UI, responsive, design guardrail | `docs/DESIGN_SYSTEM.md`, `docs/PROJECT_CONTEXT.md` |
| Sentry, runtime monitoring | `docs/SENTRY_MONITORING.md`, `docs/ENVIRONMENT_STATUS.md` |
| Playwright, AI QA, E2E smoke | `docs/AI_QA_PLAYWRIGHT.md`, `docs/AI_OBSERVABILITY.md` |
| Commit, push, PR | `docs/GIT_PUBLISH_RULES.md`, `docs/CURRENT_STATUS.md`, `docs/DECISIONS.md` |

## Güncel Durum Kuralı

Aktif ürün ve engineering yönü bu dosyada tutulmaz. Güncel durum için `docs/CURRENT_STATUS.md`, phase yönü için `docs/ROADMAP.md`, gelecek backlog alanları için `docs/FUTURE_PRODUCT_AREAS.md` okunur.

## Docs Güncelleme Disiplini

Bir task sonunda davranış, mimari, risk, phase yönü veya karar değiştiyse ilgili markdown dosyası güncellenmelidir.

Commit istenirse commit atmadan önce şunları kontrol et:

- `docs/CURRENT_STATUS.md`
- `docs/DECISIONS.md`
- İlgili domain dosyası
- `docs/ROADMAP.md`

Kod değişikliği docs ile çelişiyorsa önce docs'u güncelle veya final raporda çelişkiyi açıkça belirt.

Documentation-only değişikliklerde doğrulama:

```powershell
git diff --check
```
