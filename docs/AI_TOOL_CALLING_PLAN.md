# AI Tool Calling Plan

Son güncelleme: 2026-06-11

Tool calling production-ready değildir. Bu dosya ileride nasıl güvenli başlanacağını özetler.

## Ana Kural

Kullanıcı onayı, backend validation, RLS ve ownership kontrolü olmadan AI data mutation yapmaz.

AI gerçek backend action yoksa şunları iddia etmemeli:

- Görev oluşturdum.
- Görevi tamamladım.
- Planını güncelledim.
- Verini sildim.

## Mevcut Durum

- AI chat öneri ve yönlendirme üretir.
- Explicit Memory v1 tool calling değildir; route-level servisle çalışır.
- `ai_tool_calls` tablosu yoktur.
- Tool registry, schemas ve executor yoktur.

## Hedef Mimari

İleride gerekirse:

```txt
apps/web/lib/ai/tools/
  registry.ts
  schemas.ts
  executor.ts
  task-tools.ts
```

Prensipler:

- Model doğrudan DB yazmaz.
- Model structured intent üretir.
- Backend whitelist dışı tool çalışmaz.
- Input server-side validate edilir.
- Ownership/RLS bypass edilmez.
- Task/progress etkileyen işler mevcut RPC/service yaklaşımını kullanır.
- Raw provider/database error client'a sızmaz.

## İlk Adaylar

Önce read-only:

- `summarize_today`
- `plan_tomorrow`

Sonra confirmation gerektirenler:

- `create_task`
- `update_task`
- `complete_task`
- `reschedule_task`

İlk fazda kapalı kalacaklar:

- Delete action.
- Bulk mutation.
- Goal delete.
- Finance/health/calendar/email action.

## Confirmation Modeli

Medium-risk action için UI şunları göstermeli:

- Ne yapılacak?
- Hangi kayıt etkilenecek?
- Geri alınabilir mi?
- Kullanıcı açıkça onaylıyor mu?

Onaydan sonra model parametreleri sessizce değiştiremez.

## Gelecek Logging

Tool calling başlarsa ayrı migration değerlendirilebilir:

```txt
ai_tool_calls
- user_id
- tool_name
- input_summary
- result_summary
- status
- requires_confirmation
- confirmed_at
```

Raw prompt, raw user message, secret veya full DB payload tutulmaz.

## Başlama Şartı

Tool calling başlamadan önce tekrar oku:

- `PHASE_3_AGENTIC_AI.md`
- `AI_OBSERVABILITY.md`
- `AI_QA_PLAYWRIGHT.md`
- `DECISIONS.md`
