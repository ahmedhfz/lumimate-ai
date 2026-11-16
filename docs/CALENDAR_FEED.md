# Takvim adresi (görevlerin iCalendar beslemesi)

PWA'nın Android'de ana ekran widget'ı yok. Görevler bir takvim uygulamasına abonelikle düşerse o uygulamanın widget'ı, kilit ekranı ve saat görünümü kendiliğinden gelir. Bu belge kullanıcıya özel, gizli, salt-okunur takvim adresinin sözleşmesinin, güvenlik modelinin ve kurulumun kaynağıdır.

Google Takvim bağlantısından (`GOOGLE_CALENDAR_INTEGRATION.md`; asistanın OAuth ile okuyup yazması) ayrıdır: OAuth, Google onayı ve env gerektirmez, tek yönlüdür ve her takvim uygulamasıyla çalışır.

Kod: route `apps/web/app/api/v1/calendar/[feed]/route.ts`, iCalendar üreticisi ve görev → etkinlik kuralları `apps/web/lib/calendar-feed/{ics,events,constants}.ts`, Ayarlar arayüzü `apps/web/components/settings/{CalendarFeedRow,CalendarFeedSheet,calendar-feed-model,use-calendar-feed}`. Veritabanı: `supabase/migrations/20261116120000_add_calendar_feeds.sql`. Testler: `supabase/tests/calendar_feeds.test.sql`, `apps/web/tests/unit/calendar-feed-{ics,route,model}.test.mjs` (bağımsız RFC 5545 denetleyicisi `tests/unit/helpers/ics-check.mjs`).

## Uç

`GET /api/v1/calendar/<belirteç>.ics` (uzantısız da çalışır; `HEAD` aynı yoldan). Çerez ve oturum gerekmez; kimlik adresteki gizli belirteçtir.

| Durum | Ne zaman | Gövde |
| --- | --- | --- |
| 200 | Geçerli belirteç | `text/calendar; charset=utf-8`, `Content-Disposition: inline; filename="lumimate-gorevler.ics"` |
| 404 | Biçimi bozuk, tanınmayan, yenilenmiş ya da kapatılmış adres (hepsi aynı cevap) | Kısa düz metin |
| 429 | Hız sınırı; `Retry-After` dakikalık sınırda 60, günlük sınırda İstanbul gece yarısına kalan saniye | Kısa düz metin |
| 503 | Sunucuda Supabase adresi ya da anon anahtarı yok | Kısa düz metin |
| 502 | Veritabanı ulaşılamadı ya da beklenmeyen hata (yalnız hata kodu/adı loglanır) | Kısa düz metin |

Her cevapta `Cache-Control: private, no-store, max-age=0` ve `X-Robots-Tag: noindex, nofollow, noarchive` vardır; genel güvenlik başlıkları (`next.config.ts`) de eklenir. Biçimi bozuk belirteç veritabanına gitmez.

## Beslemenin içeriği

- Aralık: İstanbul bugününün 30 gün öncesi ile 365 gün sonrası. Silinmiş (`archived`) görevler gelmez. En çok 2000 görev; sınır aşılırsa bugüne en yakın günler kalır (veritabanı uygular). Tarihi olmayan görev yoktur.
- Saatli görev: görevin gününde, saklanan başlangıcın İstanbul saatinde başlar (uygulamadaki gibi). Bitiş varsa süre korunur; gece yarısını aşan görev ertesi güne uzanır (en çok 7 gün). Bitiş yoksa ya da başlangıçtan sonra değilse 30 dakikalık etkinliktir ve gün sonunu (ertesi gün 00:00) aşmaz.
- Saatsiz görev tüm gün etkinliğidir (`VALUE=DATE`, hariç bitiş günü) ve meşgul göstermez.
- Tamamlanan görev takvimde kalır, başlığı `✓ ` ile başlar ve meşgul göstermez (`TRANSP:TRANSPARENT`). Etkinlik silinmez; geçmiş gün, takvimde ne yapıldığını gösterir.
- Tekrarlayan görev: her örnek veritabanında ayrı satırdır (`source='recurring'`, `occurrence_date`), beslemede de ayrı etkinliktir. `RRULE` yazılmaz (örnekler tek tek tamamlanır ve düzenlenir; kural + istisna eşlemesi gereksiz karmaşa olurdu). Örnekler sunucuda bugünden en çok 92 gün ileriye üretildiği için tekrarlar takvimde de o kadar ileriyi gösterir.
- `UID` = `<görev kimliği>@lumimate`: görev düzenlenince (ad, gün, saat, tamamlanma) aynı etkinlik güncellenir, çift kayıt oluşmaz. `LAST-MODIFIED` görevin `updated_at`'i, `SEQUENCE` ondan türetilen artan sayıdır (bazı istemciler güncellemeyi buna göre alır). `DTSTAMP` beslemenin üretildiği andır (`METHOD:PUBLISH`).
- Dışarı çıkan alanlar: başlık, gün, saat, tamamlandı işareti, oluşturulma/değişme zamanı. Görev açıklaması, etiket, öncelik, tekrar kuralı ve kullanıcı bilgisi (ad, e-posta) veritabanından hiç gelmez. Etkinlik açıklaması ve `URL` yalnız uygulamada o günü açan bağlantıdır (`/dashboard/plan?date=…`; isteğin kökeninden).
- Takvim: `X-WR-CALNAME`/`NAME` "LumiMate görevleri", `X-WR-TIMEZONE:Europe/Istanbul`, `REFRESH-INTERVAL` ve `X-PUBLISHED-TTL` `PT1H` (yalnız ipucu; Google uymaz).

