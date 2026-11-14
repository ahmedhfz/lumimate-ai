# Kişisel API (ana ekran kısayolları)

PWA'nın Android'de ana ekran widget'ı yok. Bunun yerine kullanıcı kişisel bir anahtar üretir ve HTTP Shortcuts, Tasker gibi bir uygulamayla ana ekrana tek dokunuşluk düğmeler koyar ("+250 ml su", "görev ekle: …"). Bu belge uçların sözleşmesinin, güvenlik modelinin ve kurulumun kaynağıdır.

Kod: route'lar `apps/web/app/api/v1/{tasks,water}/route.ts`, ortak kurallar `apps/web/lib/personal-api/`, Ayarlar arayüzü `apps/web/components/settings/{PersonalApiRow,PersonalApiSheet,personal-api-model,use-personal-api-keys}`. Veritabanı: `supabase/migrations/20261113120000_add_personal_api_keys.sql`. Testler: `supabase/tests/personal_api_keys.test.sql`, `apps/web/tests/unit/personal-api-{routes,model}.test.mjs`.

## Kapsam

- Yalnız iki "yakalama" işi: görev eklemek ve bugüne su eklemek. Okuma, düzenleme, silme yoktur.
- Öğün metni ucu yok: öğün ayrıştırması AI hakkı harcar; ayrı karar gerektirir (aşağıda Sonraki adımlar).
- Kişisel kullanım içindir: üçüncü taraf uygulamalara yetki (OAuth) vermek kapsam dışıdır.

## Uçlar

Her iki uç da `POST`, `Authorization: Bearer <anahtar>` ve JSON gövde ister. Cevap her zaman küçük bir JSON'dur ve `Cache-Control: no-store` taşır. `message` alanı bildirim olarak gösterilebilecek kısa bir Türkçe cümledir.

### `POST /api/v1/tasks`

Gövde: `{ "text": "yarın 15:00 dişçi" }` (yalnız `text`; 1-200 karakter, kontrol karakteri yok).

- Metin uygulamanın hızlı eklemesiyle aynı ayrıştırıcıdan geçer (`lib/features/tasks/quick-parse.ts`): bulunan ilk tarih ve ilk saat ifadesi uygulanır ve başlıktan çıkarılır ("Yarın 9'da dişçi" → "Dişçi", yarın 09:00).
- Tarih yoksa görev bugüne (İstanbul) yazılır. Saat yoksa görev saatsizdir. Saat aralığı ("14:00-15:30") olduğu gibi alınır; tek saat verilirse görev formundaki gibi bir saatlik blok olur (bitiş en geç 23:59).
- Kategori uygulamanın varsayılanı "İş"tir (etiketin mevcut rengi korunur, yoksa mavi), öncelik orta, kaynak `manual`. Yazma çevrimdışı kuyruğun idempotent yolunu kullanır (`create_task_with_id` çekirdeği).
- Yalnız tarih/saatten oluşan metin ("yarın 15:00") 400 alır: görev adı boş kalır.

Başarı (201): `{ "ok": true, "replayed": false, "message": "Görev eklendi: dişçi · Yarın 15:00–16:00", "task": { "id", "title", "date", "startTime", "endTime" } }`.

### `POST /api/v1/water`

Gövde: `{ "ml": 250 }` (yalnız `ml`; 1-2000 arası tam sayı). Kayıt bugüne (İstanbul) yazılır.

Başarı (201): `{ "ok": true, "replayed": false, "message": "250 ml su eklendi · Bugün 1.250 / 2.000 ml", "water": { "id", "addedMl", "date", "dayTotalMl", "targetMl" } }`. Beslenme hedefi kurulmamışsa `targetMl` null'dır ve mesaj yalnız günün toplamını yazar.

### İstek kimliği (isteğe bağlı)

`Idempotency-Key` başlığı (8-128 karakter; harf, rakam, `.`, `_`, `:`, `-`). Aynı anahtar + aynı uç + aynı kimlikle gelen istek yeni kayıt açmaz; ilk kaydı döner (`200`, `replayed: true`, mesaj "… zaten eklenmişti"). Satır kimliği anahtarın özeti, uç ve istek kimliğinden türetilir; ek tablo yoktur. İkinci istekteki farklı gövde yok sayılır (ilk kayıt kazanır). Her dokunuşta yeni bir değer üretilmelidir (ör. kısayol uygulamasının rastgele/UUID değişkeni); sabit bir değer yalnız ilk dokunuşu yazar. Başlık yoksa her istek yeni kayıttır: çift dokunuş iki kayıt üretir.

### Hatalar

Hata cevabı: `{ "ok": false, "error": "<kod>", "message": "<Türkçe>" }`. Veritabanının ham mesajı dönmez.

