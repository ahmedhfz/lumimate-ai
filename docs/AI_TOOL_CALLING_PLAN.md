# AI Tool Calling Plan

Son güncelleme: 2026-06-04

Bu dosya AI tool calling ve confirmation-based action planı için source of truth'tur. Mevcut production app'te tool calling hazır değildir.

## Mevcut Durum

- AI bugün task veya plan mutate etmez.
- `/api/ai/chat` öneri, açıklama ve context-aware yönlendirme üretir.
- Explicit Memory v1 route-level servisle çalışır; Gemini tool calling değildir.
- `ai_tool_calls` tablosu mevcut migration setinde yoktur.
- Tool registry, schemas ve executor production implementation değildir.

## Kabul Kuralı

User confirmation, backend validation, RLS ve ownership kontrolü olmadan AI data mutation yapılmaz.

AI hiçbir zaman şunları iddia etmemeli:

- Görev oluşturdum.
- Görevi tamamladım.
- Planını güncelledim.
- Verini sildim.

Gerçek backend action yoksa cevap öneri veya taslak seviyesinde kalmalıdır.

## Hedef Mimari

Planlanan dosya yapısı:

```txt
lib/ai/tools/
  registry.ts
  schemas.ts
  task-tools.ts
  habit-tools.ts
  goal-tools.ts
  executor.ts
```

Prensipler:

- Model doğrudan DB yazmaz.
- Model sadece structured tool intent üretir.
- Backend whitelist registry dışındaki tool'u çalıştırmaz.
- Her input server-side validate edilir.
- User ownership ve RLS akışı bypass edilmez.
- Task/progress etkileyen işler mevcut RPC/service yaklaşımını kullanır.
- Tool sonucu kullanıcıya sade ve doğrulanmış bilgi olarak döner.
- Hata durumunda raw provider/database error client'a sızmaz.

## İlk Tool Adayları

| Tool | Risk | Not |
| --- | --- | --- |
| `summarize_today` | Low | Read-only başlayabilir |
| `plan_tomorrow` | Low/Medium | İlk sürümde read-only taslak üretmeli |
| `create_task` | Medium | Kullanıcı onayı ve server validation şart |
| `update_task` | Medium | Etkilenen task ownership doğrulanmalı |
| `complete_task` | Medium | XP/rank/streak etkisi nedeniyle RPC kullanılmalı |
| `reschedule_task` | Medium | Belirsiz tarih/saat varsa netleştirme sorulmalı |
| `create_habit` | Medium | Habit UI flow netleşmeden disabled kalabilir |
| `update_goal` | Medium/High | Goal product flow netleşmeden disabled kalabilir |

High-risk işler ilk fazda disabled kalmalı:

- Delete action.
- Bulk mutation.
- Goal delete.
- User data export/delete.
- Finance, health, calendar, email action.

## Confirmation Modeli

Low risk:

- Read-only analiz ve özet.
- Confirmation gerekmez.

Medium risk:

- Görev oluşturma/güncelleme/tamamlama.
- UI confirmation gerekir.
- Confirmation payload tool input'una bağlanır; onaydan sonra model parametreleri sessizce değiştiremez.

High risk:

- Silme, toplu değişiklik, hassas entegrasyon.
- İlk implementation'da kapalı kalmalı veya güçlü confirmation istemeli.

Confirmation copy şu bilgileri göstermeli:

- Ne yapılacak?
- Hangi kayıt etkilenecek?
- Geri alınabilir mi?
- Kullanıcı açıkça onaylıyor mu?

## Gelecek Log Tablosu

Tool calling başladıktan sonra ayrı migration değerlendirilebilir:

```txt
ai_tool_calls
- id
- user_id
- tool_name
- input_summary
- result_summary
- status
- requires_confirmation
- confirmed_at
- created_at
```

Raw prompt, raw user message, secret veya gereksiz full DB payload tutulmamalı.

## Uygulama Sırası

1. Read-only `summarize_today` veya `plan_tomorrow` taslağı.
2. Tool registry ve schemas.
3. Server-side executor.
4. UI confirmation modeli.
5. İlk medium-risk task action.
6. `ai_tool_calls` migration ve observability.
7. Playwright/manual QA senaryoları.

Tool calling başlamadan önce `PHASE_3_AGENTIC_AI.md`, `AI_OBSERVABILITY.md`, `AI_QA_PLAYWRIGHT.md` ve `DECISIONS.md` tekrar okunmalı.