### iCalendar üreticisi

Kütüphane eklenmedi; `lib/calendar-feed/ics.ts` yalnız gereken VCALENDAR + VEVENT alt kümesini yazar (RFC 5545): CRLF satır sonu, 75 sekizlide (UTF-8 bayt) katlama (çok baytlı karakter ve emoji bölünmez), TEXT kaçışı (`\\`, `\;`, `\,`, `\n`), izin verilmeyen kontrol karakterlerinin atılması, saatli zamanlar UTC (`…Z`; `VTIMEZONE` gerekmez, her istemci aynı anı gösterir), tüm gün `VALUE=DATE`. Birim testleri üretilen metni bağımsız bir okuyucuyla geri okur (katlama, kaçış, bileşen yapısı, zorunlu alanlar, `DTEND > DTSTART`). Dış bir doğrulayıcıdan (ör. icalendar.org) geçirilmedi; gerçek istemci denemesi aşağıda "Doğrulanmayanlar"da.

## Adres ve belirteç

- Biçim: `lmc_` + 32 rastgele baytın base64url'i (dolgusuz 43 karakter; toplam 47). Veritabanında `pgcrypto` `gen_random_bytes` (CSPRNG) ile üretilir; 256 bit. Kişisel API anahtarından (`lm_…`) ayrı biçim ve tablodur; biri öbürünün yerine geçmez.
- Kullanıcı başına tek adres. Belirteç yalnız `create_calendar_feed` cevabında bir kez döner; Ayarlar paneli tam adresi gösterir ("Yalnız şimdi gösteriliyor", Kopyala) ve panel kapanınca unutur. Tabloda yalnız SHA-256 özeti (`app_private.personal_api_key_digest` ile aynı), ilk 12 karakter (`lmc_` + 8; tanımak için), oluşturulma ve son okunma zamanı ile hız sayaçları durur.
- "Yeni adres al" belirteci aynı satırda değiştirir: eski adres hemen 404 alır, son okunma sıfırlanır. "Adresi kapat" satırı siler (geri alınamaz). Hesap silinince adres cascade ile gider.
- Adres yeniden gösterilemez (yalnız özet saklanır). Kaybedilirse yeni adres alınır ve takvim uygulamasındaki eski abonelik kaldırılıp yenisi eklenir. Elenen seçenek: adresi sunucu sırrıyla (HMAC) türetip her zaman yeniden göstermek. Yeni bir env ve yayın adımı ister, sızan tek sır bütün adresleri açar.
- "Son okunma" her başarılı okumada yazılır; kullanıcı aboneliğin çalıştığını ve adresin beklenmedik biçimde okunup okunmadığını buradan görür.

## Güvenlik modeli

Uygulamada service-role istemcisi yoktur (`DECISIONS.md` > Teknik). Route Supabase'e anon anahtarıyla, oturumsuz istemciyle gider (`lib/personal-api/request.ts`'in `createPersonalApiClient`'ı); yetki tamamen veritabanındaki dar fonksiyonlardadır.

