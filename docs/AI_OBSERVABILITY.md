# AI Observability

Bu dosya `ai_logs` ürün içi AI observability kapsamı için source of truth'tur. Sentry runtime monitoring kapsamı `SENTRY_MONITORING.md` içinde tutulur.

## Amaç

`/api/ai/chat` akışında minimal ve güvenli log tutmak:

- Gemini chat başarılı mı?
- Memory command route içinde işlendi mi?
- Provider veya persistence hatası nerede oluştu?
- Hangi prompt version kullanıldı?
- Provider token metadata döndürdüyse input/output/total token bilgisi ne?
- Memory/context fallback sinyali var mı?

## `ai_logs` Tablosu

`public.ai_logs` kullanıcıya ait observability kayıtlarını tutar.

Önemli alanlar:

- `user_id`
- `thread_id`, `message_id`
- `route`
- `route_type`
- `model`
- `prompt_version`
- `input_tokens`, `output_tokens`, `total_tokens`
- `latency_ms`
- `success`, `error_type`, `error_message`
- `memory_count`, `context_unavailable_count`, `has_enough_signal`

Route type örnekleri:

- `normal_chat`
- `memory_remember`
- `memory_forget`
- `memory_ambiguous`
- `memory_rejected`
- `provider_error`
- `validation_error`
- `auth_error`

## Güvenlik

Loglarda tutulmayan bilgiler:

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
- `anon` erişimi yoktur.
- `authenticated` için `select, insert` grant vardır.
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
5. Memory route type loglanır.

Hata davranışı:

- Logger hatası chat route'u 500'e düşürmez.
- Provider hatası generic response döner, `provider_error` log yazılır.
- Validation/persistence hatası raw detail sızdırmadan loglanır.

## Prompt Version

Aktif prompt version:

```ts
TODAY_ASSISTANT_PROMPT_VERSION = "today-assistant-v3.6"
```

Prompt contract değişirse bu constant güncellenmeli.

## Evaluation MVP

Bu phase dashboard veya external analytics aracı eklemez. İlk hedef DB üstünden smoke/evaluation sinyali toplamaktır:

- Success rate.
- Provider failure rate.
- Memory command kullanımı.
- Token maliyet sinyali.
- Context unavailable oranı.
- Prompt version bazlı regresyon takibi.

## Kapsam Dışı

- AI evaluation dashboard.
- External AI observability pipeline.
- Raw prompt arşivi.
- Raw conversation export.
- Embedding/vector evaluation.
- Otomatik LLM judge.
- User-facing log UI.
- Sentry event takibi.
