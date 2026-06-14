# Roadmap

Bu dosya faz yönünü tutar. Güncel release durumu `CURRENT_STATUS.md`, backlog alanları `FUTURE_PRODUCT_AREAS.md` içindedir.

## Şu Anki Odak

Public beta release gate:

1. M8 mobile manual/device smoke'u tamamla.
2. Hosted Supabase task ownership/RPC smoke'u mobile M8 yüzeyi için tekrar doğrula.
3. Dependency cleanup için ayrı branch aç.
4. Supabase Pro plana geçildikten sonra leaked password protection ayarını Dashboard'dan aç ve auth smoke ile doğrula.

## Phase 1: MVP Stabilization

Amaç: Günlük kullanılabilir küçük ürünü güvenilir hale getirmek.

Kapsam:

- Auth flow'ları.
- Dashboard protection.
- Task CRUD/completion/progress.
- AI chat persistence.
- Explicit memory.
- AI observability.
- Sentry monitoring.
- Public beta cost/security guard'ları.

Exit:

- Lint/build/E2E geçmeli.
- Critical public beta blocker kalmamalı; Pro plan gerektiren Supabase leaked password protection kabul edilmiş platform/plan limiti olarak takip edilmeli.
- Auth/task/AI smoke tamamlandı.

## Phase 2: Product Polish

Amaç: Mevcut MVP'nin daha net ve kaliteli hissettirmesi.

Uygun küçük işler:

- Empty/loading/error state'leri.
- Task modal ergonomisi.
- Plan selected-day clarity.
- Mobile nav collision safety.
- Reports/Streak/Suggestions copy netliği.

Kural:

- Backend/AI/security işlerinde ilgisiz UI polish yapılmaz.
- Büyük redesign açıkça istenmedikçe başlamaz.

## Phase 3: AI Assistant Improvements

Amaç: Assistant'ı generic chatbot değil, pratik günlük companion yapmak.

Kapsam:

- Context-aware cevap kalitesi.
- Explicit Memory v1 güvenliği.
- `ai_logs` ve Sentry ayrımı.
- AI cost guard.
- Read-only insight davranışları.
- Tool calling planı.

Kural:

- Kullanıcı onayı, backend validation, RLS ve ownership kontrolü olmadan AI data mutation yapmaz.
- Tool calling detayları `AI_TOOL_CALLING_PLAN.md` içinde kalır.

## Phase 4: Agentic Life Assistant

Immediate MVP işi değildir.

Olası alanlar:

- Native mobile.
- Mobile SecureStore / Keychain / Keystore token storage hardening.
- Daily planning.
- Habit/goal intelligence.
- Proactive assistant.
- Finance/health integrations.
- Partner rewards.

## Şimdi Değil

- Clerk migration.
- Mobile auth/API/deep link/design entegrasyonunu tek PR'da karıştırmak.
- Payment/subscription.
- Finance/health integration.
- Marketplace/reward sistemi.
- Complex automation.
- Büyük visual redesign.
- Kullanıcı onayı olmadan data mutate eden AI action.
