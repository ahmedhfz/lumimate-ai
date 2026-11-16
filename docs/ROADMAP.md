# Roadmap

Bu dosya faz yönünü tutar. Güncel release durumu `CURRENT_STATUS.md`, backlog alanları `FUTURE_PRODUCT_AREAS.md` içindedir.

## Şu Anki Odak

Production hardening üç sıralı PR olarak aktif. Her PR yalnız önceki merge edildikten sonra güncel `main` üzerinden başlar.

Aktif repo işi:

1. Production guardrails, security ve CI PR'ı tamamlandı.
2. Data integrity ile web/mobile correctness PR'ını CI, preview, production migration ve hosted smoke ile tamamla.
3. AI write boundary ile retry-safe lifecycle PR'ını tamamla.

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
- Büyük redesign açıkça istenmedikçe başlamaz. 2026-10'da kullanıcı isteğiyle liquid glass web redesign'ı yapıldı (`DESIGN_SYSTEM.md`, `CURRENT_STATUS.md`); bu fazdaki polish işleri yeni tasarım sistemiyle yürür.

## Phase 3: AI Assistant Improvements

Amaç: Assistant'ı generic chatbot değil, pratik günlük companion yapmak.

Kapsam:

- Context-aware cevap kalitesi.
- Explicit Memory v1 güvenliği.
- `ai_logs` ve Sentry ayrımı.
- AI cost guard.
- Read-only insight davranışları.
- Araç çağırma: görev, beslenme ve Google Takvim araçları 2026-11-11'de kodda hazır (`feat/agentik-asistan`, yayında değil; `CURRENT_STATUS.md`). WhatsApp taslağı 2026-11-13'te kodda hazır (`feat/asistan-whatsapp-taslagi`; Lumi metni hazırlar, kullanıcı `wa.me` bağlantısıyla kendisi gönderir; gerçek modelle denenmedi). Sonraki adımlar: tekrar kuralı kuran araç, Notion/Todoist.

Kural:

- AI veriyi yalnız kullanıcı istediğinde, backend validation, RLS ve ownership kontrolüyle değiştirir; küçük işler geri alınabilir, silme/toplu değişiklik/takvim yazması onay kartı ister.
- Araç çağırma detayları `AI_TOOL_CALLING_PLAN.md` içinde kalır.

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
- Finance/health integration (beslenme takibi hariç; bkz. `DECISIONS.md`, `NUTRITION_PLAN.md`).
- Marketplace/reward sistemi.
- Complex automation.
- Yeni büyük visual redesign (2026-10 liquid glass redesign'ı yapıldı).
- Kullanıcı istemeden data mutate eden AI action; silme, toplu değişiklik ya da takvim yazmasının onaysız yapılması.
