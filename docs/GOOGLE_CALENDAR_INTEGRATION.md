# Google Takvim Entegrasyonu

Son güncelleme: 2026-11-13

Asistanın Google Takvim bağlantısının kanonik belgesi: akış, kapsamlar, token saklama, hata durumları, güvenlik ve kurulum. Görevlerin takvim uygulamalarına salt-okunur abonelikle düşmesi (OAuth'suz "Takvim adresi") ayrı bir özelliktir: `CALENDAR_FEED.md`. Araç sisteminin genel kuralları `AI_TOOL_CALLING_PLAN.md`, kararların gerekçesi `DECISIONS.md` > AI, env ve hosted durumu `ENVIRONMENT_STATUS.md`, elle doğrulama listesi `AI_QA_PLAYWRIGHT.md` içindedir. Kullanıcıya gösterilen gizlilik metni `apps/web/app/gizlilik/page.tsx` (`https://app.lumimateai.com/gizlilik`); kapsam, saklama ya da sağlayıcı değişirse o sayfa da güncellenir.

Durum (2026-11-13): kod `main`'de (#71, #72). İki migration (`20261111160000_create_ai_tool_calls`, `20261111160100_add_google_calendar_connections`) hosted'da. GCP projesi `lumimate-takvim`: Branding (ana sayfa, `/gizlilik`, yetkili alan adı `lumimateai.com`) dolu, yayın durumu "In production"; uygulama Google doğrulamasından geçmedi, bu yüzden 100 kullanıcı tavanı geçerli. Dört env Vercel Production'da tanımlı. 2026-11-13'te gerçek Google hesabıyla bağlantı kuruldu ve çalıştı. Asistanın takvim okuma/yazma araçları gerçek hesapta henüz denenmedi.

Kod: `apps/web/lib/integrations/google-calendar/` (OAuth, şifreleme, REST istemcisi, temizleme), `apps/web/app/api/integrations/google-calendar/` (route'lar), `apps/web/lib/ai/tools/calendar.ts` (asistan araçları), `apps/web/components/settings/Calendar*` (Ayarlar arayüzü). Migration `20261111160100_add_google_calendar_connections`.

## Özet

- Okuma: kullanıcının Google'da görünen bütün takvimleri. Yazma (oluştur, değiştir, sil) her zaman onay kartıyla.
- Davetli eklenmez; bütün yazmalar `sendUpdates=none` ile gider, kimseye e-posta gitmez.
- Eşitleme ya da webhook yok: takvim yalnız asistan istediğinde okunur. Uygulamada ayrı bir takvim ekranı yoktur.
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

Kes: `DELETE /api/integrations/google-calendar` (aynı köken + oturum). Refresh token çözülür ve Google'da iptal edilir (`400 invalid_token` zaten geçersiz sayılır), ardından satır silinir: `{ revoked, revokeAttempted, deleted }`. İptal başarısız olsa da satır silinir; arayüz bu durumda Google hesap izinleri sayfasını (`https://myaccount.google.com/permissions`) gösterir. "Yeniden bağlanmalı" durumunda token zaten silinmiştir (`revokeAttempted: false`); satır "Bağlantıyı kaldır" ile silinir.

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

## Güvenlik

- Takvim metni (başlık, not, konum, takvim adı) güvenilmeyen harici içeriktir. Modele yalnız `sanitize.ts` görünümüyle gider: HTML ayıklanır, bağlantılar `[bağlantı]`, e-postalar `[e-posta]` olur; katılımcı e-postası, `htmlLink`, konferans, ek ve `extendedProperties` taşınmaz; katılımcılar yalnız sayıdır; boyut tavanlıdır. Sonuç `trust: "untrusted_external"` zarfındadır ve okunduğu tur kirlenir: sonraki yazmalar onaya düşer. Okunan turun cevabı işaretlenir; sonraki turlar bu cevap sohbet geçmişi penceresinde (son 10 mesaj) kaldıkça onaylı yazar ama işareti zincirlemez (`AI_TOOL_CALLING_PLAN.md` > Yazma politikası). Temizleme yönerge enjeksiyonunu tek başına önlemez; asıl koruma her takvim yazmasının onaylı olması ve kartın kullanıcının gördüğü işi aynen çalıştırmasıdır.
- CSRF: `POST .../connect` ve `DELETE` isteğin `Origin` başlığını ister (isteğin kendi kökeni ya da dönüş adresinin kökeni; `lib/security/same-origin.ts`). Dönüşte koruma şifreli durum çerezidir: HttpOnly, SameSite=Lax (Google'dan dönüş üst düzey GET gezinmesidir), `Path` yalnız dönüş yolu, https'te `__Secure-` önekli ve Secure, 10 dk, tek kullanımlık; `state` sabit zamanlı karşılaştırılır, oturum çerezdeki `uid` ile eşleşmelidir.
- PKCE: `config.ts` içindeki `GOOGLE_CALENDAR_USE_PKCE = true` sabiti (env değil). Google'ın web sunucusu rehberi `code_challenge`'ı web client için ayrıca belgelemiyor; OpenID discovery belgesi S256 desteğini ilan ediyor. Google reddederse (yetki dönüşünde ya da token takasında `invalid_request`; loglarda `authorization_failed` / `token_exchange_failed` nedeni) sabit `false` yapılıp yeniden deploy edilir; state, çerez ve client secret korumaları sürer.
- Dönüş adresi env'den okunur, `Host` başlığından türetilmez; Ayarlar'a yönlendirme aynı kökeni kullanır. Dönüş cevabı `Cache-Control: no-store` ve `Referrer-Policy: no-referrer` taşır.
- id_token imza doğrulamadan okunur: yalnız Google'ın token uç noktasından, TLS üzerinden ve client secret'lı istekle alındığı için. `iss` ve `aud` yine denetlenir. Başka kaynaktan gelen id_token için kullanılmaz.
- Loglara yalnız sabit olay/neden kodları yazılır; kod, state, token, client secret ve e-posta yazılmaz; Google'ın `error_description`'ı okunmaz. Sentry scrubber `code`, `state`, `code_verifier`, `code_challenge` sorgu değerlerini gizler (`SENTRY_MONITORING.md`). Yapılandırma nesnesi loglanırsa yalnız gizli olmayan alanlar görünür.

## Kurulum (kullanıcının yapacakları)

Sıra: hosted migration'lar → GCP → Vercel → deploy → kontrol (migration ve env durumu `ENVIRONMENT_STATUS.md`).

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

Bilinen sınırlar:

- Eşitleme/webhook yok; uygulama içinde takvim görünümü yok.
- Kullanıcı başına tek Google hesabı; başka hesaba bağlanmak eskisinin yerini alır.
- Seri ana kaydı değiştirilemez/silinemez; tekrar türleri basit.
- Toplu yeniden şifreleme aracı yok (anahtar döndürme ilk kullanımda ilerler).
- Ham `args` ve `undo` (takvim kimliği, yazılan metin, değiştirilen etkinliğin eski başlığı/konumu) tembel temizlikle silinir (`AI_TOOL_CALLING_PLAN.md` > Bilinen sınırlar).
