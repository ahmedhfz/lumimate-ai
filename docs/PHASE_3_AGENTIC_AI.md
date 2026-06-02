# Phase 3 Agentic AI Mimarisi

Bu doküman LumiMate Phase 3 boyunca agentic AI, context engineering, memory, tool calling, logging ve safety kararları için referans alınır. Amaç kod yazmak değil; ileride yapılacak küçük ve doğrulanabilir implementasyon adımlarını netleştirmektir.

## 1. Phase 3 Amacı

Phase 3'ün amacı LumiMate'i basit bir chatbotlu productivity app olmaktan çıkarıp context-aware, memory destekli ve kontrollü aksiyon alabilen kişisel AI asistana dönüştürmektir.

İlk hedef doğrudan full agent yapmak değildir. Sıra şu olmalıdır:

1. Sağlam context engineering.
2. Kontrollü user memory layer.
3. Read-only insight agent.
4. Confirmation-based controlled tool calling.

AI'nin amacı generic motivasyon cümleleri üretmek değil; kullanıcının görevleri, alışkanlıkları, hedefleri, streak/rank durumu, XP ilerlemesi ve geçmiş davranış sinyallerine göre kişisel, kısa ve uygulanabilir öneri üretmektir.

Mevcut durum:

- AI route `app/api/ai/chat/route.ts` içindedir.
- Provider Gemini REST API'dir.
- Chat auth gerektirir.
- Kullanıcı mesajları ve assistant cevapları `ai_threads` ve `ai_messages` tablolarında persist edilir.
- `buildUserAIContext` ile today, weeklyTrend, habits, goals, gamification, behavioralSignals ve contextMeta üretilir.
- Explicit Memory v1 uygulanmıştır; otomatik memory extraction yapılmaz.
- `user_memories` tablosu RLS korumalıdır ve soft delete kullanır.
- `buildUserMemoryContext` aktif memory kayıtlarını compact context olarak üretir.
- Settings içindeki `AI ve Bellek` paneli manuel kişiselleştirme notu ekleme ve aktif memory soft delete yönetimi sağlar.
- `ai_logs` tablosu AI route observability için kullanılır.
- Sentry runtime exception monitoring kuruludur; `ai_logs` yerine geçmez.
- Mevcut AI task veya plan mutate etmez; sadece öneri üretir.

## 2. Phase 3 Kapsamı

Bu phase içinde yapılacak ana işler:

- AI Context Engine.
- Context-aware chat.
- User memory layer.
- Read-only insight agent.
- Tool calling altyapısı.
- Confirmation-based task execution.
- AI action logs.
- AI evaluation checklist.
- Token/cost kontrollü context üretimi.

Bu kapsamda hedef, önce mevcut `/api/ai/chat` akışını daha iyi context ile güçlendirmek; daha sonra memory ve tool calling katmanlarını kontrollü şekilde eklemektir.

## 3. Phase 3 Dışında Kalanlar

Bu phase içinde yapılmayacaklar:

- Tam otonom agent.
- Kullanıcı onayı olmadan DB'de kritik değişiklik.
- Finans/sağlık entegrasyonları.
- Calendar/email entegrasyonları.
- Multi-agent karmaşık sistem.
- Ağır LangGraph/LlamaIndex mimarisi.
- Fazla erken RAG/vector DB kullanımı.

Bu konular ileride Phase 4+ için değerlendirilebilir. Phase 3'te önce custom, anlaşılır ve test edilebilir yapı kurulmalıdır.

## 4. Temel Mimari Prensipler

- Raw DB dump modele gönderilmez.
- LLM'e veri yığılmaz; karar vermesi için gerekli sinyaller verilir.
- Context merkezi bir builder üzerinden hazırlanır.
- AI doğrudan DB'ye erişmez; backend kontrollü veri verir.
- Tool calling whitelist üzerinden yapılır.
- Her tool input'u Zod ile validate edilir.
- Her AI action loglanır.
- Riskli işlemler kullanıcı onayı ister.
- Context eksikse sistem çökmez, fallback ile cevap verir.
- Token maliyeti ve latency takip edilebilir olmalıdır.
- Auth, RLS ve user ownership her adımda korunur.
- Service role credential client veya route seviyesinde gereksiz kullanılmaz.

Mevcut repo ile uyum:

