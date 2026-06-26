# Roadmap

Bu dosya faz yönünü tutar. Güncel release durumu `CURRENT_STATUS.md`, backlog alanları `FUTURE_PRODUCT_AREAS.md` içindedir.

## Şu Anki Odak

Release/M8 remote hardening phase main üzerinde kapandı. Yeni feature phase'i temiz branch/worktree üzerinden başlayabilir.

Aktif repo işi:

1. Yeni feature scope'unu netleştir.
2. AI read-only insights implementation planlanacaksa `AI_READ_ONLY_INSIGHTS_PLAN.md` contract'ını takip et.
3. Kalan dependency audit moderate bulguları Expo/RN major upgrade gerektirdiği için future hardening branch'inde ele al.

External/manual checklist:

- Android cihaz/emulator ile M8 mobile manual/device smoke'u tamamla.
- İkinci test kullanıcısıyla mobile task cross-user ownership negatif testini tamamla.
- Production auto-deploy sonrası route smoke'u tekrar doğrula.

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
- Critical public beta blocker kalmamalı.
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