- Tablo `app_private.calendar_feeds`: RLS açık, anon/authenticated/service_role için hiçbir yetki yok.
- Yönetim (oturumlu kullanıcı, yalnız authenticated): `create_calendar_feed()` (oluştur ya da yenile; `replaced` döner), `get_calendar_feed()` (ön ek, oluşturulma, son okunma; belirteç ve özet dönmez), `delete_calendar_feed()`. Gövdeler `app_private` security definer, public'te security invoker wrapper (proje deseni). Ayarlar bunları tarayıcıdan oturumla doğrudan RPC olarak çağırır (kişisel API anahtarları gibi); Next route'u yoktur. Supabase'e giden istekte kimlik `Authorization` başlığındaki JWT'dir, çerez değildir; bu yüzden aynı-köken (CSRF) denetimi gereken bir yönetim route'u oluşmaz.
- Okuma (yalnız anon): `calendar_feed_events(p_token)`. Gövde API'ye açık olmayan `app_api` şemasında security definer'dır; authenticated ve service_role çalıştıramaz. Biçim `^lmc_[A-Za-z0-9_-]{43}$` değilse veritabanına bakmadan, tanınmıyorsa aynı `42501` hatası (route 404). Belirtecin kendisi alınır, özeti veritabanında hesaplanır ve benzersiz indeksle aranır; saklanan özet tek başına kimlik yerine geçmez (test edildi).
- Hız sınırı veritabanındadır (kullanıcı başına): dakikada 10, İstanbul gününde 1000 başarılı okuma; sayaçlar adres satırındadır. Reddedilen okuma sayılmaz ve son okunmayı değiştirmez (hata işlemi geri alır). Takvim uygulamaları adresi birkaç dakikada bir ile birkaç saatte bir arasında okur; iki cihaz beş dakikada bir okusa günde ≈576 istek eder. Kaba kuvvete karşı asıl koruma 256 bitlik rastgeleliktir.
- Köken: route bilerek köken denetimsizdir (`lib/security/same-origin.ts` kullanılmaz). Takvim sunucuları adresi oturumsuz ve Origin'siz okur; route çerez okumaz, durum değiştirmez (son okunma dışında) ve CORS başlığı vermez. `proxy.ts` matcher'ı `/api/v1/` yollarını dışarıda bırakır (oturum yenilemesi ve `Set-Cookie` yok); service worker `/api/**`'a dokunmaz.
- Gizlilik ve günlükler: belirteç adres yolunda olduğu için route hiçbir şeyi adresle birlikte loglamaz; hata günlüğüne yalnız `[api/v1/calendar] rpc_failed <kod>` ya da hata adı yazılır. Sentry temizleyicisi `lmc_…` geçen her metni (istek adresi, span verisi, işlem adı, breadcrumb) filtreler; dinamik segmentin adı bilerek `[feed]`dir (temizleyici "token" geçen metni sildiği için işlem adı `GET /api/v1/calendar/[feed]` okunur kalır). Ürün olayı (`product_events`) yazılmaz; uygulamada sunucu tarafı analitik yok. Cevap `no-store`'dur (CDN, vekil ve tarayıcı saklamaz; adres kapatılınca eski içerik hiçbir önbellekte kalmaz) ve arama motorlarına kapalıdır.
- Kalan risk: Vercel'in kendi istek günlükleri yolu (belirteç dahil) kaydeder; bu günlükleri yalnız proje sahibi görür. Takvim sağlayıcısı (Google) adresi ve görev başlıklarını saklar: bu, özelliğin kendisidir. Belirteç route'tan PostgREST'e istek gövdesinde gider (kişisel API anahtarı gibi); Postgres hata günlüğü parametre yazacak biçimde ayarlanırsa orada görünebilir, varsayılanda yazılmaz.

### Tehdit modeli

