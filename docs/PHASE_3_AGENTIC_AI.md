# Phase 3 Agentic AI

Son güncelleme: 2026-11-11

Bu dosya AI assistant yönünü özetler. Araç çağırma `AI_TOOL_CALLING_PLAN.md`, Google Takvim `GOOGLE_CALENDAR_INTEGRATION.md`, log kapsamı `AI_OBSERVABILITY.md` içindedir.

## Amaç

LumiMate AI, generic chatbot değil; kullanıcının gününü sadeleştiren, context-aware ve güvenli bir günlük companion olmalıdır.

İlk hedef full autonomous agent değildir. Sıra:

1. Context-aware chat.
2. Explicit Memory v1.
3. Güvenli observability.
4. Read-only insight.
5. Confirmation-based tool calling: 2026-11-11'de kodda tamamlandı (`feat/agentik-asistan`; PR açılmadı, hosted'a uygulanmadı, gerçek model ve gerçek Google ile denenmedi; `CURRENT_STATUS.md`).

## Mevcut Durum

- AI route `apps/web/app/api/ai/chat/route.ts` içindedir.
- Provider Anthropic Claude API'dir (resmi `@anthropic-ai/sdk`; chat modeli `ANTHROPIC_MODEL`, varsayılan `claude-haiku-5-5`).
- Chat auth gerektirir.
- Thread/message persistence vardır.
- Sohbet Asistan sekmesindedir (`/dashboard/companion`, 2026-10-22'de Bugün'den taşındı); birden fazla thread ve geçmiş seçimi destekler.
- Thread title ilk kullanıcı mesajından deterministic türetilir.
- Explicit Memory v1 uygulanmıştır; implicit extraction yoktur.
- Settings içinde AI ve Bellek yönetimi ile Google Takvim bağlantısı (Ayarlar > AI > Bağlantılar) vardır.
- `ai_logs` ve Sentry ayrımı kuruludur.
- Playwright AI QA smoke vardır.
- Günlük AI kullanım limiti server-side uygulanır.
- Asistan araçlarla görev, beslenme ve Google Takvim verisini okur ve değiştirir. Küçük işler hemen uygulanır ve geri alınabilir; silme, toplu taşıma ve takvime her yazma onay kartı ister. Ayrıntı `AI_TOOL_CALLING_PLAN.md`.
- Hedef ve alışkanlık araçları yoktur; tekrar kuralı kuran araç yoktur.

## Context Kuralları

- Context raw DB dump değildir; karar sinyalidir.
- Gereksiz kolonlar modele gönderilmez.
- Gerçek kimlik (görev/kayıt UUID'si, takvim ve etkinlik kimliği) modele verilmez; kayıtlar tur içi takma adlarla anılır (`t1`, `m1`, `e1`; `lib/ai/tools/refs.ts`). Auth metadata ve private alanlar modele verilmez.
- Context İstanbul saatiyle `clock`, bugünün görevlerini takma adla (`today.tasks`), takvim bağlı değilse ya da yenilenmeliyse kısa notu ve sohbetin son eylemlerinin güncel durumunu (`ACTION_LEDGER`) taşır.
- Context builder hatası route'u tamamen düşürmemeli.
- Conversation history sınırsız gönderilmez.
- Habit/goal schema var diye görünür flow varmış gibi davranılmaz.
- Takvim metni güvenilmeyen harici içeriktir; temizlenmiş ve işaretli gider, okunduğu turda ve okunduğu cevap sohbet geçmişi penceresinde (son 10 mesaj) kaldıkça bütün yazmalar onaya düşer (zincir yok).

## Memory Kuralları

- Memory extraction varsayılan kapalıdır.
- Açık hatırla komutu memory oluşturabilir.
- Açık unut komutu matching memory'yi soft delete edebilir.
- Belirsiz veya hassas memory komutlarında DB write yapılmaz.
- Memory user-owned ve RLS korumalıdır.
- Memory context raw row/id/user_id/timestamp içermez.
- Aktif memory limiti kullanıcı başına 50'dir; soft-delete edilen kayıtlar limite dahil değildir.
- Explicit memory komutları AI sağlayıcısına gitmez ve günlük AI kotası tüketmez.

## Observability Kuralları

- `ai_logs` product-level AI sinyali içindir.
- Sentry runtime exception içindir.
- Raw prompt, raw context, raw user message, raw memory content, araç argümanı/sonucu, takvim metni ve secret loglanmaz.
- Prompt version değişirse `TODAY_ASSISTANT_PROMPT_VERSION` güncellenir (2026-11-11: `today-assistant-v4.0`; güncel: `today-assistant-v4.2`, `AI_OBSERVABILITY.md`).

## Evaluation

Başarılı AI cevap:

- Bugünkü görevleri doğru referans alır.
- Olmayan veri uydurmaz.
- Bir işi yaptığını yalnız araç sonucu `applied` ise söyler; onay bekleyen işi yapılmış gibi anlatmaz.
- Değiştiren aracı yalnız kullanıcı açıkça istediğinde çağırır; belirsizse önce sorar.
- Kısa, uygulanabilir ve LumiMate AI tonunda kalır.
- Context eksikse güvenli fallback verir.

Public beta öncesi tekrar bakılacak senaryolar:

- Boş gün.
- Yoğun gün.
- Tüm görevler tamamlanmış gün.
- Düşük streak.
- Explicit remember/forget.
- Belirsiz forget.
- AI limit `429`.
- Observability leak guard.
- Görev ekle → kart → geri al; silme onaysız veriyi değiştirmez (`AI_QA_PLAYWRIGHT.md`).
- Takvim etkinliğindeki yönerge taklidi bir yazmayı onaysız tetiklemez.
- Direct DB insert ile `ai_messages` history kirliliği cost doğurmaz; `system/tool` role DB tarafında kapalıdır, ancak mevcut SSR authenticated client mimarisinde `assistant` metadata insert'i route'tan DB seviyesinde ayrılamadığı için accepted limitation olarak izlenir. Eylem durumu bu yüzden `ai_messages` metadata'sında değil, yalnız RPC ile yazılabilen `ai_tool_calls`'tadır.

## Kapsam Dışı

- Full autonomous agent.
- Kullanıcı istemeden DB mutation; silme, toplu değişiklik ve takvim yazmasının onaysız yapılması.
- Email/finance/health action; takvimde davet ya da e-posta gönderme (takvim okuma ve onaylı yazma 2026-11-11'de kapsama alındı).
- Hedef ve alışkanlık araçları.
- Multi-agent ağır sistem.
- Erken RAG/vector DB.
- LangGraph/LlamaIndex gibi erken framework bağımlılığı; hazır entegrasyon katmanı (araçlar kendi kodumuzdur).
