# AI Observability

Bu dosya `ai_logs` kapsamını özetler. Runtime exception monitoring `SENTRY_MONITORING.md` içindedir.

Not: onboarding ve ilk görev CTA gibi ürün funnel sinyalleri `product_events` tablosunda tutulur. `product_events`, `ai_logs` yerine geçmez ve AI prompt/context/debug log alanı olarak kullanılmaz.

## Amaç

`/api/ai/chat` akışında güvenli ve minimal sinyal toplamak:

- Chat başarılı mı?
- Memory command işlendi mi?
- Provider, validation veya persistence hatası var mı?
- Hangi prompt version ve model kullanıldı?
- Token metadata döndüyse maliyet sinyali ne?
- Context/memory fallback oldu mu?
- Günlük AI limit kontrolü nerede sonuçlandı?

## `ai_logs`

Önemli alanlar:

- `user_id`, `thread_id`, `message_id`
- `route`, `route_type`
- `model`, `prompt_version`
- `input_tokens`, `output_tokens`, `total_tokens`
- `latency_ms`
- `success`, `error_type`, `error_message`
- `memory_count`, `context_unavailable_count`, `has_enough_signal`

Örnek route type'lar:

- `normal_chat`
- `memory_remember`
- `memory_forget`
- `memory_ambiguous`
- `memory_rejected`
- `provider_error`
- `validation_error`
- `auth_error`

AI limit kaynaklı hata tipleri:

- `ai_daily_limit_reached`
- `ai_usage_limit_check_failed`

## Güvenlik

Loglanmaz:

- Raw prompt.
- Raw app context.
- Raw memory content.
- Kullanıcının ham mesajı.
- API key, token, secret, private key.
- Raw provider payload.
- Raw onboarding answers, preview veya draft id.

RLS:

- Kullanıcı sadece kendi loglarını okuyabilir.
- `anon` erişimi yoktur.
- Log update/delete kullanıcıya açık değildir.

## Route Davranışı

Normal chat:

1. Auth kontrol edilir.
2. Thread ve kısa history okunur.
3. Günlük AI kullanım limiti RPC ile kontrol edilir.
4. User message persist edilir.
5. Context/memory hazırlanır.
6. Gemini çağrılır.
7. Assistant message persist edilir.
8. `normal_chat` log yazılır.

Limit doluysa:

- LLM çağrısı yapılmaz.
- Client'a sade `429` mesajı döner.
- `validation_error` loglanır.

Provider/persistence hatası olursa:

- Kullanım sayacı refund edilmez; `refund_ai_daily_usage` authenticated kullanıcıya açık değildir.
- Client'a generic hata döner.
- Güvenli hata özeti loglanır.

Memory command:

- Açık hatırla/unut komutları deterministic servisle işlenir.
- Gemini çağrısı yapılmaz.
- Günlük AI kotası tüketilmez.
- İlgili memory route type loglanır.
- Aktif memory limiti kullanıcı başına 50'dir.

## Prompt Version

Aktif prompt version:

```ts
TODAY_ASSISTANT_PROMPT_VERSION = "today-assistant-v3.6"
```

Prompt contract değişirse bu constant güncellenmelidir.

## Kapsam Dışı

- AI evaluation dashboard.
- External observability pipeline.
- Raw prompt arşivi.
- Raw conversation export.
- Otomatik LLM judge.
- User-facing log UI.
