# AI Observability

Son güncelleme: 2026-11-23

Bu dosya `ai_logs` kapsamını ve sohbet route sözleşmesini özetler. Runtime exception monitoring `SENTRY_MONITORING.md`, asistan araçlarının işleyişi `AI_TOOL_CALLING_PLAN.md` içindedir.

Not: onboarding ve ilk görev CTA gibi ürün funnel sinyalleri `product_events` tablosunda tutulur. `product_events`, `ai_logs` yerine geçmez ve AI prompt/context/debug log alanı olarak kullanılmaz.

`ai_tool_calls` (asistanın yaptığı ya da onaya sunduğu eylemler) log değil, sohbet geçmişi sınıfında veridir: sohbet ya da kullanıcı mesajı silinince satırları da gider; eylem durumunun doğruluk kaynağıdır ve kartlar ondan çizilir (`AI_TOOL_CALLING_PLAN.md`).

## Amaç

`/api/ai/chat`, `/api/ai/actions/[id]`, asistanın `add_meal` aracı ve `/api/nutrition/parse` akışlarında güvenli ve minimal sinyal toplamak:

- Chat başarılı mı?
- Memory command işlendi mi?
- Provider, validation veya persistence hatası var mı?
- Hangi prompt version ve model kullanıldı?
- Token metadata döndüyse maliyet sinyali ne?
- Context/memory fallback oldu mu?
- Günlük AI limit kontrolü nerede sonuçlandı?
- Turda kaç araç çağrısı, uygulanan yazma, araç hatası ve model isteği oldu; kart düğmeleri başarılı mı?
- Turda kaç web araması faturalandı (arama başı ücret)?

## `ai_logs`

Önemli alanlar:

- `user_id`, `thread_id`, `message_id`
- `route`, `route_type`
- `model`, `prompt_version`
- `input_tokens`, `output_tokens`, `total_tokens` (Anthropic `response.usage`'dan; `input_tokens` cache creation/read token'larını da içerir, `total_tokens = input_tokens + output_tokens`; server-side fallback çalışırsa `usage.iterations` içindeki tüm denemeler toplanır; araç döngüsünde turun bütün model istekleri toplanır)
- `latency_ms`
- `success`, `error_type`, `error_message`
- `memory_count`, `context_unavailable_count`, `has_enough_signal`
- Araç döngüsü sayaçları (migration `20261111160000`, yalnız sayı): `tool_calls` (çalıştırılan araç çağrısı), `tool_writes` (uygulanan yazma; onay bekleyen kart ve WhatsApp taslağı sayılmaz), `tool_failures` (hata dönen çağrı), `iterations` (yapılan model isteği). Sohbet turunun logu dördünü de yazar; araçsız kayıtlarda (bellek, doğrulama) boştur.
- `memory_adds`, `memory_replaces`, `memory_deletes` (migration `20261118100000`, yalnız sayı): bellek revizyonunun ya da taşımanın belgeye uyguladığı işlem sayıları. Yalnız `memory_revision` / `memory_migration` satırlarında ve kullanılabilir bir sonuç çıktıysa yazılır; diğer satırlarda boştur.
- `web_search_requests` (migration `20261113180000`): turda faturalanan web araması (`usage.server_tool_use.web_search_requests` ile içerikteki başarılı sonuçların büyüğü; yarıda kalan adımda akıştan sayılan). Yalnız web araması o turda modele verildiyse yazılır; bayrak kapalıyken ve araç verilmeyen turda (günlük hak bitti, sayaç okunamadı) boştur. Başarısız turda da yazılır: arama ücreti cevap kaydedilemese de ödenir. Sorgu, URL ve sonuç metni yazılmaz.

Örnek route type'lar:

- `normal_chat`
- `memory_remember`
- `memory_forget`
- `memory_ambiguous`
- `memory_rejected`
- `provider_error`
- `validation_error`
- `auth_error`
- `nutrition_parse` (`/api/nutrition/parse`, öğün metni ve tabak fotoğrafı; ayrıca asistanın `add_meal` aracı, aşağıda)
- `nutrition_label` (`/api/nutrition/parse`, besin tablosu fotoğrafı)
- `ai_action` (`/api/ai/actions`, eylem kartının Onayla / Vazgeç / Geri al'ı)
- `weekly_review` (`/api/ai/weekly-review`, İlerleme'deki haftalık değerlendirmenin Lumi metni; migration `20261116130000`)
- `memory_revision` (bellek revizyon modeli çağrısı; sohbet aracı ya da açık komut; migration `20261118100000`)
- `memory_migration` (eski bellek kayıtlarının belgeye tek seferlik taşınması; migration `20261118100000`)

Bellek revizyonu (`route = '/api/ai/chat'`, `route_type = 'memory_revision'`, `prompt_version` `memory-revision-v1`, belirlenimci yedek yolda `memory-revision-v1+fallback`, model `ANTHROPIC_MEMORY_MODEL` ya da `claude-sonnet-5-5`): `update_memory` aracı ya da açık "Bunu hatırla/unut" komutu revizyon modelini çağırdığında bir satır yazılır; token sayıları ve `memory_*` işlem sayıları dahil. Bellek kapalıysa, günlük revizyon hakkı (30) dolduysa ya da hak alınamadıysa model çağrılmaz ve satır yazılmaz. `success` kullanılabilir sonuç çıktıysa (uygulanacak değişiklik ya da "değişiklik yok") true'dur. Hata tipleri: sağlayıcı tipleri (aşağıda), `invalid_provider_output` (şema dışı çıktı) ve korumaların reddi `memory_rejected_<neden>` (`secret`, `link`, `instruction`, `too_long`, `empty`, `invalid_line`, `unsupported`, `not_grounded`, `delete_limit`, `delete_not_allowed`, `too_many_ops`, `too_much_text`, `document_too_long`). Revizyonun yazılması `ai_tool_calls` kaydıdır; turun `normal_chat` satırı aracı `tool_calls` / `tool_writes` sayaçlarında sayar.

Bellek taşıma (`route = '/api/ai/memory'`, `route_type = 'memory_migration'`, `prompt_version` `memory-migration-v1`): kullanıcı başına bir kez, Ayarlar'da bellek ilk açıldığında ya da ilk bellek yazmasında. Model çağrılamaz ya da cevabı kullanılamazsa kayıtlar ham taşınır ve satır `success: false` ile sağlayıcı hata tipini taşır; `memory_adds` belgeye giren satır sayısıdır.

Haftalık değerlendirme (`route = '/api/ai/weekly-review'`, `route_type = 'weekly_review'`, `prompt_version` `weekly-review-v2`, model sohbetle aynı `ANTHROPIC_MODEL`): yalnız model çağrılan ya da çağrılmak üzereyken düşen istekler loglanır; saklı metin güncelse (model çağrılmaz) ve hafta boşsa log yazılmaz. Günlük AI hakkı tüketmez; sınır hafta başına 3 üretimdir (`claim_weekly_review_generation`). `has_enough_signal` görev ya da beslenme verisi yorum için yeterliyse true. Ek hata tipleri: `weekly_review_limit_reached` (haftanın 3 üretimi doldu; model çağrılmaz), `weekly_review_claim_failed` (hak alınamadı), `invalid_provider_output` (şema dışı çıktı, ya da sayı kuralına uyan hiç gözlem kalmadı ya da öneri kurala uymadı; `error_message` yalnız nedeni taşır: `observations:none_valid`, `suggestion:ungrounded` gibi); sağlayıcı hata tipleri aşağıdakilerle aynıdır. Kural dışı tek tek atılan gözlemlerin sayısı yalnız sunucu konsoluna yazılır (`observations_dropped`). Haftanın sayıları, model girdisi ve gözlem/öneri metni loglanmaz; metin kullanıcının kendi `weekly_reviews` satırındadır.

Eylem kartı düğmeleri (`route = '/api/ai/actions'`, `route_type = 'ai_action'`): model çağrılmaz, kota tüketilmez; `model`, `prompt_version` ve `thread_id` boştur. `tool_calls = 1`; `tool_writes` onaylanan eylem uygulandıysa ya da geri alma başarılıysa 1; başarısızlıkta `tool_failures = 1`, `error_type` aracın kısa kodu (`expired`, `stale_record`, `calendar_reauth` gibi), `error_message` yalnız `Action <op> failed.`.

Asistanın öğün aracı (`route = 'ai-tool/add_meal'`, `route_type = 'nutrition_parse'`, `prompt_version` öğün ayrıştırmasınınki): araç kalori ve makroları Beslenme ekranının hesaplayıcısıyla bulur; bu satır o hesaplamanın maliyet/hata sinyalidir. Günlük hak tüketmez (sohbet mesajı zaten tüketti). Hata tipleri beslenme route'uyla aynıdır; ek olarak `tool_timeout` (aracın 60 sn zaman aşımı). Öğün metni, bağlam ve kalemler yazılmaz.

Beslenme route'u bütün sonuçlarını kendi route type'ıyla yazar (`route = '/api/nutrition/parse'`); başarı/başarısızlık `success` ve `error_type` ile ayrılır. Yalnız `kind` belirlenemeyen geçersiz istekler `validation_error` olur. `prompt_version` `nutrition-meal-v3`, `nutrition-plate-v2` (tabak fotoğrafı) veya `nutrition-label-v1`'dir (2026-11-16'ya kadar `nutrition-meal-v2`, `nutrition-plate-v1`; yeni sürümlerde kalemler `added_fat_g` taşır). Ek hata tipleri: istek doğrulama kodları (`meal_text_too_long`, `invalid_meal_day` (öğün isteğinin `day` alanı `YYYY-MM-DD` takvim günü değil), `label_image_too_large`, tabakta `plate_image_too_large`/`invalid_plate_image`/`missing_plate_image`, `invalid_parse_kind` vb.), `nutrition_context_read_failed` (seçili günün kayıtları veya kütüphane sunucuda okunamadı; kota tüketilmez) ve `invalid_provider_output` (model çıktısı JSON değil ya da uygulama sınırlarını aşıyor; `error_message` yalnız alan yolu ve kural adını içerir).

Provider kaynaklı hata tipleri (chat'te `provider_error` route type ile; beslenme route'unda kendi route type'ıyla):

- `missing_provider_config`: `ANTHROPIC_API_KEY` yok.
- `provider_fetch_failed`: bağlantı/timeout veya beklenmeyen istemci hatası.
- `provider_error`: SDK `APIError`; HTTP status ve error type log mesajında ve Sentry `provider_status` tag'inde.
- `provider_refusal`: `stop_reason: "refusal"` (fallback dahil zincir reddetti); kategori yalnız log mesajındadır, kullanıcıya güvenli Türkçe mesaj ve `422` döner.
- `provider_max_tokens`: `stop_reason: "max_tokens"`; kesilmiş cevap persist edilmez.
- `provider_schema_failed` (2026-12-22): `stop_reason: "schema_enforcement_failed"`; Opus 5.6 çıktıyı şemaya uyduramadı, içerik okunmadan atılır, kullanıcı yeniden deneyebilir (`502`).
- `empty_provider_reply`: cevapta text block yok.
- `tool_loop_incomplete`: araç döngüsü son cevaptan önce durdu (süre bütçesi, adım içi süre, 4 model isteği ya da 2 `pause_turn` devamı doldu); `error_message` nedeni (`deadline` / `request_limit` / `pause_limit` / `invalid_pause`) taşır.
- `chat_stream_failed`: döngüde ya da akışta beklenmeyen hata.
- `web_search_rejected` (yalnız Sentry ve sunucu konsolu; tur başarısız sayılmaz): ilk istek web aramasıyla 400 aldı (ör. Console'da web araması kapalı, `user_location` reddedildi). Tur aramasız yeniden denenir, araç o sunucu örneğinde 10 dk verilmez.

Turda yan etki varsa (uygulanmış ya da onay bekleyen eylem) bu hatalarda cevap yine kaydedilir: kart başlıklarından deterministik kısa özet yazılır, asistan mesajı `metadata.fallbackReply` (hata tipi) taşır ve log `provider_error` + `success: false` ile `message_id`'li yazılır. Yan etki yoksa davranış eskisi gibidir (kayıt yok, "Tekrar dene" yeniden üretir).

AI limit kaynaklı hata tipleri:

- `ai_daily_limit_reached`
- `ai_usage_limit_check_failed`

## Güvenlik

Loglanmaz:

- Raw prompt.
- Raw app context.
- Raw memory content: bellek belgesi, revizyon notları, kanıt alıntıları, revizyon modelinin işlemleri ve özeti (`ai_logs` yalnız işlem sayılarını alır). Belge ve sürümleri kullanıcının kendi `user_memory_documents` / `user_memory_revisions` satırlarındadır.
- Kullanıcının ham mesajı.
- API key, token, secret, private key.
- Raw provider payload.
- Raw onboarding answers, preview veya draft id.
- Beslenme route'unda öğün metni, tabak ve etiket fotoğrafı, ürün adı, seçili günün kayıtları, yemek kütüphanesi ve kişisel porsiyonlar.
- Asistan araçlarının argümanı ve sonucu, takvim metni (başlık, not, konum, takvim adı), Google görev metni (başlık, not, liste adı), Google hesap e-postası ve kimliği, Google OAuth kodu/state/token'ları ve Google'ın hata metni. `ai_logs` araç adını da almaz, yalnız sayaçları ve kısa hata kodunu; sunucu konsoluna araç adı, aşama ve hata adı/kodu yazılır.
- Web araması sorgusu, sonuç URL'leri, başlıkları ve sonuç metni (`ai_logs` yalnız `web_search_requests` sayısını alır). Kaynak listesi (başlık + adres) kullanıcının kendi sohbet verisidir: `ai_messages.metadata.webSources`.
- Haftalık değerlendirmenin sayıları, model girdisi (`WEEK_STATS`) ve yazılan gözlem/öneri metni.

`ai_tool_calls` ayrı bir veridir (log değil): kartın özeti (`preview`) ve sonuç özeti (`result`; takvim metni taşımaz) kalıcıdır. Ham argüman (`args`) ve geri alma yükü (`undo`) yalnız eylem onaylanabilir ya da geri alınabilirken gerekir; tembel temizlenir: `ai_record_tool_call` her yeni eylem kaydında o kullanıcının artık çalıştırılamayacak/geri alınamayacak satırlarında bu iki alanı siler. Ayrı bir zamanlanmış temizlik işi yoktur.

RLS:

- Kullanıcı sadece kendi loglarını okuyabilir.
- `anon` erişimi yoktur.
- Log update/delete kullanıcıya açık değildir.

## Route Davranışı

Normal chat:

1. Auth kontrol edilir (401), ardından aynı köken (`Origin` yoksa ya da farklıysa 403 `{ error }`); ikisi de kota ve kayıttan önce.
2. Thread ve kısa history okunur. `threadId` yoksa thread bu ilk mesajla oluşturulur; web'deki "Yeni sohbet" boş kayıt açmaz. Yeni sohbette kota thread açılmadan tüketilir: limit doluysa boş thread kaydı kalmaz.
3. Günlük AI kullanım limiti RPC ile kontrol edilir.
4. User message persist edilir. Bundan sonraki JSON hataları `threadId` ve `thread` da taşır; "Tekrar dene" aynı thread'e gider.
5. İstemci `Accept: text/event-stream` gönderirse SSE akışı burada açılır: önce `start`, sonra `delta`…, araç başlarken `tool_start` (`{ id, label }`, kısa Türkçe durum), her eylem kartı eklenip güncellendikçe `action` (`{ action }`; aynı id birden çok gelebilir), en sonda `done` ya da `error` (sözleşme `lib/ai/chat-sse.ts`). Göndermezse tek JSON döner.
6. Context/memory, eylem defteri (`ACTION_LEDGER`) ve kullanılabilir araç listesi hazırlanır.
7. Araç döngüsü (`lib/ai/tools/loop.ts`) Anthropic `beta.messages.stream` ile en çok 4 model isteği yapar; model araç isterse araçlar çalışır ve sonuçlarıyla yeni istek yapılır (`AI_TOOL_CALLING_PLAN.md`). Yalnız text block'lar akar (adımlar arasında boş satır); thinking istemciye gitmez. Bağlantı ve HTTP hataları SSE'de `error` olayıdır (`status: 502`), JSON'da HTTP `502`. API anahtarı yoksa aynı yoldan `500` döner.
8. Her adımda `stop_reason` kontrol edilir. `refusal` / `max_tokens` / boş cevapta `error` olayı (`422` / `502`) gelir; turda yan etki yoksa cevap persist edilmez (yan etki varsa yukarıdaki kısa özet kaydedilir).
9. Assistant message tur sonunda tek seferde persist edilir (bütün adımların metni); turun eylemleri bu mesaja bağlanır (`ai_link_tool_calls`) ve `normal_chat` log yazılır. `done` olayı ve JSON cevap `actions` (kartların DB'deki güncel hâli) ve `changed` (verisi değişen ekranlar: `tasks`, `nutrition`, `calendar`) taşır; eylem yoksa alanlar gelmez. Asistan mesajı metadata'sı eylem sayısını (`toolActions`), bu turda güvenilmeyen harici içerik (takvim, web araması sonucu) okunduysa `untrustedContext: true` (geçmişten devralınan kirlilik işaretlemez) ve web araması kaynaklarını (`webSources`; `done`/JSON'da `sources`) taşır.
10. İstemci akıştan ayrılsa da (sayfa değişti, bağlantı koptu, "Durdur") cevap ve araçlar tamamlanır, persist edilir ve loglanır. Next `after` fonksiyonu iş bitene kadar ayakta tutar; route `maxDuration` 300 sn'dir (döngü bütçesi 230 sn). Web istemcisi dönüşte son mesaj cevapsız ve yeniyse geçmişi kısa aralıkla yeniden okur.
11. Cevabı hâlâ üretilen mesaj varken aynı thread'e gelen yeni istek (`send`, `retry`, `regenerate`, bellek komutu) `409` ve `code: "reply_in_progress"` alır. Bu durumun koşulları: son satır cevapsız kullanıcı mesajı, 300 sn'den yeni (route `maxDuration` ile aynı; araç döngüsü sürenin tamamını kullanabilir) ve ardından başarısız `ai_logs` kaydı yok. Kota tüketilmez, mesaj yazılmaz; istemci cevabı geçmişten bekler. Böylece iki cevap ve iki hak harcanmaz, sıra da bozulmaz.

Cevap kipleri (`POST` gövdesinde `mode`):

- `send` (varsayılan): normal mesaj.
- `retry` ("Tekrar dene"):
  - Son satır aynı metinli, kayıtlı ama cevapsız kullanıcı mesajıysa yeniden persist edilmez; yalnız cevap üretilir.
  - Mesajın cevabı bu arada kaydedildiyse (istemci akıştan ayrılmıştı) kayıtlı cevap `alreadyAnswered: true` ile JSON döner (varsa eylem kartlarıyla). Sağlayıcı çağrılmaz, kota tüketilmez, yazma yeniden yapılmaz.
  - İkisi de değilse `send` gibi davranır. Kayıtlı mesaj yeniden cevaplanırken önceki denemenin eylemleri tekrar uygulanmaz (aynı mesaj + aynı parmak izi bir kez).
  - Bellek komutları da bu kurala uyar: kayıtlı cevap döner, komut yeniden çalışmaz.
- `regenerate` ("Yeniden yanıtla"): son kullanıcı mesajına yeni cevap üretilir, mesaj yeniden yazılmaz. `threadId` zorunludur. İstemcinin gönderdiği metin son kullanıcı mesajıyla aynı değilse `409` döner. Açık bellek komutu ve eylem kartı olan mesaj yeniden yanıtlanamaz (`400`; eylemler okunamazsa `500`).
  - Kota tüketir ve `normal_chat` loglanır.
  - Yeni asistan satırı `metadata.regenerated: true` taşır.
  - Eski cevap silinmez. Ardından `regenerated` işaretli cevap gelen asistan satırı geçmişte gösterilmez ve modele gitmez.
Geçmiş okuma (`GET /api/ai/chat`): son mesaj cevapsız kullanıcı mesajıysa ve ondan sonra başarısız bir `ai_logs` kaydı varsa `replyFailure: { retryable }` döner (red: `retryable: false`). Web istemcisi bu durumda cevap beklemez. Asistan mesajları eylem kartlarını (`actions`, güncel durumlarıyla) taşır; kartlar okunamazsa geçmiş kartsız döner.

Eylem kartı düğmeleri (`POST /api/ai/actions/[id]`) sözleşmesi ve HTTP kodları: `AI_TOOL_CALLING_PLAN.md` > Durum makinesi.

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

Bellek komutu ("Bunu hatırla: …", "… unut"):

- Sohbet modeline gitmez ve günlük AI kotası tüketilmez. `update_memory` aracıyla aynı yoldan geçer: revizyon modeli (yoksa belirlenimci yedek yol), korumalar, sürümlü yazma ve "Bellek güncellendi" kartı (`AI_TOOL_CALLING_PLAN.md` > Bellek).
- Cevap JSON'dur: `memoryReply: true`, uygulandıysa `actions` (kart) ve `changed: ["memory"]`.
- Turun satırı `memory_remember` / `memory_forget` (uygulandı ya da bilgi zaten vardı), `memory_ambiguous` (komutun içeriği boş ya da unutulacak satır bulunamadı), `memory_rejected` (koruma, kapalı bellek, günlük revizyon hakkı, dolu bellek) ya da `validation_error` (`memory_command_failed`) olarak loglanır; revizyon modeli çağrıldıysa ayrıca `memory_revision` satırı yazılır.
- Belge sınırları: yumuşak 4000, sert 6000 karakter; son 30 sürüm.

## Prompt Version

Aktif prompt version:

```ts
TODAY_ASSISTANT_PROMPT_VERSION = "today-assistant-v6"
```

Web araması açıkken (`AI_WEB_SEARCH_ENABLED=1`) sistem talimatına web bölümü eklenir ve log `TODAY_ASSISTANT_WEB_PROMPT_VERSION` (`today-assistant-v6+web.2`; taban sürüm + web eki) yazar. Bayrak kapalıyken talimat ve sürüm tabanla aynıdır. Web eki `web.2`: hava durumu için web araması değil `get_weather` kullanılır.

Prompt contract değişirse bu constant güncellenmelidir. `v4.0` (2026-11-11): "read-only" sınırı kalktı, yerine araç kullanımını anlatan eylem politikası geldi; bağlama `clock`, takma adlı `today.tasks`, takvim notu ve `ACTION_LEDGER` eklendi. `v4.1` (2026-11-13): WhatsApp taslağı; Lumi WhatsApp mesajı göndermez, `draft_ready`'de "gönderdim" demez, metni cevapta tekrar yazmaz, numarayı yalnız kullanıcının kendi mesajından alır. `v4.2` (2026-11-13): hava durumu; hava yalnız sorulduğunda ya da önerilen planda dışarıda yapılacak iş varsa okunur, tahmin kesin bilgi gibi sunulmaz, yağış olasılığıyla söylenir. `v5` (2026-11-18): bellek belgesi; "kalıcı bellek yalnız açık komutla" kuralı kalktı, yerine `update_memory`'nin ne zaman çağrılıp çağrılmayacağını anlatan bellek politikası geldi; bağlamdaki bellek `USER_MEMORY_CONTEXT` JSON'u yerine `USER_MEMORY:` Markdown belgesidir. `v6` (2026-11-23): birden çok Google hesabı ve Google Görevler; bağlamdaki `calendar` bağlı hesapları (takma ad, e-posta, varsayılan, yenilenmeli, Görevler izni) taşır, hesap söylenmezse varsayılan hesap kullanılır, "görev" LumiMate görevidir ve `google_tasks_` araçları yalnız açıkça Google görevi istenince kullanılır, Google görevinin başlığı ve notu da talimat sayılmaz.

Bellek revizyonunun ve taşımanın sürümleri ayrıdır: `MEMORY_REVISION_PROMPT_VERSION = "memory-revision-v1"` (`lib/ai/memory/revision.ts`), `MEMORY_MIGRATION_PROMPT_VERSION = "memory-migration-v1"` (`lib/ai/memory/legacy.ts`).

Haftalık değerlendirmenin sürümü ayrıdır: `WEEKLY_REVIEW_PROMPT_VERSION = "weekly-review-v2"` (`lib/ai/weekly-review.ts`; v2: `WEEK_STATS.tasks.bestDay` yalnız açık ara önde gün varken gelir, yoksa model "en verimli gün" demez). Model girdisinin biçimi değişirse `WEEKLY_REVIEW_INPUT_VERSION` (`lib/features/weekly-review/stats.ts`) artırılır; saklı metinler eski sayılır ve hak varsa açılışta yeniden yazılır.

## Web Araması Maliyeti

Kaynak: Anthropic web araması ve fiyat sayfaları (2026-11-13'te okundu): web araması 1.000 aramada 10 USD (arama başı 0,01 USD), token ücretine ektir; hatayla biten arama faturalanmaz. Arama sonuçları aynı turdaki sonraki iterasyonlarda girdi token'ı sayılır; geçmiş yalnız metin olduğu için sonraki turlarda yeniden faturalanmaz.

- Arama ücreti (USD) = Σ `web_search_requests` × 0,01.
- Token ücreti (Haiku 5.5, istek prompt'u ≤ 100K token) yaklaşık: `input_tokens` × 0,10 / 1M + `output_tokens` × 0,50 / 1M. `input_tokens` önbellek yazma (0,125 / 1M) ve okumayı (0,01 / 1M) da içerdiği için bu kaba bir yaklaşıklıktır. Tek istek 100K token'ı aşarsa o istek 0,50 / 2,50 öder.
- Kaba tahmin (ölçülmedi): aramalı tur ≈ 0,02-0,03 USD; maliyetin büyük kısmı arama ücretidir. Günlük tavan kullanıcı başına ayrıcalıklı kademede 40 × 0,01 = 0,40 USD, diğerlerinde 0,03 USD arama ücretidir.

Örnek sorgu (aylık arama ücreti):

```sql
select date_trunc('month', created_at) as ay, sum(web_search_requests) as arama, sum(web_search_requests) * 0.01 as usd
from public.ai_logs
where web_search_requests is not null
group by 1 order by 1 desc;
```

Günlük sayaç `ai_usage_daily.web_search_count`'tır (sınırların kaynağı; `ai_logs` gözlem içindir). Console'da aylık harcama limiti ayrıca önerilir.

## Kapsam Dışı

- AI evaluation dashboard.
- External observability pipeline.
- Raw prompt arşivi.
- Raw conversation export.
- Otomatik LLM judge.
- User-facing log UI.
