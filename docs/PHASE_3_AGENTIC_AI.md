# Phase 3 Agentic AI

Bu dosya Phase 3 AI amacı, mevcut durum, context engineering, memory, observability ve evaluation prensipleri için source of truth'tur. Tool calling detayları `AI_TOOL_CALLING_PLAN.md` içinde tutulur.

## Amaç

Phase 3'ün amacı LumiMate'i generic chatbotlu productivity app olmaktan çıkarıp context-aware, memory destekli ve güvenli şekilde aksiyon hazırlayabilen kişisel AI asistana dönüştürmektir.

İlk hedef full autonomous agent değildir. Sıra:

1. Sağlam context engineering.
2. Kontrollü explicit memory layer.
3. Güvenli observability.
4. Read-only insight agent.
5. Confirmation-based controlled tool calling.

## Mevcut AI Durumu

- AI route `app/api/ai/chat/route.ts` içindedir.
- Provider Gemini REST API'dir.
- Chat auth gerektirir.
- Kullanıcı ve assistant mesajları `ai_threads` ve `ai_messages` tablolarında persist edilir.
- Today chat artık tek-gün tek-sohbet varsayımıyla sınırlı değildir; kullanıcı açılır/kapanır gün gruplu geçmiş panelinden geçmiş thread'leri seçebilir ve aynı gün içinde birden fazla sohbet thread'i açabilir.
- Konu başlıkları ek provider çağrısı olmadan ilk kullanıcı mesajından deterministic olarak türetilir.
- `buildUserAIContext` today, weeklyTrend, habits, goals, gamification, behavioralSignals ve contextMeta üretir.
- Explicit Memory v1 uygulanmıştır; otomatik implicit memory extraction yapılmaz.
- `user_memories` tablosu RLS korumalıdır ve soft delete kullanır.
- `buildUserMemoryContext` aktif memory kayıtlarını compact context olarak üretir.
- Settings içindeki `AI ve Bellek` paneli manuel kişiselleştirme notu ekleme ve aktif memory soft delete yönetimi sağlar.
- `ai_logs` tablosu AI route observability için kullanılır.
- Sentry runtime exception monitoring kuruludur; `ai_logs` yerine geçmez.
- Playwright AI QA smoke testleri chat, memory ve observability davranışını kapsar.
- Mevcut AI task veya plan mutate etmez.

## Kapsam Dışı

Phase 3 içinde şu an yapılmayacaklar:

- Tam otonom agent.
- Kullanıcı onayı olmadan DB'de kritik değişiklik.
- Finans/sağlık entegrasyonları.
- Calendar/email entegrasyonları.
- Multi-agent ağır sistem.
- LangGraph/LlamaIndex gibi erken framework kullanımı.
- Erken RAG/vector DB mimarisi.

## Context Engineering

LumiMate context'i raw DB dump değil, karar sinyali olmalıdır.

Context türleri:

- User profile context.
- Today/task context.
- Weekly trend.
- Habit/goal sinyalleri.
- Gamification context.
- Behavioral signals.
- Kısa conversation history.
- Explicit memory context.

Kurallar:

- Gereksiz kolonlar modele gönderilmez.
- Internal id, auth metadata ve private DB alanları gereksiz yere modele verilmez.
- Context builder hata aldığında route tamamen patlamaz; fallback ile cevap döner.
- Context kısa, okunabilir ve debug edilebilir kalır.
- Conversation history sınırsız gönderilmez.
- Habit/goal schema var diye user-facing flow varmış gibi davranılmaz.

## Memory Prensipleri

Memory layer kullanıcı güvenini öncelemelidir.

- Memory extraction varsayılan kapalıdır.
- Net "bunu hatırla" benzeri komutlar memory oluşturabilir.
- Net forget komutları matching memory'yi soft delete edebilir.
- Belirsiz veya hassas memory komutlarında DB write yapılmaz.
- Memory kayıtları user-owned ve RLS korumalıdır.
- Memory context'e raw row, id, user_id veya timestamp gönderilmez.
- Settings içindeki manuel memory yönetimi aynı `user_memories` tablosunu kullanır.

## Observability Prensipleri

`ai_logs` ürün içi AI observability içindir:

- route_type
- prompt_version
- token metadata
- latency
- success/error
- memory/context sinyalleri

Loglarda tutulmayanlar:

- Raw prompt.
- Raw context.
- Kullanıcı mesajı.
- Raw memory content.
- Secret veya token.
- Raw provider payload.

Sentry ayrımı:

- Sentry runtime exception monitoring içindir.
- Sentry `ai_logs` yerine geçmez.
- Sentry'ye raw prompt/context/message/memory gönderilmez.

Detay için `AI_OBSERVABILITY.md` ve `SENTRY_MONITORING.md` okunur.

## Evaluation Kriterleri

Context-aware chat başarılı sayılırsa:

- Bugünkü görevleri doğru referans alır.
- Olmayan görev uydurmaz.
- Streak/rank bilgisini yanlış söylemez.
- Generic motivasyon yerine kişisel ve uygulanabilir öneri verir.
- Context eksikse sistem çökmez.
- Cevap kısa ve LumiMate tonuna uygun kalır.
- Data mutation yaptığını iddia etmez.

Manuel/Playwright senaryoları:

- Boş gün.
- Yoğun gün.
- Tüm görevler tamamlanmış gün.
- Düşük streak.
- Explicit remember.
- Explicit forget.
- Belirsiz forget.
- AI observability sızıntı guard'ı.

## Uygulama Sırası

Tamamlanan ana adımlar:

1. Context-aware chat.
2. Playwright AI QA smoke altyapısı.
3. Explicit Memory v1.
4. `ai_logs` observability MVP.
5. Sentry runtime exception monitoring.
6. Today chat açılır/kapanır geçmiş paneli, gün grupları, ilk mesajdan konu başlığı ve aynı gün çoklu sohbet desteği.

Sıradaki makul adımlar:

1. AI QA senaryolarını public beta öncesi tekrar çalıştır.
2. Read-only insight davranışlarını netleştir.
3. Tool calling için önce read-only/low-risk tasarım çıkar.
4. Confirmation modelini UI ve backend validation ile birlikte tasarla.

Tool calling başlamadan önce `AI_TOOL_CALLING_PLAN.md` okunmalı.