- Supabase erişimi `lib/supabase/server.ts`, `lib/supabase/client.ts`, service katmanları ve API route içinde kalmalıdır.
- XP/rank/streak etkileyen task mutation'ları mevcut RPC yaklaşımıyla sürmelidir.
- Tool executor doğrudan tablo update'leri yerine mümkün olduğunca mevcut RPC ve service yapılarını kullanmalıdır.

## 5. Context Engineering Tasarımı

LumiMate context'i raw data değil, özetlenmiş karar sinyali olmalıdır.

Context türleri:

- User profile context: display name, timezone, locale, preference sinyalleri.
- Today context: bugünkü toplam/tamamlanan/açık görev sayısı, yoğunluk, kritik işler.
- Task context: açık görevler, öncelikler, deadline, tamamlanma ritmi.
- Habit context: aktif alışkanlıklar, zayıf alışkanlıklar, son log durumu.
- Goal context: aktif hedefler, deadline yaklaşan hedefler, hedefe bağlı görevler.
- Gamification context: XP, rank, current streak, best streak.
- Behavioral signals: completion trend, overload riski, öneri odağı.
- Conversation history context: son kısa konuşma geçmişi.
- Memory context: sadece cevaba katkı sağlayacak seçilmiş memory kayıtları.

Hedef dosya:

```txt
lib/ai/context-builder.ts
```

Ana fonksiyon:

```ts
buildUserAIContext({
  supabase,
  userId,
  date,
})
```

Beklenen output örneği:

```ts
{
  today: {
    totalTasks: number,
    completedTasks: number,
    pendingTasks: number,
    criticalPendingTasks: string[]
  },
  habits: {
    activeHabits: string[],
    weakHabits: string[]
  },
  goals: {
    activeGoals: string[],
    nearestDeadlines: string[]
  },
  gamification: {
    xp: number,
    rank: number,
    streak: number
  },
  behavioralSignals: {
    completionTrend: string,
    riskLevel: "low" | "medium" | "high",
    suggestionFocus: string
  }
}
```

Kurallar:

- Gereksiz kolonlar modele gönderilmemeli.
- `user_id`, internal ids, auth metadata ve private DB alanları modele gereksiz yere verilmemeli.
- İlk versiyonda context kısa, okunabilir ve debug edilebilir olmalı.
- Context builder hata aldığında route tamamen patlamamalı; eksik bölüm fallback ile boş veya sınırlı dönmeli.
- Context size ölçülebilmeli ve loglanabilmeli.
- Conversation history mevcut limit gibi kısa tutulmalı; eski mesajlar memory veya summary olmadan sınırsız gönderilmemeli.

İlk sürüm için öneri:

- Önce `profile`, `today`, `task`, `gamification` context'i çıkar.
- Habit/goal context schema'da var diye hemen ürün akışı varmış gibi davranma; görünür flow gelene kadar read-only ve boş-safe tasarla.
- Behavioral signals basit kurallarla başlasın: overload, low completion, empty day, completed day.

## 6. Memory Layer Tasarımı

İlk versiyon basit, kontrollü ve kullanıcı güvenliğini önceleyen bir memory yapısı olmalıdır.

Uygulanan tablo:

```txt
user_memories
- id
- user_id
- type
- content
- importance
- source
- created_at
- updated_at
- deleted_at
```

Memory tipleri:

- `preference`
- `behavior_pattern`
- `long_term_goal`
- `communication_style`
- `constraint`

Kurallar:

- Her kullanıcı mesajından otomatik memory çıkarma yapılmayacak.
- Basit ve kontrollü explicit trigger kullanılacak.
- "Bunu hatırla:" gibi net komutlar memory oluşturabilir.
- Net forget komutları matching memory'yi soft delete edebilir.
- Belirsiz veya hassas memory komutlarında DB write yapılmayacak.
- Hassas veriler dikkatli ele alınacak.
- Memory AI cevabına katkı sağlamıyorsa context'e eklenmeyecek.
- Memory kaydı user-owned olmalı ve RLS zorunlu olmalı.
- Memory extraction ayrı bir servis olarak düşünülmeli; chat route içine gömülmemeli.

Uygulanan dosyalar:

```txt
lib/ai/memory-builder.ts
lib/ai/memory-service.ts
app/api/ai/memories/route.ts
app/dashboard/settings/page.tsx
supabase/migrations/20260601204357_create_user_memories.sql
```

Notlar:

- Memory extraction varsayılan kapalıdır.
- İlk memory kayıtları explicit kullanıcı komutundan gelir.
- Manuel kişiselleştirme notları Settings `AI ve Bellek` panelinden aynı `user_memories` tablosuna eklenebilir.
- Context builder en fazla 8 active memory kaydını importance ve updated_at sırasıyla seçer.
- Raw DB row, id, user_id veya timestamp modele gönderilmez.

## 7. Tool Calling Tasarımı

İlk tool seti:

- `create_task`
- `update_task`
- `complete_task`
- `reschedule_task`
- `create_habit`
- `update_goal`
- `summarize_today`
- `plan_tomorrow`

Tool calling prensipleri:

- Model doğrudan DB yazmaz.
- Model structured tool call üretir.
- Backend tool input'unu validate eder.
- Backend user ownership check yapar.
- Risk seviyesine göre confirmation ister.
- Tool sonucu tekrar AI'ye veya UI'ye güvenli şekilde döner.
- Tool registry whitelist dışındaki hiçbir tool çalıştırılmaz.
- Tool executor auth'suz çalışmaz.
- Tool sonuçları kullanıcıya sade ve doğrulanmış bilgi olarak gösterilir.

Önerilen dosya yapısı:

```txt
lib/ai/tools/
  registry.ts
  schemas.ts
  task-tools.ts
  habit-tools.ts
  goal-tools.ts
  executor.ts
```

Mevcut repo ile uyum:

- `create_task`, `update_task`, `complete_task`, `reschedule_task` mevcut task RPC/service yaklaşımını kullanmalıdır.
- XP/rank/streak etkileyen mutation'lar frontend'e veya LLM'e yayılmamalıdır.
- Habit ve goal tool'ları schema hazır olsa bile user-facing flow netleşmeden sınırlı veya disabled kalabilir.
- `summarize_today` ve `plan_tomorrow` ilk etapta read-only çalışmalıdır.

Not:

- `package.json` içinde şu an Zod yoktur. Tool calling implementasyonu başladığında schema validation için Zod eklenmesi bilinçli ve küçük bir dependency kararı olarak ele alınmalıdır.

## 8. Confirmation ve Safety Kuralları

Risk seviyeleri:

Low risk:

- Read-only analiz.
- Günlük özet çıkarma.
- Öneri üretme.

Medium risk:

- Görev oluşturma.
- Görev güncelleme.
- Görev tarihini değiştirme.
- Alışkanlık oluşturma.

High risk:

- Görev silme.
- Hedef silme.
- Toplu değişiklik.
- Kullanıcı verisini kalıcı olarak değiştirme.
- İleride mail/calendar/finance/health aksiyonları.

Kurallar:

- Medium risk işlemler UI confirmation ile yapılmalı.
- High risk işlemler güçlü confirmation ister veya ilk phase'te devre dışı kalır.
- AI hiçbir zaman kullanıcı onayı olmadan kritik değişiklik yapmamalı.
- Belirsiz tarih/saat varsa AI soru sormalı.
- "Bunu sil" gibi referansı belirsiz komutlarda doğrudan işlem yapılmamalı.
- Kullanıcı onayı tool input'una bağlanmalı; onaydan sonra modelin parametreleri sessizce değiştirmesine izin verilmemeli.
- Confirmation copy sade olmalı: ne yapılacak, hangi kayıt etkilenecek, geri alınabilir mi.

## 9. Observability ve Logging

AI tarafında uygulanan log alanları:

```txt
ai_logs
- id
- user_id
- route
- route_type
- thread_id
- message_id
- model
- prompt_version
- input_tokens
- output_tokens
- total_tokens
- latency_ms
- success
- error_type
- error_message
- memory_count
- context_unavailable_count
- has_enough_signal
- created_at
```

Tool calls için:

```txt
ai_tool_calls
- id
- user_id
- tool_name
- input
- result
- status
- requires_confirmation
- confirmed_at
- created_at
```

Uygulanan kararlar:

- `ai_logs` için ayrı tablo eklenmiştir.
- Provider latency, model, success/error, token bilgisi ve context kalite sinyalleri tutulur.
- Memory command akışları Gemini'ye gitmeden ayrıca loglanır.
- `TODAY_ASSISTANT_PROMPT_VERSION = "today-assistant-v3.6"` loglanır.
- Tool calling başlamadan `ai_tool_calls` tablosu eklemek erken olabilir; registry/executor tasarımı netleşince migration yazılmalı.
- Loglarda secret, raw prompt içinde hassas veri, auth metadata veya gereksiz raw DB payload tutulmamalı.

