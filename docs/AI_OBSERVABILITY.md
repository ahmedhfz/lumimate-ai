# AI Observability

Bu dosya `ai_logs` kapsamını özetler. Runtime exception monitoring `SENTRY_MONITORING.md` içindedir.

Not: onboarding ve ilk görev CTA gibi ürün funnel sinyalleri `product_events` tablosunda tutulur. `product_events`, `ai_logs` yerine geçmez ve AI prompt/context/debug log alanı olarak kullanılmaz.

## Amaç

`/api/ai/chat` ve `/api/nutrition/parse` akışlarında güvenli ve minimal sinyal toplamak:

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
- `input_tokens`, `output_tokens`, `total_tokens` (Anthropic `response.usage`'dan; `input_tokens` cache creation/read token'larını da içerir, `total_tokens = input_tokens + output_tokens`; server-side fallback çalışırsa `usage.iterations` içindeki tüm denemeler toplanır)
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
- `nutrition_parse` (`/api/nutrition/parse`, öğün metni ve tabak fotoğrafı)
- `nutrition_label` (`/api/nutrition/parse`, besin tablosu fotoğrafı)

Beslenme route'u bütün sonuçlarını kendi route type'ıyla yazar (`route = '/api/nutrition/parse'`); başarı/başarısızlık `success` ve `error_type` ile ayrılır. Yalnız `kind` belirlenemeyen geçersiz istekler `validation_error` olur. `prompt_version` `nutrition-meal-v2`, `nutrition-plate-v1` (tabak fotoğrafı) veya `nutrition-label-v1`'dir. Ek hata tipleri: istek doğrulama kodları (`meal_text_too_long`, `invalid_meal_day` (öğün isteğinin `day` alanı `YYYY-MM-DD` takvim günü değil), `label_image_too_large`, tabakta `plate_image_too_large`/`invalid_plate_image`/`missing_plate_image`, `invalid_parse_kind` vb.), `nutrition_context_read_failed` (seçili günün kayıtları veya kütüphane sunucuda okunamadı; kota tüketilmez) ve `invalid_provider_output` (model çıktısı JSON değil ya da uygulama sınırlarını aşıyor; `error_message` yalnız alan yolu ve kural adını içerir).

Provider kaynaklı hata tipleri (chat'te `provider_error` route type ile; beslenme route'unda kendi route type'ıyla):

- `missing_provider_config`: `ANTHROPIC_API_KEY` yok.
- `provider_fetch_failed`: bağlantı/timeout veya beklenmeyen istemci hatası.
- `provider_error`: SDK `APIError`; HTTP status ve error type log mesajında ve Sentry `provider_status` tag'inde.
- `provider_refusal`: `stop_reason: "refusal"` (fallback dahil zincir reddetti); kategori yalnız log mesajındadır, kullanıcıya güvenli Türkçe mesaj ve `422` döner.
- `provider_max_tokens`: `stop_reason: "max_tokens"`; kesilmiş cevap persist edilmez.
- `empty_provider_reply`: cevapta text block yok.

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
- Beslenme route'unda öğün metni, tabak ve etiket fotoğrafı, ürün adı, seçili günün kayıtları, yemek kütüphanesi ve kişisel porsiyonlar.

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
6. Anthropic Claude çağrılır; `stop_reason` content okunmadan önce kontrol edilir, yalnız text block'lar cevap olarak alınır.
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
- AI sağlayıcı çağrısı yapılmaz.
- Günlük AI kotası tüketilmez.
- İlgili memory route type loglanır.
- Aktif memory limiti kullanıcı başına 50'dir.

## Prompt Version

Aktif prompt version:

```ts
TODAY_ASSISTANT_PROMPT_VERSION = "today-assistant-v3.7"
```

Prompt contract değişirse bu constant güncellenmelidir.

## Kapsam Dışı

- AI evaluation dashboard.
- External observability pipeline.
- Raw prompt arşivi.
- Raw conversation export.
- Otomatik LLM judge.
- User-facing log UI.