| Durum | `error` | Ne zaman |
| --- | --- | --- |
| 401 | `unauthorized` | Başlık yok, `Bearer` değil, anahtar biçimi bozuk, anahtar tanınmıyor ya da iptal edilmiş (hepsi aynı mesaj; `WWW-Authenticate: Bearer`). |
| 400 | `invalid_body` | JSON değil, boş, bilinmeyen alan, değer sınır dışı, bozuk `Idempotency-Key`. |
| 413 | `payload_too_large` | Gövde 4 KB'tan büyük. |
| 429 | `rate_limited` | Hız sınırı; `Retry-After` dakikalık sınırda 60, günlük sınırda İstanbul gece yarısına kalan saniye. |
| 409 | `conflict` | İstek kimliğinden türetilen satır kimliği başka bir kayıtta (pratikte oluşmaz). |
| 503 | `not_configured` | Sunucuda Supabase adresi ya da anon anahtarı yok. |
| 502 | `failed` | Veritabanı ulaşılamadı ya da beklenmeyen hata (yalnız kod loglanır). |

Sıra: yapılandırma → anahtar biçimi → istek kimliği → gövde → veritabanı. Gövde veritabanından önce denetlenir; geçersiz gövde hiçbir kayıt ve sayaç değiştirmez.

### Deneme (curl)

```sh
curl -X POST https://<uygulama-adresi>/api/v1/water \
  -H "Authorization: Bearer lm_..." -H "Content-Type: application/json" \
  -d '{"ml": 250}'
```

## Anahtar

- Biçim: `lm_` + 32 rastgele baytın base64url'i (dolgusuz 43 karakter; toplam 46). Veritabanında `pgcrypto` `gen_random_bytes` (CSPRNG) ile üretilir; 256 bit.
- Anahtar yalnız `create_personal_api_key` cevabında bir kez döner; Ayarlar paneli gösterir ("Yalnız şimdi gösteriliyor", Kopyala) ve panel kapanınca unutur. Tabloda yalnız SHA-256 özeti, ilk 11 karakter (`lm_` + 8; listede tanımak için), ad (1-40 karakter), oluşturulma, son kullanım ve iptal zamanı durur.
- Kullanıcı başına en çok 5 etkin anahtar; 24 saatte en çok 10 üretim (iptal edilenler dahil). İptal geri alınamaz. İptal edilen anahtar 30 gün listede "İptal edildi" olarak görünür, sonra bir sonraki üretimde silinir. Hesap silinince anahtarlar ve sayaçlar cascade ile gider.
- Son kullanım her başarılı istekte yazılır (reddedilen istek yazmaz).

## Güvenlik modeli

Uygulamada service-role istemcisi yoktur (`DECISIONS.md` > Teknik). Route'lar oturumsuzdur ve Supabase'e anon anahtarıyla, oturumsuz istemciyle gider; yetki tamamen veritabanındaki dar fonksiyonlardadır.

