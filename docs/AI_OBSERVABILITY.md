# AI Observability

Bu doküman Phase 3.6 AI Observability & Evaluation MVP kapsamını özetler.

## Amaç

`/api/ai/chat` akışında minimal ve güvenli log tutmak:

- Normal Gemini chat başarılı mı?
- Memory command route içinde işlendi mi?
- Provider veya persistence hatası nerede oluştu?
- Hangi prompt version kullanıldı?
- Provider token metadata döndürdüyse input/output/total token bilgisi ne?
- Memory/context fallback sinyali var mı?

## ai_logs Tablosu

`public.ai_logs` kullanıcıya ait observability kayıtlarını tutar.

Önemli alanlar:

- `user_id`: log sahibi.
- `thread_id`, `message_id`: ilgili chat thread/assistant mesaj referansı.
- `route`: şu an `/api/ai/chat`.
- `route_type`: `normal_chat`, `memory_remember`, `memory_forget`, `memory_ambiguous`, `memory_rejected`, `provider_error`, `validation_error`, `auth_error`.
- `model`: Gemini kullanılan normal chatlerde model adı; memory command akışında `null`.
- `prompt_version`: örn. `today-assistant-v3.6`.
- `input_tokens`, `output_tokens`, `total_tokens`: Gemini `usageMetadata` alanları varsa yazılır.
- `latency_ms`: route içi yaklaşık süre.
- `success`, `error_type`, `error_message`: başarı/hata özeti.
- `memory_count`, `context_unavailable_count`, `has_enough_signal`: context kalitesi için kompakt sinyaller.

## Güvenlik

Loglarda şu bilgiler tutulmaz:

- Raw prompt.
- `CURRENT_USER_CONTEXT`.
- `USER_MEMORY_CONTEXT`.
- Kullanıcının ham mesajı.
- Raw memory content.
- API key, token, secret, private key.
- Stack trace veya raw provider payload.

RLS:

- Kullanıcı sadece kendi `ai_logs` satırlarını okuyabilir.
- Kullanıcı sadece kendi adına log insert edebilir.
- `anon` için erişim yok.
- `authenticated` için sadece `select, insert` grant vardır.
- `update/delete` grant yoktur; loglar immutable kabul edilir.

## Route Davranışı

Normal chat:

1. User message persist edilir.
2. AI context ve memory context builder çalışır.
3. Gemini çağrılır.
4. Assistant message persist edilir.
5. `normal_chat` log yazılır.

Memory command:

1. User message persist edilir.
2. Explicit memory service komutu işler.
3. Assistant confirmation persist edilir.
4. Gemini çağrılmaz.
5. `memory_remember`, `memory_forget`, `memory_ambiguous` veya `memory_rejected` log yazılır.

Hata davranışı:

- Logger hatası chat route’u 500’e düşürmez.
- Provider hatası generic response döner, `provider_error` log yazılır.
- Persistence/validation hatası `validation_error` olarak yazılır.

## Prompt Version

Aktif prompt version:

```ts
TODAY_ASSISTANT_PROMPT_VERSION = "today-assistant-v3.6"
```

Prompt değişikliklerinde bu constant güncellenmeli. Böylece kalite değerlendirmesi hangi prompt contract ile üretildiği üzerinden yapılabilir.

## Evaluation MVP

Bu phase AI evaluation için dashboard veya external analytics aracı eklemez. İlk hedef DB üstünden smoke/evaluation sinyali toplamaktır:

- Success rate.
- Provider failure rate.
- Memory command kullanımı.
- Token maliyet sinyali.
- Context unavailable oranı.
- Prompt version bazlı regresyon takibi.

Not:

- Phase 3.6.1 ile Sentry runtime exception monitoring ayrıca eklenmiştir.
- Sentry frontend/API runtime hataları içindir; `ai_logs` tablosunun ürün içi AI observability rolünü devralmaz.

## Kapsam Dışı

- AI evaluation dashboard veya external AI observability pipeline.
- Analytics dashboard.
- Raw prompt arşivi.
- Raw conversation export.
- Embedding/vector evaluation.
- Otomatik LLM judge.
- User-facing log UI.
