# Roadmap

Bu dosya phase yönü için source of truth'tur. Güncel durum dump'ı `CURRENT_STATUS.md`, gelecek ürün backlog'u `FUTURE_PRODUCT_AREAS.md` içinde tutulur.

## Güncel Faz

Aktif çalışma yönü ve public beta öncesi blocker'lar `CURRENT_STATUS.md` içinde tutulur. Bu dosya sadece phase tanımlarını ve phase'ler arası ürün yönünü açıklar.

## Phase 1: MVP Stabilization

Amaç:

> Kullanıcının günlük kullanabileceği güvenilir küçük ürünü sağlamlaştır.

Odak:

- Auth flow'ları.
- Dashboard route protection.
- Task CRUD.
- Task completion/progress.
- AI chat persistence.
- Explicit memory flow.
- AI observability ve Sentry monitoring.
- Responsive Today ve Plan ekranları.

Exit kriteri:

- Public beta blocker'ları `CURRENT_STATUS.md` içinde kapatılmış olmalı.
- `npm.cmd run lint` ve `npm.cmd run build` geçmeli.
- Kritik auth/task/AI flow'ları smoke test edilmeli.

## Phase 2: Product Polish

Amaç:

> Mevcut MVP'nin net, premium ve faydalı hissetmesini sağla.

Bu phase'in görsel/product kısmı designer-owned veya engineering ile paralel ilerleyebilir.

Engineering tarafında yapılabilecek küçük işler:

- Today empty/loading/error state'leri.
- Task modal ergonomisi.
- Plan selected-day clarity.
- Mobile floating nav collision safety.
- Reports/Streak/Suggestions copy doğruluğu.
- Rank asset/fallback kararının netleşmesi.

Kural:

- Business logic, AI veya backend tasklarında ilgisiz UI polish yapılmaz.
- Büyük redesign açıkça istenmedikçe scope'a alınmaz.

## Phase 3: AI Assistant Improvements

Amaç:

> Assistant'ı generic chatbot değil, pratik günlük companion haline getirmek.

Odak:

- Context-aware chat kalitesi.
- Explicit Memory v1 güvenliği.
- `ai_logs` ile minimal ve güvenli observability.
- Sentry ile runtime exception takibi.
- Playwright/manual senaryo QA.
- Read-only insight davranışları.
- Tool calling planını küçük ve kontrollü şekilde hazırlamak.

Kural:

- AI kullanıcı onayı, backend validation, RLS ve ownership kontrolü olmadan data mutation yapmaz.
- Tool calling detayları `AI_TOOL_CALLING_PLAN.md` içinde tutulur.

## Phase 4: Agentic Life Assistant

Amaç:

> LumiMate'i üretkenlik dashboard'undan daha derin bir yaşam yönetimi asistanına evriltmek.

Bu phase immediate MVP işi değildir.

Olası alanlar:

- Native mobile.
- Daily planning.
- Habit/goal intelligence.
- Proactive assistant.
- Finance/health integrations.
- Partner rewards.

Detay backlog `FUTURE_PRODUCT_AREAS.md` içinde tutulur.

## Şimdi Değil

Açıkça istenmedikçe şu an yapılmaz:

- Expo/React Native/Capacitor kurulumu.
- Monorepo kurulumu.
- Payment/subscription.
- Finance veya health integration.
- Marketplace/reward sistemi.
- Complex automation.
- Kullanıcı onayı olmadan data mutate eden AI action.
- Büyük visual redesign.