- Adres sızarsa: bilen herkes son 30 gün ve önümüzdeki bir yılın görev başlıklarını ve saatlerini okuyabilir (açıklama, etiket ve hesap bilgisi yok). Yazma, düzenleme, silme yapılamaz. "Yeni adres al" ya da "Adresi kapat" anında etkilidir; "Son okunma" beklenmedik okumayı fark etmeye yarar. Panel adresi kimseyle paylaşmamayı söyler.
- RPC doğrudan çağrılırsa (anon anahtarı herkese açıktır): geçerli belirteç olmadan `42501`; geçerli belirteçle route'la aynı sınırlar.
- Veritabanı okunursa: özetler belirtece geri çevrilemez ve RPC'ye kimlik olarak verilemez.
- Oturum çalınırsa: saldırgan bir adres üretip oturum bittikten sonra da görevleri okumaya devam edebilir. Ayarlar'daki "Adres açık" durumu ve son okunma bunu gösterir; kapatmak ya da yenilemek erişimi keser. Oturum zaten bütün verileri okuma yetkisi verdiği için yeni bir yetki açılmaz, yalnız süresi uzar.

## Kurulum (Google Takvim)

Ayarlar > AI > Bağlantılar > "Takvim adresi" paneli aynı adımları gösterir. Adımlar ve menü adları Google Takvim Yardım'ından doğrulandı (support.google.com/calendar/answer/37100, answer/6261951; Türkçe arayüz, 2026-11-16):

1. Panelde "Adres oluştur"a bas ve adresi kopyala (yalnız bir kez gösterilir).
2. Bilgisayarda calendar.google.com'u aç. Google'a göre yeni bir takvime abone olmak için masaüstü web tarayıcısı gerekir; Android, iPhone ve iPad'deki Google Takvim uygulamasında abone olunamaz.
3. Soldaki "Diğer takvimler"in yanındaki + ("Başka bir takvim ekle") düğmesine bas, "URL ile"yi seç, adresi yapıştır, "Takvim ekle"ye bas. Takvim "Diğer takvimler" altında görünür.
4. Telefonda görünmezse Google Takvim uygulamasında menü > "Ayarlar" > takvim > "Senkronizasyon"u aç. Google Yardım bu ayarı birincil olmayan takvimler için anlatıyor; URL ile eklenen takvimde aynı ayarın çıktığı bir cihazda doğrulanmadı.

Apple Takvim ("Abone olunan takvim"), Outlook ("İnternetten takvim ekle / abone ol") ve diğerleri aynı adresi kabul eder.

Yenileme gecikmesi: Google, URL ile eklenen takvimleri kendi zamanlamasıyla okur ve süreyi bugünkü yardım sayfasında belirtmiyor. Üçüncü taraf kaynaklar Google'ın daha önce "12 saate kadar" yazdığını ve gözlenen gecikmenin 12-24 saat olabildiğini aktarıyor; elle yenileme yolu yok. Yani beslemedeki değişiklik Google'da anlık değildir; panel bunu "birkaç saat sonra, bazen daha geç" diye söyler. Anlık eşitleme gerekiyorsa yol, Google Takvim bağlantısıyla ayrı bir "LumiMate" takvimine tek yönlü yazmaktır (bu belgenin kapsamı dışında).

## Doğrulananlar ve doğrulanmayanlar

- Birim testleri (üretici, route, görünüm), pgTAP (yetkiler, belirteç, aralık, sahiplik, sınır, hız sınırı, yenileme/kapatma) ve yerel uçtan uca deneme (izole yerel Supabase yığını + `next dev`: Ayarlar'dan adres oluştur → adres okunur, geçerli iCalendar, açıklama dışarı çıkmaz → yenile → eski adres 404 → kapat → 404).
- Doğrulanmadı: Google Takvim'in bu adrese gerçekten abone olup görevleri gösterdiği, Android Google Takvim uygulamasında ve widget'ında görünmesi, gerçek yenileme süresi, Apple/Outlook davranışı ve 404 alan aboneliğin eski etkinlikleri silip silmediği. Bunlar canlıya çıktıktan sonra gerçek hesapla denenmeli.

## Yayın

1. Migration'ı (`20261116120000_add_calendar_feeds`) hosted'a uygula; sonra merge et. Migration geriye uyumludur: yeni bir tablo ve fonksiyonlar ekler, mevcut nesnelere dokunmaz (yalnız `app_api` şemasının anon kullanım yetkisini yeniden verir).
2. Yeni env yok.
3. Canlıda bir kez dene: adres oluştur, `curl -i https://<uygulama-adresi>/api/v1/calendar/<belirteç>.ics` 200 ve `text/calendar` dönmeli; Google Takvim'e bilgisayardan ekle ve birkaç saat sonra telefonda kontrol et.
