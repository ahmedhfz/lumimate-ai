# Google Takvim Entegrasyonu

Son güncelleme: 2026-11-17

Google Takvim bağlantısının kanonik belgesi: akış, kapsamlar, token saklama, hata durumları, güvenlik, asistan araçları, Plan ve Bugün'deki salt-okunur etkinlikler ve kurulum. Görevlerin takvim uygulamalarına salt-okunur abonelikle düşmesi (OAuth'suz "Takvim adresi") ayrı bir özelliktir: `CALENDAR_FEED.md`. Araç sisteminin genel kuralları `AI_TOOL_CALLING_PLAN.md`, kararların gerekçesi `DECISIONS.md` > AI, env ve hosted durumu `ENVIRONMENT_STATUS.md`, elle doğrulama listesi `AI_QA_PLAYWRIGHT.md` içindedir. Kullanıcıya gösterilen gizlilik metni `apps/web/app/gizlilik/page.tsx` (`https://app.lumimateai.com/gizlilik`); kapsam, saklama ya da sağlayıcı değişirse o sayfa da güncellenir.

Durum (2026-11-13): kod `main`'de (#71, #72). İki migration (`20261111160000_create_ai_tool_calls`, `20261111160100_add_google_calendar_connections`) hosted'da. GCP projesi `lumimate-takvim`: Branding (ana sayfa, `/gizlilik`, yetkili alan adı `lumimateai.com`) dolu, yayın durumu "In production"; uygulama Google doğrulamasından geçmedi, bu yüzden 100 kullanıcı tavanı geçerli. Dört env Vercel Production'da tanımlı. 2026-11-13'te gerçek Google hesabıyla bağlantı kuruldu ve çalıştı. Asistanın takvim okuma/yazma araçları gerçek hesapta henüz denenmedi.

Durum (2026-11-17): Plan ve Bugün'de etkinlik gösterimi `feat/takvim-etkinlikleri` dalında; migration `20261117110000_add_google_calendar_display_calendars` hosted'a uygulanmadı. Gerçek Google hesabıyla denenmedi (Google çağrıları testlerde sahte; ekranlar sahte veriyle çizildi).

Kod: `apps/web/lib/integrations/google-calendar/` (OAuth, şifreleme, REST istemcisi, temizleme), `apps/web/app/api/integrations/google-calendar/` (route'lar), `apps/web/lib/ai/tools/calendar.ts` (asistan araçları), `apps/web/components/settings/Calendar*` (Ayarlar arayüzü), `apps/web/lib/features/calendar/` (Plan ve Bugün'ün etkinlik katmanı), `apps/web/components/dashboard/calendar/` (etkinlik satırı, Bugün bölümü, ayrıntı paneli). Migration'lar `20261111160100_add_google_calendar_connections`, `20261117110000_add_google_calendar_display_calendars`.

## Özet

- Okuma: kullanıcının Google'da görünen bütün takvimleri. Yazma (oluştur, değiştir, sil) her zaman onay kartıyla.
- Davetli eklenmez; bütün yazmalar `sendUpdates=none` ile gider, kimseye e-posta gitmez.
- Seçili takvimlerin etkinlikleri Plan'da (hafta, ay, gün ajandası) ve Bugün'de görevlerin yanında salt okunur görünür (aşağıda "Plan ve Bugün'de etkinlikler"). Etkinlikler veritabanına kopyalanmaz; ekran açıkken kullanıcının oturumuyla Google'dan okunur ve yalnız cihazda önbelleğe alınır. Arka plan eşitlemesi ya da webhook yok.
- Bağlantı girişte kullanılan Google OAuth client'ından AYRI bir GCP projesindeki ayrı "Web application" client'ıyla kurulur. Supabase'in Google girişine ve `provider_token` yoluna dokunulmaz.
- Özellik dört env değişkeni birlikte ve geçerli tanımlıysa açıktır; değilse kapalıdır: Ayarlar'da bölüm görünmez, asistana takvim aracı sunulmaz, route'lar 404 döner (durum okuması `enabled: false`).

## Akış

Bağla:

