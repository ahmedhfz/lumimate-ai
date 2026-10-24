# Phase 3 Agentic AI

Bu dosya AI assistant yönünü özetler. Tool calling detayları `AI_TOOL_CALLING_PLAN.md`, log kapsamı `AI_OBSERVABILITY.md` içindedir.

## Amaç

LumiMate AI, generic chatbot değil; kullanıcının gününü sadeleştiren, context-aware ve güvenli bir günlük companion olmalıdır.

İlk hedef full autonomous agent değildir. Sıra:

1. Context-aware chat.
2. Explicit Memory v1.
3. Güvenli observability.
4. Read-only insight.
5. Confirmation-based tool calling.

## Mevcut Durum

- AI route `apps/web/app/api/ai/chat/route.ts` içindedir.
- Provider Anthropic Claude API'dir (resmi `@anthropic-ai/sdk`; chat modeli `ANTHROPIC_MODEL`, varsayılan `claude-sonnet-5-5`).
- Chat auth gerektirir.
- Thread/message persistence vardır.
- Sohbet Asistan sekmesindedir (`/dashboard/companion`, 2026-10-22'de Bugün'den taşındı); birden fazla thread ve geçmiş seçimi destekler.
- Thread title ilk kullanıcı mesajından deterministic türetilir.
- Explicit Memory v1 uygulanmıştır; implicit extraction yoktur.
- Settings içinde AI ve Bellek yönetimi vardır.
- `ai_logs` ve Sentry ayrımı kuruludur.
- Playwright AI QA smoke vardır.
- Günlük AI kullanım limiti server-side uygulanır.
- AI task veya plan mutate etmez.

## Context Kuralları

- Context raw DB dump değildir; karar sinyalidir.
- Gereksiz kolonlar modele gönderilmez.
- Internal id, auth metadata ve private alanlar modele verilmez.
- Context builder hatası route'u tamamen düşürmemeli.
- Conversation history sınırsız gönderilmez.
- Habit/goal schema var diye görünür flow varmış gibi davranılmaz.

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
- Raw prompt, raw context, raw user message, raw memory content ve secret loglanmaz.
- Prompt version değişirse `TODAY_ASSISTANT_PROMPT_VERSION` güncellenir.

## Evaluation

Başarılı AI cevap:

- Bugünkü görevleri doğru referans alır.
- Olmayan veri uydurmaz.
- Data mutation yaptığını iddia etmez.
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
- Direct DB insert ile `ai_messages` history kirliliği cost doğurmaz; `system/tool` role DB tarafında kapalıdır, ancak mevcut SSR authenticated client mimarisinde `assistant` metadata insert'i route'tan DB seviyesinde ayrılamadığı için accepted limitation olarak izlenir.

## Kapsam Dışı

- Full autonomous agent.
- Kullanıcı onayı olmadan DB mutation.
- Calendar/email/finance/health action.
- Multi-agent ağır sistem.
- Erken RAG/vector DB.
- LangGraph/LlamaIndex gibi erken framework bağımlılığı.