Sentry ayrımı:

- Sentry runtime/frontend/API exception monitoring içindir.
- Sentry `ai_logs` yerine geçmez.
- Sentry'ye raw prompt, current context, memory context, kullanıcı mesajı, raw memory content veya secret gönderilmemelidir.

## 10. Evaluation Kriterleri

Context-aware chat başarılı sayılırsa:

- AI bugünkü görevleri doğru referans alıyor.
- AI olmayan görev uydurmuyor.
- AI streak/rank bilgisini yanlış söylemiyor.
- AI generic motivasyon cümlesi yerine kişisel öneri veriyor.
- Context eksikse sistem çökmeden cevap veriyor.
- Cevap kısa, uygulanabilir ve LumiMate tonuna uygun kalıyor.

Tool calling başarılı sayılırsa:

- Yanlış kullanıcı verisine erişmiyor.
- Belirsiz komutlarda soru soruyor.
- Confirmation gereken işlemde kullanıcı onayı istiyor.
- Tool call loglanıyor.
- Hata durumunda kullanıcıya sade mesaj dönüyor.
- Tool sonucu DB state ile tutarlı dönüyor.
- RLS veya ownership kontrolünü bypass etmiyor.

Manuel test senaryoları:

- Boş gün: AI küçük bir başlangıç görevi önerir, görev uydurmaz.
- Yoğun gün: AI günü sadeleştirir, düşük öncelikli işi erteleme önerir.
- Tüm görevler tamamlanmış gün: AI yeni iş yüklemez, kapanış/yarın hazırlığı önerir.
- Düşük streak: AI baskı kurmaz, küçük sürdürülebilir aksiyon önerir.
- Belirsiz tool isteği: AI netleştirme sorusu sorar.
- Confirmation isteyen tool isteği: UI onayı olmadan işlem yapılmaz.

## 11. Uygulama Sırası

1. Mevcut AI chat akışını analiz et.
2. `lib/ai/context-builder.ts` oluştur.
3. `/api/ai/chat` route'unu context-builder kullanacak hale getir.
4. Basit AI log yapısı ekle. Tamamlandı: `ai_logs`.
5. Context-aware chat'i manuel/E2E test et. Tamamlandı: Playwright AI QA.
6. Memory layer için tablo ve temel servis tasarla. Tamamlandı: explicit Memory v1.
7. Runtime exception monitoring ekle. Tamamlandı: Sentry.
8. Read-only insight agent ekle.
9. Tool schemas ve registry kur.
10. İlk tool olarak `create_task` veya `complete_task` ekle.
11. Confirmation-based execution ekle.

Sıra değiştirme kuralı:

- Context-aware chat gerçek senaryolarda güven vermeden memory veya tool calling'e geçilmemeli.
- Tool calling başlamadan önce logging ve evaluation checklist hazır olmalı.
- High risk tool'lar Phase 3 başında disabled kalmalı.

## 12. Codex Çalışma Kuralları

- Phase 3 ile ilgili her task'ta önce `PHASE_3_AGENTIC_AI.md` okunmalı.
- Gereksiz framework eklenmemeli.
- LangGraph/LlamaIndex gibi ağır yapılar ancak gerçek ihtiyaç doğarsa önerilmeli.
- Önce custom, anlaşılır, test edilebilir yapı kurulmalı.
- Her değişiklikte auth, RLS ve user ownership korunmalı.
- AI tarafında raw DB dump gönderilmemeli.
- Prompt, context, tool, memory ve logging birbirinden ayrı tutulmalı.
- Kod değişikliği yapılacaksa önce küçük ve doğrulanabilir adımlar seçilmeli.
- Her task sonunda değişen dosyalar, nedenleri ve manuel test adımları raporlanmalı.
- Supabase schema değişikliği gerekiyorsa eski migration'lar düzenlenmemeli; yeni migration tercih edilmeli.
- Tool input validation ve confirmation akışı olmadan DB mutation yapan AI feature kabul edilmemeli.
- User-facing davranış değişmeden önce mevcut `/api/ai/chat` persistence ve generic error davranışı korunmalı.