1. Ayarlar > AI > Bağlantılar > "Bağla": kısa bilgilendirme paneli (Lumi'nin ne yapıp yapmadığı; Google'da incelenmemiş uygulama uyarısı ve iki takvim izni). "Google'a devam et".
2. İstemci `POST /api/integrations/google-calendar/connect` çağırır (aynı köken + oturum). Cevap `{ url }`, ayrıca şifreli durum çerezi (`{ state, verifier, uid, iat }`, 10 dk). CSP `form-action 'self'` olduğu için form değil fetch + `location.assign(url)` kullanılır.
3. Google yetki ekranı: `response_type=code`, `access_type=offline`, `prompt=consent select_account` (her bağlanışta refresh token gelsin ve hesap seçilebilsin), `include_granted_scopes=false`, `state`, PKCE S256.
4. Dönüş `GET /api/integrations/google-calendar/callback`, sırasıyla: çerez + `state` (sabit zamanlı karşılaştırma) → Google hatası (`access_denied` → `denied`) → o anki oturum çerezdeki `uid` ile eşleşmeli (eşleşmezse kod hiç takas edilmez: `account_mismatch`) → kod takası (client secret + PKCE verifier) → zorunlu kapsamlar (eksikse token iptal edilir, kayıt yapılmaz) → refresh token zorunlu → id_token'dan `sub` ve e-posta → şifreli kayıt (`save_google_calendar_connection`, kullanıcı başına tek satır, upsert) → farklı bir Google hesabına geçildiyse eski hesabın token'ı best-effort iptal edilir.
5. Sonuç her durumda `303` ile `/dashboard/settings?tab=ai&calendar=<sonuç>` adresine döner; durum çerezi silinir. Ayarlar sonucu bir kez toast olarak gösterir ve parametreyi adresten siler.

Durum: `GET /api/integrations/google-calendar` (oturum) → `{ enabled, status: "not_connected" | "active" | "needs_reauth", email, lastError }`; şifreli metin hiç dönmez.

Kes: `DELETE /api/integrations/google-calendar` (aynı köken + oturum). Refresh token çözülür ve Google'da iptal edilir (`400 invalid_token` zaten geçersiz sayılır), ardından satır silinir: `{ revoked, revokeAttempted, deleted }`. İptal başarısız olsa da satır silinir; arayüz bu durumda Google hesap izinleri sayfasını (`https://myaccount.google.com/permissions`) gösterir. "Yeniden bağlanmalı" durumunda token zaten silinmiştir (`revokeAttempted: false`); satır "Bağlantıyı kaldır" ile silinir. Satırla birlikte Plan/Bugün takvim seçimi de silinir; istemci kesme başarılı olunca `CALENDAR_CHANGED_EVENT` yayar ve cihazdaki etkinlik önbelleği silinir (başka cihazlar bir sonraki okumada "bağlı değil" cevabıyla siler).

## Kapsamlar

İstenen: `openid`, `email`, `https://www.googleapis.com/auth/calendar.events`, `https://www.googleapis.com/auth/calendar.calendarlist.readonly`.

- Zorunlu: iki takvim kapsamı. Ayrıntılı izinlerde (granular consent) biri verilmezse bağlantı kurulmaz (`scope_missing`); token yenilenirken eksik çıkarsa bağlantı `needs_reauth` olur.
- `openid email` yalnız kimlik (`sub`) ve gösterim e-postası içindir. Kimlik anahtarı `sub`'dır; e-posta değişebilir.

## Token saklama

- Refresh token uygulama sunucusunda AES-256-GCM ile şifrelenir. Anahtar `INTEGRATION_TOKEN_KEY` (32 bayt, base64). AAD `gcal:v1:<user_id>`: şifreli metin başka kullanıcının satırına taşınırsa çözülmez. Biçim `v1.<kid>.<iv>.<tag>.<ct>`; `kid` anahtarın SHA-256 özetinin ilk 8 hex karakteridir.
- Tablo `app_private.google_calendar_connections`: bütün Data API rollerine kapalıdır; erişim yalnız oturum sahibinin kendi satırına dokunan security definer RPC'lerle olur (`get_google_calendar_status`, `get_google_calendar_credentials`, `save_google_calendar_connection`, `replace_google_calendar_token`, `mark_google_calendar_needs_reauth`, `delete_google_calendar_connection`). Service-role ve Supabase Vault kullanılmaz. Kullanıcı kendi şifreli metnini RPC ile okuyabilir; sunucu anahtarı olmadan işe yaramaz.
- Durumlar: `active` (şifreli token ve `key_id` dolu) ve `needs_reauth` (token silinmiş; e-posta ve kapsamlar gösterim için kalır). `last_error` yalnız `invalid_grant`, `scope_missing`, `decrypt_failed` olabilir.
- Access token saklanmaz: tur (istek) boyunca bellekte tutulur, süresine 60 sn kala yenilenir; eşzamanlı yenilemeler birleşir.
- Google yenilemede yeni refresh token döndürürse ya da kayıt önceki anahtarla şifreliyse yeni değer compare-and-swap ile yazılır; arada yenilenmiş ya da silinmiş bağlantı ezilmez. `needs_reauth` işaretlemesi de turun okuduğu şifreli metne bağlıdır.
- OAuth durum çerezi aynı ana anahtardan HKDF ile türetilen ayrı bir anahtarla şifrelenir; refresh token şifreli metniyle karıştırılamaz.

