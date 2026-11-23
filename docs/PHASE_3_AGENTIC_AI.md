# Phase 3 Agentic AI

Son güncelleme: 2026-11-23

Bu dosya AI assistant yönünü özetler. Araç çağırma `AI_TOOL_CALLING_PLAN.md`, Google Takvim `GOOGLE_CALENDAR_INTEGRATION.md`, log kapsamı `AI_OBSERVABILITY.md` içindedir.

## Amaç

LumiMate AI, generic chatbot değil; kullanıcının gününü sadeleştiren, context-aware ve güvenli bir günlük companion olmalıdır.

İlk hedef full autonomous agent değildir. Sıra:

1. Context-aware chat.
2. Explicit Memory v1 (2026-11-18'de yerini tek bellek belgesi aldı: Lumi sohbette sormadan not alır).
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
- Bellek kullanıcı başına tek belgedir; Lumi kayda değer bir şey duyunca `update_memory` aracıyla sormadan yazar, sohbette "Bellek güncellendi" kartı çıkar (2026-11-18; `AI_TOOL_CALLING_PLAN.md` > Bellek).
- Settings içinde AI ve Bellek yönetimi (bellek aç/kapa, belge düzenleme, sürüm geçmişi) ile Google Takvim bağlantısı (Ayarlar > AI > Bağlantılar) vardır.
- `ai_logs` ve Sentry ayrımı kuruludur.
- Playwright AI QA smoke vardır.
- Günlük AI kullanım limiti server-side uygulanır.
- Asistan araçlarla görev, beslenme ve Google Takvim verisini (birden çok Google hesabı; 2026-11-23) ve izin verilmiş hesapta Google Görevler'i okur ve değiştirir. Küçük işler hemen uygulanır ve geri alınabilir; silme, toplu taşıma, takvime ve Google Görevler'e her yazma onay kartı ister. Ayrıntı `AI_TOOL_CALLING_PLAN.md`.
- Hedef ve alışkanlık araçları yoktur; tekrar kuralı kuran araç yoktur.

## Context Kuralları

- Context raw DB dump değildir; karar sinyalidir.
- Gereksiz kolonlar modele gönderilmez.
- Gerçek kimlik (görev/kayıt UUID'si, takvim ve etkinlik kimliği) modele verilmez; kayıtlar tur içi takma adlarla anılır (`t1`, `m1`, `e1`; `lib/ai/tools/refs.ts`). Auth metadata ve private alanlar modele verilmez.
- Context İstanbul saatiyle `clock`, bugünün görevlerini takma adla (`today.tasks`), takvim özelliği açıkken Google hesaplarını (bağlı değilse kısa not; bağlıysa takma ad, e-posta, varsayılan mı, yenilenmeli mi, Görevler izni) ve sohbetin son eylemlerinin güncel durumunu (`ACTION_LEDGER`) taşır. Hesap e-postaları kullanıcı kararıyla modele gider (2026-11-23).
- Context builder hatası route'u tamamen düşürmemeli.
- Conversation history sınırsız gönderilmez.
- Habit/goal schema var diye görünür flow varmış gibi davranılmaz.
- Takvim metni güvenilmeyen harici içeriktir; temizlenmiş ve işaretli gider, okunduğu turda ve okunduğu cevap sohbet geçmişi penceresinde (son 10 mesaj) kaldıkça bütün yazmalar onaya düşer (zincir yok).

## Memory Kuralları

Kanonik kurallar `DECISIONS.md` > AI > 2026-11-18 bellek belgesi ve `AI_TOOL_CALLING_PLAN.md` > Bellek'tedir. Özet:

- Bellek kullanıcı başına tek Markdown belgedir; Ayarlar'daki genel anahtarla kapatılabilir (kapalıyken modele gitmez, yazılmaz).
- Lumi kalıcı ve işe yarayacak bilgiyi sormadan yazar; her değişiklik sohbette kartla görünür ve 24 saat geri alınabilir. Açık hatırla/unut komutları aynı yoldan geçer.
- Her ekleme kullanıcının kendi sözüne dayanmalıdır (kanıt alıntısı sunucuda aranır). Sır ve kimlik verisi yazılmaz; dış içerik okunan turda otomatik yazma yoktur.
- Belge modele veri olarak gider, raw row/id/user_id/timestamp içermez. Memory user-owned ve RLS korumalıdır.
- Sınırlar: yumuşak 4000, sert 6000 karakter; son 30 sürüm; günde 30 revizyon. Bellek yazımı günlük AI kotası tüketmez.

## Observability Kuralları

- `ai_logs` product-level AI sinyali içindir.
- Sentry runtime exception içindir.
- Raw prompt, raw context, raw user message, raw memory content, araç argümanı/sonucu, takvim metni ve secret loglanmaz.
- Prompt version değişirse `TODAY_ASSISTANT_PROMPT_VERSION` güncellenir (2026-11-11: `today-assistant-v4.0`; güncel: `today-assistant-v6`, `AI_OBSERVABILITY.md`).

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
- Sohbette kendiliğinden bellek yazımı: kalıcı tercih yazılır, tek seferlik iş ve geçici ruh hali yazılmaz; takvim okunan turda yazılmaz.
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
