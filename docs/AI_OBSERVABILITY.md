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
2. Thread ve kısa history okunur. `threadId` yoksa thread bu ilk mesajla oluşturulur; web'deki "Yeni sohbet" boş kayıt açmaz. Yeni sohbette kota thread açılmadan tüketilir: limit doluysa boş thread kaydı kalmaz.
3. Günlük AI kullanım limiti RPC ile kontrol edilir.
4. User message persist edilir. Bundan sonraki JSON hataları `threadId` ve `thread` da taşır; "Tekrar dene" aynı thread'e gider.
5. İstemci `Accept: text/event-stream` gönderirse SSE akışı burada açılır: önce `start`, sonra `delta`…, en sonda `done` ya da `error` (sözleşme `lib/ai/chat-sse.ts`). Göndermezse tek JSON döner.
6. Context/memory hazırlanır.
7. Anthropic Claude `messages.stream` ile çağrılır. Yalnız text block'lar akar; thinking istemciye gitmez. Bağlantı ve HTTP hataları SSE'de `error` olayıdır (`status: 502`), JSON'da HTTP `502`. API anahtarı yoksa aynı yoldan `500` döner.
8. Akış bitince `stop_reason` kontrol edilir. `refusal` / `max_tokens` / boş cevapta `error` olayı (`422` / `502`) gelir; cevap persist edilmez.
9. Assistant message akış sonunda tek seferde persist edilir; `normal_chat` log yazılır.
10. İstemci akıştan ayrılsa da (sayfa değişti, bağlantı koptu, "Durdur") cevap tamamlanır, persist edilir ve loglanır. Next `after` fonksiyonu iş bitene kadar ayakta tutar; route `maxDuration` 300 sn'dir. Web istemcisi dönüşte son mesaj cevapsız ve yeniyse geçmişi kısa aralıkla yeniden okur.
11. Cevabı hâlâ üretilen mesaj varken aynı thread'e gelen yeni istek (`send`, `retry`, `regenerate`, bellek komutu) `409` ve `code: "reply_in_progress"` alır. Bu durumun koşulları: son satır cevapsız kullanıcı mesajı, 150 sn'den yeni ve ardından başarısız `ai_logs` kaydı yok. Kota tüketilmez, mesaj yazılmaz; istemci cevabı geçmişten bekler. Böylece iki cevap ve iki hak harcanmaz, sıra da bozulmaz.

Cevap kipleri (`POST` gövdesinde `mode`):

- `send` (varsayılan): normal mesaj.
- `retry` ("Tekrar dene"):
  - Son satır aynı metinli, kayıtlı ama cevapsız kullanıcı mesajıysa yeniden persist edilmez; yalnız cevap üretilir.
  - Mesajın cevabı bu arada kaydedildiyse (istemci akıştan ayrılmıştı) kayıtlı cevap `alreadyAnswered: true` ile JSON döner. Sağlayıcı çağrılmaz, kota tüketilmez.
  - İkisi de değilse `send` gibi davranır.
  - Bellek komutları da bu kurala uyar: kayıtlı cevap döner, komut yeniden çalışmaz.
- `regenerate` ("Yeniden yanıtla"): son kullanıcı mesajına yeni cevap üretilir, mesaj yeniden yazılmaz. `threadId` zorunludur. İstemcinin gönderdiği metin son kullanıcı mesajıyla aynı değilse `409` döner. Açık bellek komutu yeniden yanıtlanamaz (`400`).
  - Kota tüketir ve `normal_chat` loglanır.
  - Yeni asistan satırı `metadata.regenerated: true` taşır.
  - Eski cevap silinmez. Ardından `regenerated` işaretli cevap gelen asistan satırı geçmişte gösterilmez ve modele gitmez.
Geçmiş okuma (`GET /api/ai/chat`): son mesaj cevapsız kullanıcı mesajıysa ve ondan sonra başarısız bir `ai_logs` kaydı varsa `replyFailure: { retryable }` döner (red: `retryable: false`). Web istemcisi bu durumda cevap beklemez.

Kota görünürlüğü:

- Kotayı tüketen cevaplar (`start` / `done` olayı, JSON ve `429`) `usage: { limit, used, remaining, resetsAt }` taşır. Rol ve override bilgisi gönderilmez.
- `GET /api/ai/usage` kotayı tüketmeden okur ve aynı biçimde `{ usage }` döner. Kaynak `get_ai_usage` RPC'sidir (migration `20261102120000`).
  - Efektif limit `consume_ai_daily_usage` ile aynı kuralla çözülür: override, sonra profil limiti, sonra rol varsayılanı.
  - `resetsAt` sonraki Europe/Istanbul gece yarısıdır.
  - RPC okunamazsa `500` döner; tahmin üretilmez.

Limit doluysa:

- LLM çağrısı yapılmaz.
- Client'a sade `429` mesajı ve `usage` (kalan `0`) döner.
- `validation_error` loglanır.

Provider/persistence hatası olursa:

- Kullanım sayacı refund edilmez; `refund_ai_daily_usage` authenticated kullanıcıya açık değildir.
- Client'a generic hata döner. Akış açıldıysa bu, `error` olayıdır (`status` alanıyla).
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