- Tablolar `app_private.personal_api_keys` ve `app_private.personal_api_rate_limits`: RLS açık, anon/authenticated/service_role için hiçbir yetki yok.
- Yönetim (oturumlu kullanıcı, yalnız authenticated): `create_personal_api_key(p_name)`, `list_personal_api_keys()`, `revoke_personal_api_key(p_key_id)`. Gövdeler `app_private` security definer, public'te security invoker wrapper (proje deseni). Liste anahtarı ve özeti döndürmez. Başkasının anahtarını iptal etme denemesi ile olmayan anahtar aynı hatayı alır (`P0002`).
- Yakalama (yalnız anon): `personal_api_create_task(p_key, p_title, p_due_date, p_start_time, p_end_time, p_idempotency_key)` ve `personal_api_add_water(p_key, p_amount_ml, p_idempotency_key)`. Gövdeler API'ye açık olmayan `app_api` şemasında security definer'dır (bildirim göndericisinin `app_push` deseni; anon'a `app_private` açılmaz); authenticated ve service_role çalıştıramaz. Sabit `search_path`, girdi sınırları SQL'de de uygulanır (route atlanıp RPC doğrudan çağrılsa da).
- Doğrulama (`app_private.personal_api_authenticate`): biçim `^lm_[A-Za-z0-9_-]{43}$` değilse veritabanına bakmadan, tanınmıyor ya da iptal edilmişse aynı `42501` hatası. Anahtarın kendisi alınır, özeti veritabanında hesaplanır ve benzersiz indeksle aranır. Saklanan özet bu yüzden tek başına kimlik yerine geçmez (veritabanı sızıntısı API erişimi vermez; test edildi). Özet karşılaştırması indeks aramasıdır; saldırgan özeti seçemediği için zamanlama farkı bilgi vermez.
- Yazma: mevcut çekirdekler kullanılır. `create_task_with_id` ve `add_water_log_with_id`'nin gövdeleri, kullanıcıyı parametre alan `app_private.create_task_with_id_for_user` / `add_water_log_with_id_for_user` çekirdeklerine taşındı; eski RPC'ler `auth.uid()` ile bunları çağırır (davranış ve imza aynı). Çekirdekler hiçbir API rolüne açık değildir; yalnız sahibin security definer fonksiyonlarından çağrılır. `auth.uid()` taklidi (`request.jwt.claim.sub` yazmak) bilinçli olarak kullanılmadı.
- Hız sınırı veritabanındadır (kullanıcı başına, bütün anahtarlar birlikte): dakikada 10, İstanbul gününde 200 başarılı istek; sabit pencereli iki sayaç satırı. Reddedilen istek sayılmaz (hata işlemi geri alır). Kaba kuvvete karşı asıl koruma 256 bitlik rastgelelik: geçersiz anahtarlı istek kullanıcıya bağlanamadığı için sayılamaz; yalnız biçim denetimi ve tek indeks okuması yapar.
- Ek sunucu sırrı (pepper/HMAC) yok: pepper düşük entropili sırları veritabanı sızıntısında çevrimdışı tahmine karşı korur; 256 bit rastgele anahtarda kazancı yoktur ve her yeni env bir yayın adımıdır.
- Köken (CSRF): `/api/v1/*` bilerek köken denetimsizdir; çerez taşımaz, kimlik başlıktaki anahtardır ve karşı site bu başlığı ekleyemez. CORS başlığı verilmez (tarayıcıdan çağrılmak için değil). `proxy.ts` bu yolları hiç işlemez (oturum yenilemesi gerekmez); service worker `/api/**`'a dokunmaz.
- Gizlilik: anahtar, özeti, istek gövdesi ve görev metni route'ta loglanmaz; hata günlüğüne yalnız kapsam ve kod yazılır (`[api/v1/tasks] rpc_failed <kod>`). Sentry temizleyicisi istek başlıklarını ve gövdesini zaten atar; ayrıca `lm_…` biçimindeki her metni filtreler. Ürün olayı yazılmaz.
- Kalan risk: anahtar route'tan PostgREST'e istek gövdesinde gider (bildirim göndericisinin sırrı gibi). Postgres'in hata günlüğü parametre yazacak biçimde ayarlanırsa orada görünebilir; varsayılanda yazılmaz.

### Tehdit modeli

- Anahtar sızarsa: sahibi adına dakikada en çok 10, günde en çok 200 görev ya da su kaydı eklenebilir. Okuma, düzenleme, silme yapılamaz; başka kullanıcıya ya da hesaba erişim yoktur. Ayarlar'dan iptal anında etkilidir; son kullanım zamanı kötüye kullanımı fark etmeye yarar.
- RPC doğrudan çağrılırsa (anon anahtarı herkese açıktır): geçerli anahtar olmadan `42501`; geçerli anahtarla route'la aynı sınırlar (girdi sınırları ve hız sınırı SQL'de).
- Veritabanı okunursa: özetler anahtara geri çevrilemez ve RPC'ye kimlik olarak verilemez.
- Oturum çalınırsa: saldırgan yeni anahtar üretebilir (oturum zaten yazma yetkisi verir); üretim tavanı 24 saatte 10'dur.

## Kurulum (HTTP Shortcuts örneği)

Ayarlar > AI > Bağlantılar > "Ana ekran kısayolları" paneli aynı adımları ve kopyalanabilir örnekleri gösterir.

1. Panelde anahtara bir ad ver ve oluştur; gösterilen anahtarı kopyala (yalnız bir kez gösterilir).
2. HTTP Shortcuts'ta yeni bir kısayol oluştur: yöntem `POST`, adres `https://<uygulama-adresi>/api/v1/water` ya da `/api/v1/tasks`.
3. Başlık: `Authorization` = `Bearer <anahtar>`.
4. Gövde türü JSON: `{"ml": 250}` ya da `{"text": "yarın 15:00 dişçi"}` (metni her seferinde sormak için kısayola metin değişkeni eklenip gövdede kullanılır).
5. Kısayolu ana ekrana ekle; cevaptaki `message` kısayolun yanıt ayarıyla bildirim olarak gösterilebilir.

HTTP Shortcuts'ın menü adları ve değişken sözdizimi uygulama sürümüne göre değişebilir; gerçek cihazda henüz denenmedi.

## Yayın

1. Migration'ı (`20261113120000_add_personal_api_keys`) hosted'a uygula; sonra merge et. Migration geriye uyumludur: yeni tablolar ve fonksiyonlar ekler, iki mevcut fonksiyonun gövdesini aynı davranışla yeniden yazar.
2. Yeni env yok.

## Sonraki adımlar

- Öğün metni ucu (`/api/v1/meals`, `{ "text": "1 kase mercimek çorbası" }`): öğün hesaplayıcısı (`lib/ai/nutrition/meal-estimate.ts`) Opus çağırır ve günlük AI hakkı düşmelidir (`consume_ai_daily_usage` kullanıcının JWT'sini ister; anahtar yolunda kullanıcı adına kota düşen ayrı dar bir fonksiyon gerekir). Ayrıca süre (3-13 sn), hata/ret durumları ve kötüye kullanımda maliyet var; ayrı bir karar ve PR.