### Anahtar döndürme sırası

1. Yeni anahtar üretilir (komut aşağıda).
2. Aynı deploy'da `INTEGRATION_TOKEN_KEY` = yeni anahtar, `INTEGRATION_TOKEN_KEY_PREVIOUS` = eski anahtar tanımlanır.
3. Her bağlantı ilk kullanımda (asistan takvime eriştiğinde) önceki anahtarla çözülür, yeni anahtarla yeniden şifrelenip CAS ile yazılır. Toplu yeniden şifreleme aracı yoktur.
4. `_PREVIOUS` ancak bütün `active` satırlar yeni anahtara geçince kaldırılır. Kontrol (SQL editörü): `select key_id, count(*) from app_private.google_calendar_connections where status = 'active' group by 1;`
5. Eski anahtarla kalmış satır `_PREVIOUS` kalkınca çözülemez: bağlantı `needs_reauth` (`decrypt_failed`) olur, kullanıcı yeniden bağlanır; o token Google'da iptal edilemediği için izin Google izinler sayfasından kaldırılır. `INTEGRATION_TOKEN_KEY`'i `_PREVIOUS` olmadan değiştirmek bütün bağlantılar için aynı sonucu doğurur.
6. Durum çerezi her zaman güncel anahtarla açılır: döndürme anında süren bağlanma akışı (10 dk) `error` ile döner, yeniden denenir.

## Hata durumları

Bağlanma sonucu (`?calendar=`):

| Sonuç | Ne zaman |
| --- | --- |
| `connected` | Kayıt yazıldı |
| `denied` | Kullanıcı Google'da izin vermedi (`access_denied`) |
| `scope_missing` | İki takvim kapsamından biri verilmedi; token iptal edildi, kayıt yok |
| `account_mismatch` | Dönüşteki LumiMate oturumu akışı başlatan kullanıcı değil; kod takas edilmedi |
| `error` | Çerez/state yok, eşleşmiyor ya da süresi geçti; diğer Google hataları; kod yok; takas başarısız; refresh token ya da geçerli id_token gelmedi; kayıt yazılamadı |

Kullanımda:

- `invalid_grant` (kullanıcı izni kaldırdı, token düştü) → `needs_reauth` (`invalid_grant`); çözülemeyen kayıt → `needs_reauth` (`decrypt_failed`); yenilemede kapsam eksik → `needs_reauth` (`scope_missing`). Üçünde asistan "bağlantıyı Ayarlar › AI › Bağlantılar'dan yenile" der (`calendar_reauth`), turun kalanında Google'a gidilmez.
- Ağ hatası, zaman aşımı, Google 5xx ve client yapılandırma hatası (`invalid_client`) geçici sayılır (`calendar_unavailable`); kullanıcının bağlantısına dokunulmaz.
- API'de 401 işlem başına bir kez token yenileyip yeniden denenir; yine 401 ya da kapsam yetersiz 403 → `calendar_reauth`. 429 ve hız sınırı 403'ü `Retry-After` ile (en çok 2 sn) bir kez beklenir; 5xx yalnız idempotent isteklerde bir kez tekrarlanır.
- Araç hata kodları ve kart metinleri: `calendar_not_connected`, `calendar_reauth`, `calendar_forbidden`, `calendar_read_only`, `calendar_conflict`, `calendar_rate_limited`, `calendar_unavailable`, ayrıca ortak `stale_record`, `not_found`, `unknown_ref`, `invalid_input` (`lib/ai/tools/action-view.ts`).

## Araçlar

Liste ve onay/geri alma tablosu `AI_TOOL_CALLING_PLAN.md` > Araçlar. Takvime özgü kurallar:

- Sunulma: özellik açık ve bağlantı `active`. Durum tur başına bir kez okunur; bağlı değilse ya da yenilenmeliyse sohbet bağlamına tek satırlık not girer.
- Okuma: Google'da görünen (seçili) ya da ana takvimler. Etkinlik listesi en çok 31 gün, sorgu başına 10 takvim, 50 etkinlik; notlar listede yoktur (`hasNotes`), `calendar_get_event` kısaltılmış notu verir. Boş zaman her gün varsayılan 09:00–18:00 arasında, şu andan sonra en çok 10 aralık; "meşgul" işaretli tüm gün etkinlikleri hesaba katılmaz (sonuçta uyarı olarak söylenir).
- Oluşturma: takvim verilmezse ana takvim; yalnız sahip/yazar yetkili takvime. Saatli etkinlikte bitiş yoksa 1 saat varsayılır ve kartta yazar. Basit tekrar: günlük, haftalık (seçili günler), aylık; bitiş `until` ya da `count` (2–365); ham RRULE kabul edilmez. Etkinliğe `extendedProperties.private.lumimate = "1"` yazılır. Etkinlik kimliği eylem kimliğinden türetilir (çift onay çift etkinlik açmaz).
- Değiştirme ve silme: yalnız kullanıcının düzenleyebildiği etkinlik (yazılabilir takvim, kilitli değil; kullanıcı organizatör ya da etkinlikte `guestsCanModify` açık). Katılımcılı etkinlik onayla değiştirilebilir/silinebilir; kart kaç katılımcının takviminde değişeceğini ve kimseye e-posta gitmeyeceğini söyler. Tekrarlayan serinin ana kaydı değiştirilemez/silinemez; yalnız tek tekrar. Yazma etag (`If-Match`) ile yapılır: kart hazırlandıktan sonra etkinlik değiştiyse `stale_record`.
- Not: `notes` mevcut notu tamamen değiştirir (kartta uyarı; toplantı bağlantıları silinebilir), `append_notes` sonuna ekler.
- Geri al: oluşturma → etkinlik silinir; değiştirme → önceki başlık, zaman ve konum geri yazılır. İkisi de etkinlik sonradan değiştiyse reddedilir. Silme, tekrarlı oluşturma ve not değişikliği geri alınamaz (kartta yazar).
- Saat dilimi sabit `Europe/Istanbul`.

## Plan ve Bugün'de etkinlikler

Davranış:

- Bağlantı `active` iken seçili takvimlerin etkinlikleri görünür: Plan'ın gün ajandasında görevlerle saat sırasıyla (tüm gün olanlar başta), hafta panosunda (≥768) ince çerçeveli çip, hafta şişelerinde ve telefondaki ay ızgarasında rakam kutusunun köşesinde küçük halka, ≥768 ay hücresinde "N etkinlik"; Bugün'de "Takvimde" bölümü (biten saatli etkinlik düşer, süren "Şimdi" taşır, ilk üç satır, kalanı Plan'ın bugününe gider). Satıra dokununca ayrıntı paneli: başlık, zaman, takvim, konum, tekrar, yanıt durumu ve "Google Takvim'de aç". Görsel kurallar `DESIGN_SYSTEM.md` > Ekran Kuralları.
- Etkinlikler görev değildir: görev sayısına, yüzdeye, tempoya, seriye, "Bu hafta" şişelerine ve "Sıradaki" seçimine girmez; tamamlanmaz, düzenlenmez.
- Bağlı değilken ekranlar bugünkü gibidir, hiçbir yerde dürtme yoktur (bağlanma Ayarlar'dadır). "Yeniden bağlanmalı" durumunda etkinlikler gizlenir ve yalnız Plan ajandasının altında tek satırlık sakin not ve Ayarlar bağlantısı durur.
- Ayarlar > AI > Bağlantılar'da bağlıyken "Plan ve Bugün" satırı ve takvim seçimi paneli (liste o an Google'dan okunur; en çok 10; varsayılan birincil takvim; hepsi kaldırılırsa etkinlik gösterilmez).

Mimari:

- `POST /api/integrations/google-calendar/events { from, to }` (aynı köken + oturum; en çok 62 gün). Kullanıcının oturumu ve şifreli refresh token'ıyla (mevcut `createGoogleCalendarAuth`) seçili takvimler paralel okunur (`listDisplayEvents`): `singleEvents=true` (tekrarlar tek tek), `orderBy=startTime`, `timeZone=Europe/Istanbul`, sayfa 250, takvim başına en çok 4 sayfa, toplam en çok 1500 etkinlik (`truncated`). Cevap `{ enabled, status, events, calendars, partial, truncated, hidden }`. Bağlı değilken ya da hiçbir takvim seçili değilken Google'a gidilmez.
- Takvim seçimi `app_private.google_calendar_connections.display_calendar_ids` kolonundadır (null = birincil, `[]` = hiçbiri, en çok 10). RPC'ler `get_google_calendar_display_settings` (durum + seçim; şifreli metin ve e-posta yok) ve `set_google_calendar_display_calendars` (kırpar, tekrarları atar, boşluk/kontrol karakterli kimliği reddeder). Bağlantı silinince seçim satırla gider; başka bir Google hesabına bağlanılınca (google_sub değişir) tetikleyici seçimi varsayılana döndürür.
- `POST /api/integrations/google-calendar/calendars` (liste + seçim; Google'a gider) ve `PUT` aynı yol `{ calendarIds: string[] | null }` (yalnız veritabanı; kimlikler biçim olarak denetlenir, listede olmayan takvim etkinlik okumasında atlanır). Yalnız meşgul/boş bilgisi verilen takvim (`freeBusyReader`) listelenmez.
- Google iki POST okumasında da POST'tur: kota harcatır ve tarayıcı aynı kökenli GET'te Origin göndermez (köken denetimi yapılamaz).

Saklanan ve taşınan alanlar:

- Google'dan kısmi yanıtla (`fields`) yalnız `id, status, summary, location, start, end, recurringEventId, transparency, eventType, attendees(self,responseStatus), htmlLink` istenir; `maxAttendees=1` ile katılımcı listesinde yalnız kullanıcının kendisi gelir. Not (açıklama), katılımcı e-postaları, düzenleyici, konferans ve ekler Google'dan hiç alınmaz.
- İstemciye giden etkinlik: kimlik, takvim kimliği, başlık (düz metin, en çok 300), tüm gün mü, başlangıç/bitiş (İstanbul tarihi ve saati), konum (düz metin, en çok 300), Google bağlantısı (yalnız `https://www.google.com` / `calendar.google.com`), tekrar mı, yanıt kesin değil mi. Takvim adları ayrı listededir.
- İptal edilen etkinlik, kullanıcının reddettiği davet ve çalışma yeri işaretleri (`eventType: workingLocation`) gelmez. Aynı etkinlik iki seçili takvimde görünüyorsa bir kez (seçimdeki ilk takvim).
- Veritabanı etkinlik saklamaz. İstemci son okumayı cihazdaki okuma önbelleğine yazar (IndexedDB, `calendar-events:<from>:<to>`, kullanıcıya bağlı anahtar; çıkışta silinir, 45 günden eskisi açılışta silinir). Etkinlik metni log'a, Sentry'ye ve `product_events`'e yazılmaz; route yalnız sabit hata kodu loglar.

Tazelik ve çevrimdışı (`lib/features/calendar/calendar-events-store.ts`):

- Ekran açılınca cihazdaki son liste hemen gösterilir; 5 dakikadan eskiyse arka planda okunur (ekran beklemez, görevlerin yüklenmesini de geciktirmez). Plan ve Bugün aynı ay aralığını kullandığı için bu ayda tek okuma iki ekrana yeter.
- Sekmeye dönünce, bağlantı gelince ve sekme görünürken dakikada bir yalnız eskimiş aralıklar okunur; başarısız okuma 1 dakika dolmadan tekrarlanmaz, gösterilen veri kalır. Çevrimdışıyken istek atılmaz, son bilinen etkinlikler görünür.
- Bağlı değil / yenilenmeli cevabı gelince bellek ve cihazdaki etkinlikler silinir; bu durum 30 dakika yeniden sorulmaz (bağlı olmayan kullanıcı için dakikalık istek yok). Özellik kapalıysa (env yok) oturum boyunca sorulmaz.
- `CALENDAR_CHANGED_EVENT` (`lib/events.ts`) beklemeyi bozar: asistanın takvim eylemi uygulanınca ya da geri alınınca (`action-model.ts` `eventsForDomains`; cihaz önbelleği de silinir), Ayarlar'da seçim kaydedilince, bağlantı kesilince ve OAuth dönüşü `connected` olunca açık aralıklar hemen yeniden okunur. Başka cihaz en geç 5 dakikada (açıkken) güncellenir.

Gün sınırları (saat dilimi sabit `Europe/Istanbul`; Google saatleri `timeZone` ile İstanbul'a çevirir, başka saat diliminde oluşturulan etkinlik doğru güne düşer):

- Tüm gün etkinlik başlangıç gününden (Google'ın hariç bitişinden bir önceki) son gününe kadar her günde "Tüm gün"; çok günlüde "Tüm gün · 20 – 22 Kasım".
- Gece yarısını geçen saatli etkinlik ilk günde başlangıç saatiyle ("23:00 – ertesi gün 01:30"), ertesi günde "Önceki günden · bitiş 01:30" olarak; tam 00:00'da biten etkinlik ertesi güne düşmez. Günü baştan sona kaplayan saatli etkinlik o günde "Devam ediyor" tüm gün satırıdır.

Hata durumları: Google kimlik hatası (`invalid_grant`, kapsam eksik, çözülemeyen kayıt) mevcut kurallarla bağlantıyı `needs_reauth` yapar ve cevap `status: "needs_reauth"` döner; Google 5xx, zaman aşımı ve hız sınırı 503 döner (istemci önbellekteki etkinlikleri gösterir, sonra yeniden dener); bir takvimin okunamaması diğerlerini durdurmaz (`partial`).

Elenen seçenekler (karar `DECISIONS.md`):

- Sunucuda `calendar_events` önbellek tablosu: etkinlik başlıklarını ilk kez veritabanında kalıcı tutmak (yeni gizlilik yüzeyi, saklama ve silme kuralları, gizlilik metni) karşılığında yalnız cihazlar arası ilk açılışı hızlandırırdı; cihazdaki önbellek tek cihazlı PWA kullanımında aynı işi görüyor. Arka plan eşitlemesi gelirse yeniden düşünülür.
- Zamanlanmış arka plan eşitlemesi (pg_cron → pg_net → sırla korunan Vercel route): kullanıcı oturumu olmadan bütün kullanıcıların şifreli token'larına erişen yeni bir yol, yeni Vault sırrı ve dar RPC'ler gerektirir. Etkinliklerin tek tüketicisi açık ekranlar olduğu ve ekran açılınca 5 dakikalık tazelik yettiği için somut ihtiyaç görülmedi. Bildirim (ör. "toplantın 10 dk sonra") ya da asistan bağlamı istenirse yeniden değerlendirilir.
- `syncToken` ile artımlı okuma: Google `timeMin`/`timeMax` ile birlikte kullanılamadığını ve 410 sonrası tam eşitleme gerektiğini belgeliyor; pencereli okuma birkaç kullanıcıda daha basit. `events.watch`: bildirim gövdesiz ve garantisiz, kanal yenileme işi ister.

## Güvenlik

- Takvim metni (başlık, not, konum, takvim adı) güvenilmeyen harici içeriktir. Modele yalnız `sanitize.ts` görünümüyle gider: HTML ayıklanır, bağlantılar `[bağlantı]`, e-postalar `[e-posta]` olur; katılımcı e-postası, `htmlLink`, konferans, ek ve `extendedProperties` taşınmaz; katılımcılar yalnız sayıdır; boyut tavanlıdır. Sonuç `trust: "untrusted_external"` zarfındadır ve okunduğu tur kirlenir: sonraki yazmalar onaya düşer. Okunan turun cevabı işaretlenir; sonraki turlar bu cevap sohbet geçmişi penceresinde (son 10 mesaj) kaldıkça onaylı yazar ama işareti zincirlemez (`AI_TOOL_CALLING_PLAN.md` > Yazma politikası). Temizleme yönerge enjeksiyonunu tek başına önlemez; asıl koruma her takvim yazmasının onaylı olması ve kartın kullanıcının gördüğü işi aynen çalıştırmasıdır.
- Plan ve Bugün'de gösterilen etkinlik metni modele hiç gitmez (asistan bağlamına eklenmez; eklenirse yukarıdaki `untrusted_external` kuralları gerekir). Arayüz metni düz metin olarak çizer (HTML yorumlanmaz); "Google Takvim'de aç" yalnız Google alan adlarına giden https bağlantısıdır (sunucu ve istemci ayrı ayrı denetler) ve `noopener noreferrer` ile yeni sekmede açılır.
- CSRF: `POST .../connect`, `POST .../events`, `/calendars` (POST/PUT) ve `DELETE` isteğin `Origin` başlığını ister (isteğin kendi kökeni ya da dönüş adresinin kökeni; `lib/security/same-origin.ts`). Dönüşte koruma şifreli durum çerezidir: HttpOnly, SameSite=Lax (Google'dan dönüş üst düzey GET gezinmesidir), `Path` yalnız dönüş yolu, https'te `__Secure-` önekli ve Secure, 10 dk, tek kullanımlık; `state` sabit zamanlı karşılaştırılır, oturum çerezdeki `uid` ile eşleşmelidir.
- PKCE: `config.ts` içindeki `GOOGLE_CALENDAR_USE_PKCE = true` sabiti (env değil). Google'ın web sunucusu rehberi `code_challenge`'ı web client için ayrıca belgelemiyor; OpenID discovery belgesi S256 desteğini ilan ediyor. Google reddederse (yetki dönüşünde ya da token takasında `invalid_request`; loglarda `authorization_failed` / `token_exchange_failed` nedeni) sabit `false` yapılıp yeniden deploy edilir; state, çerez ve client secret korumaları sürer.
- Dönüş adresi env'den okunur, `Host` başlığından türetilmez; Ayarlar'a yönlendirme aynı kökeni kullanır. Dönüş cevabı `Cache-Control: no-store` ve `Referrer-Policy: no-referrer` taşır.
- id_token imza doğrulamadan okunur: yalnız Google'ın token uç noktasından, TLS üzerinden ve client secret'lı istekle alındığı için. `iss` ve `aud` yine denetlenir. Başka kaynaktan gelen id_token için kullanılmaz.
- Loglara yalnız sabit olay/neden kodları yazılır; kod, state, token, client secret ve e-posta yazılmaz; Google'ın `error_description`'ı okunmaz. Sentry scrubber `code`, `state`, `code_verifier`, `code_challenge` sorgu değerlerini gizler (`SENTRY_MONITORING.md`). Yapılandırma nesnesi loglanırsa yalnız gizli olmayan alanlar görünür.

## Kurulum (kullanıcının yapacakları)

Sıra: hosted migration'lar → GCP → Vercel → deploy → kontrol (migration ve env durumu `ENVIRONMENT_STATUS.md`).

Plan ve Bugün'deki etkinlikler için ek kurulum yalnız migration'dır: `20261117110000_add_google_calendar_display_calendars` deploy'dan ÖNCE hosted'a uygulanır (yeni kod `get_google_calendar_display_settings` RPC'sini çağırır; migration yoksa etkinlik route'u 500 döner, ekranlar etkinliksiz çalışır). Yeni env, Vault sırrı, cron ya da GCP ayarı yoktur; mevcut kapsamlar (`calendar.events`, `calendar.calendarlist.readonly`) yeterlidir.

GCP konsolu:

1. Yeni bir proje açın (girişteki Google OAuth client'ının projesi değil; bu kurulumda `lumimate-takvim`). Faturalandırma hesabı bağlamayın.
2. APIs & Services > Library > "Google Calendar API" > Enable.
3. OAuth onay ekranı (Google Auth Platform):
   - Branding: uygulama adı ve destek e-postası; "App domain" altında ana sayfa `https://app.lumimateai.com`, gizlilik politikası `https://app.lumimateai.com/gizlilik`; yetkili alan adı (Authorized domains) `lumimateai.com`. Bu üçü olmadan uygulama yayına ("In production") alınamaz. Gizlilik sayfası girişsiz açılır (`apps/web/app/gizlilik`; `/privacy` oraya 308 ile yönlenir); ana sayfa oturumsuz kullanıcıyı giriş ekranına götürür ve giriş ekranının dibinde gizlilik bağlantısı vardır.
   - Audience: User type "External". Yayın durumu "In production" olmalı ("Publish app"). "Testing"de refresh token 7 günde düşer. Google doğrulaması yapılmaz (kişisel kullanım, 100 kullanıcıdan az): bağlanırken "Google bu uygulamayı doğrulamadı" uyarısı çıkar, "Gelişmiş" > devam edilir.
   - Data Access (kapsamlar): `openid`, `.../auth/userinfo.email`, `.../auth/calendar.events`, `.../auth/calendar.calendarlist.readonly`.
4. Clients > Create client > "Web application". Authorized redirect URIs (birebir):
   - `https://app.lumimateai.com/api/integrations/google-calendar/callback`
   - Yerel geliştirme için `http://localhost:3000/api/integrations/google-calendar/callback`
   JavaScript origins gerekmez (akış sunucu tarafında).
5. Client ID ve client secret'ı alın.

Anahtar üretme (32 bayt, base64):

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Vercel (yalnız Production scope; preview ve development'a eklenmez, orada özellik kapalı kalır):

```txt
GOOGLE_CALENDAR_CLIENT_ID
GOOGLE_CALENDAR_CLIENT_SECRET
GOOGLE_CALENDAR_REDIRECT_URI   https://app.lumimateai.com/api/integrations/google-calendar/callback
INTEGRATION_TOKEN_KEY
```

`INTEGRATION_TOKEN_KEY_PREVIOUS` yalnız anahtar döndürürken tanımlanır. Dördü birlikte tanımlanmalıdır; biri eksik ya da geçersizse (dönüş adresi https değil, yolu farklı, sorgu taşıyor; anahtar 32 bayt değil) özellik kapalı kalır ve `env:check:*` hata verir. Yerelde aynı dört değişken `.env.local`'a, dönüş adresi localhost olarak yazılır.

Kontrol:

- Ayarlar > AI'de "Bağlantılar" bölümü görünür; bağlanma `?calendar=connected` ile döner.
- Girişe dokunulmadığının kontrolü: Supabase Auth'taki Google provider ayarları ve giriş client'ının projesi değişmedi; çıkış yapıp "Google ile giriş" hâlâ çalışır (bağlantıyı kestikten sonra da).
- Elle doğrulama listesi: `AI_QA_PLAYWRIGHT.md` > Elle doğrulama.

## Bilinen sınırlar ve doğrulanmamış Google davranışları

Doğrulanmadı (gerçek Google hesabıyla hiç denenmedi):

- Web client'ta PKCE: Google'ın kabul edip etmediği (reddederse ne yapılacağı Güvenlik'te).
- Etag sabitliği: değiştirme ve geri al etag'e dayanır. Google etag'i kullanıcı düzenlemesi dışında da değiştirirse (ör. bir katılımcının yanıtı) geri al ya da onaylı değişiklik `stale_record` verir.
- Google Takvim kullanmayan davetliler: `sendUpdates=none` ile e-posta gitmediği için değişikliği ya da silmeyi hiç görmeyebilirler.
- Ayrı proje gerekçesi: Google'ın iptal uç noktasının izni proje düzeyinde kaldırdığı (giriş client'ıyla aynı projede takvim bağlantısını kesmek giriş iznini de düşürürdü) kararın dayanağıdır; denenmedi.
- "In production" + doğrulamasız uygulamada uyarı ekranı ve 100 kullanıcı sınırı; Google'ın refresh token'ı yenilemede döndürüp döndürmediği.
- Android PWA'da (WebAPK) Google'a gidip dönüşün uygulamaya mı, tarayıcı sekmesine mi düştüğü.
- Plan ve Bugün'deki etkinlikler: gerçek hesapta `fields` kısmi yanıtının ve `maxAttendees=1`'in beklenen alanları döndürmesi, doğum günü ve "ofis dışında" gibi etkinlik türlerinin görünümü, Android PWA'da "Google Takvim'de aç"ın uygulamayı mı tarayıcıyı mı açtığı, gerçek gecikme (token yenileme + liste + etkinlikler).

Bilinen sınırlar:

- Arka plan eşitlemesi/webhook yok: etkinlikler ekran açıkken (en çok 5 dakikalık önbellekle) okunur; başka cihazda yapılan değişiklik o cihaz açılınca gelir. Plan ve Bugün dışında (Gün Akışı, İlerleme) etkinlik gösterilmez.
- Gösterilen takvim en çok 10; takvim renkleri kullanılmaz (etkinlikler renksizdir). Etkinlik notu ve katılımcıları uygulamada görünmez ("Google Takvim'de aç").
- Kullanıcı başına tek Google hesabı; başka hesaba bağlanmak eskisinin yerini alır.
- Seri ana kaydı değiştirilemez/silinemez; tekrar türleri basit.
- Toplu yeniden şifreleme aracı yok (anahtar döndürme ilk kullanımda ilerler).
- Ham `args` ve `undo` (takvim kimliği, yazılan metin, değiştirilen etkinliğin eski başlığı/konumu) tembel temizlikle silinir (`AI_TOOL_CALLING_PLAN.md` > Bilinen sınırlar).
