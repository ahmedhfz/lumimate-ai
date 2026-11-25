# Google Takvim Entegrasyonu

Son güncelleme: 2026-11-23

Google Takvim bağlantısının kanonik belgesi: hesaplar ve veri modeli, akış, kapsamlar, token saklama, hata durumları, güvenlik, asistanın takvim ve Google Görevler (Google Tasks) araçları, Plan ve Bugün'deki salt-okunur etkinlikler ve kurulum. Görevlerin takvim uygulamalarına salt-okunur abonelikle düşmesi (OAuth'suz "Takvim adresi") ayrı bir özelliktir: `CALENDAR_FEED.md`. Araç sisteminin genel kuralları `AI_TOOL_CALLING_PLAN.md`, kararların gerekçesi `DECISIONS.md` > AI, env ve hosted durumu `ENVIRONMENT_STATUS.md`, elle doğrulama listesi `AI_QA_PLAYWRIGHT.md` içindedir. Kullanıcıya gösterilen gizlilik metni `apps/web/app/gizlilik/page.tsx` (`https://app.lumimateai.com/gizlilik`); kapsam, saklama, modele giden veri ya da sağlayıcı değişirse o sayfa da güncellenir.

## Durum

- Tek hesaplı bağlantı ve asistanın takvim araçları `main`'de (#71; gizlilik sayfası #72), Plan ve Bugün'deki etkinlikler `main`'de (#91). GCP projesi `lumimate-takvim`: Branding (ana sayfa, `/gizlilik`, yetkili alan adı `lumimateai.com`) dolu, yayın durumu "In production"; uygulama Google doğrulamasından geçmedi, bu yüzden 100 kullanıcı tavanı geçerli. 2026-11-13 kaydı: dört env Vercel Production'da tanımlı, gerçek Google hesabıyla bağlantı kuruldu ve çalıştı.
- Birden çok Google hesabı ve Google Görevler araçları (2026-11-23, `feat/coklu-google-hesap`): kod ve birim testleri hazır; pgTAP testleri CI'da koşar (yerelde yalnız taklit pgTAP ile koşuldu). Migration `20261123100000_google_calendar_multi_account` hosted'a uygulandı (2026-11-24, `ENVIRONMENT_STATUS.md`); GCP'de Google Tasks API açıldı ve `tasks` kapsamı Data Access'e eklendi (2026-11-25; aşağıda Kurulum). Gerçek Google hesabıyla denenmedi: Google çağrıları testlerde sahte, ekranlar sahte veriyle çizildi.
- Hosted migration durumu bu belgede tutulmaz (`ENVIRONMENT_STATUS.md`). Önceki takvim migration'larının hosted'da uygulanıp uygulanmadığı burada doğrulanmadı; uygulamadan önce `supabase migration list` ile bakılır.

Kod: `apps/web/lib/integrations/google-calendar/` (OAuth, şifreleme, hesap deposu, REST istemcisi, temizleme), `apps/web/lib/integrations/google-tasks/` (Google Tasks REST istemcisi ve temizleme), `apps/web/app/api/integrations/google-calendar/` (route'lar), `apps/web/lib/ai/tools/google-accounts.ts` (asistanın hesap durumu ve takma adları), `apps/web/lib/ai/tools/calendar.ts` (takvim araçları), `apps/web/lib/ai/tools/google-tasks.ts` (Google Görevler araçları), `apps/web/components/settings/Calendar*` (Ayarlar arayüzü), `apps/web/lib/features/calendar/` (Plan ve Bugün'ün etkinlik katmanı), `apps/web/components/dashboard/calendar/` (etkinlik satırı, Bugün bölümü, ayrıntı paneli). Migration'lar `20261111160100_add_google_calendar_connections`, `20261117110000_add_google_calendar_display_calendars`, `20261123100000_google_calendar_multi_account`.

## Özet

- Kullanıcı en çok 3 Google hesabı bağlayabilir. Her hesap ayrı bir Google izni ve ayrı şifreli refresh token'dır; biri varsayılan hesaptır (Ayarlar'dan değişir).
- Okuma: bütün hesapların Google'da görünen takvimleri. Yazma (oluştur, değiştir, sil) her zaman onay kartıyla; hesap ya da takvim söylenmezse varsayılan hesabın ana takvimine. Kart her zaman "Takvim: <ad> · <hesap e-postası>" der.
- Davetli eklenmez; bütün yazmalar `sendUpdates=none` ile gider, kimseye e-posta gitmez.
- Seçili takvimlerin etkinlikleri (bütün hesaplarda toplam en çok 10 takvim) Plan'da (hafta, ay, gün ajandası) ve Bugün'de görevlerin yanında salt okunur görünür (aşağıda "Plan ve Bugün'de etkinlikler"). Etkinlikler veritabanına kopyalanmaz; ekran açıkken kullanıcının oturumuyla Google'dan okunur ve yalnız cihazda önbelleğe alınır. Arka plan eşitlemesi ya da webhook yok.
- Google Görevler isteğe bağlı bir izindir: veren hesapta asistan görevleri listeler, ekler ve tamamlandı / yeniden açık işaretler (yazmalar onay kartıyla). Plan ve Bugün'de Google görevleri gösterilmez. İzin olmayan hesapta takvim aynen çalışır.
- Bağlantı girişte kullanılan Google OAuth client'ından AYRI bir GCP projesindeki ayrı "Web application" client'ıyla kurulur. Supabase'in Google girişine ve `provider_token` yoluna dokunulmaz.
- Özellik dört env değişkeni birlikte ve geçerli tanımlıysa açıktır; değilse kapalıdır: Ayarlar'da bölüm görünmez, asistana takvim ve Görevler aracı sunulmaz, route'lar 404 döner (hesap okuması `enabled: false`). Google Görevler'in ayrı env'i yoktur.

## Hesaplar ve veri modeli

Tablo `app_private.google_calendar_connections`; her satır bir Google hesabıdır. `20261123100000` aynı tabloyu evrimleştirdi: mevcut satırlar yerinde kaldı, kimlik aldı ve varsayılan oldu; şifreli token'lara ve takvim seçimine dokunulmadı.

| Kolon | Anlam |
| --- | --- |
| `id uuid` (birincil anahtar) | Hesap kimliği; hesap kimlikli bütün RPC ve route'lar bunu alır (TS'te `accountId`) |
| `user_id` | LumiMate kullanıcısı (FK, cascade) |
| `google_sub` | Google kullanıcı kimliği; `unique (user_id, google_sub)` |
| `google_email` | Gösterim e-postası (değişebilir; kimlik anahtarı `sub`'dır) |
| `is_default` | Kullanıcı başına tek varsayılan (kısmi tekil index `google_calendar_connections_one_default_idx`) |
| `created_at` | Hesabın ilk eklendiği an (yeniden bağlanmada değişmez); "en eski hesap" buna göre |
| `connected_at` | Son (yeniden) bağlanma |
| `scopes`, `status`, `last_error`, `refresh_token_ciphertext`, `key_id`, `display_calendar_ids` | Hesap başına (aşağıda Token saklama ve Plan ve Bugün) |

Kurallar (veritabanı uygular):

- Kullanıcı başına en çok 3 hesap; yeniden bağlanmalı hesaplar da sayılır. Aşılırsa `54000` (detail `account_limit`).
- Plan ve Bugün seçimi bütün hesaplarda toplam en çok 10 takvim. Sayım: `display_calendar_ids` null (= o hesabın birincil takvimi) 1, `[]` 0, dizi uzunluğu kadar. Aşılırsa `54000` (detail `display_calendar_limit`).
- İlk eklenen hesap varsayılan olur. Varsayılan hesap silinince kalan en eski hesap (`created_at`, sonra `id`) varsayılan olur.
- Yeni hesabın seçimi null'dır (birincil takvimi görünür); toplam zaten 10 ise `[]` (hiçbiri) ile başlar.
- Aynı Google hesabı yeniden bağlanınca o satır güncellenir (token, e-posta, kapsamlar); seçim ve varsayılanlık korunur.
- İki farklı LumiMate kullanıcısı aynı Google hesabını bağlayabilir (satırlar kullanıcıya göre ayrı).
- Hesap sayısını, varsayılanı ya da seçim toplamını değiştiren yazmalar kullanıcı başına advisory lock ile sıraya girer.
- Tek hesap döneminde hesap değişince seçimi sıfırlayan tetikleyici kaldırıldı (her hesap kendi satırıdır).

RPC'ler: public sarmalayıcı security invoker, gövde `app_private` security definer, yalnız `authenticated`. Oturum yoksa `42501`, geçersiz parametre `22023`. Başka kullanıcının hesap kimliği verilirse RPC "yok" gibi davranır (null / false); hata fırlatmaz, bilgi sızdırmaz.

| RPC | İş |
| --- | --- |
| `list_google_calendar_accounts()` | Hesaplar, en eski önce (varsayılan değişince sıra değişmez): kimlik, `google_sub`, e-posta, durum, son hata, varsayılan mı, kapsamlar, seçim, zamanlar. Şifreli metin ve `key_id` dönmez |
| `get_google_calendar_account_credentials(p_account_id = null)` | Hesabın şifreli token'ı; null = varsayılan hesap. Verilen kimlik yoksa null (varsayılana düşmez) |
| `save_google_calendar_account(sub, email, scopes, ciphertext, key_id)` | Upsert (kullanıcı, `sub`) → `{ id, created, is_default }` |
| `replace_google_calendar_account_token(id, ciphertext, key_id, expected)` | Compare-and-swap |
| `mark_google_calendar_account_needs_reauth(id, reason, expected = null)` | Token'ı siler, `needs_reauth` |
| `delete_google_calendar_account(id)` | Satırı (ve seçimini) siler; varsayılansa devir |
| `set_google_calendar_default_account(id)` | Varsayılan hesabı değiştirir |
| `set_google_calendar_account_display_calendars(id, ids)` | Tek hesabın Plan ve Bugün seçimi |
| `set_google_calendar_display_selections(jsonb)` | Birden çok hesabın seçimi tek işlemde (1-3 öğe); yalnız sonuç toplamı denetlenir, listede olmayan hesaplar değişmez ama toplama girer |

Eski parametresiz RPC'ler (`get_google_calendar_status`, `get_google_calendar_credentials`, `save_google_calendar_connection`, `replace_google_calendar_token`, `mark_google_calendar_needs_reauth`, `delete_google_calendar_connection`, `get_google_calendar_display_settings`, `set_google_calendar_display_calendars`) yayın penceresi için imza ve dönüş biçimleriyle duruyor ve varsayılan hesaba (yoksa en eski hesaba) bakıyor. Eski `save_google_calendar_connection` tek hesap sözleşmesini sürdürür: farklı bir Google hesabı varsayılan hesabın yerine geçer (aynı satır, seçim sıfırlanır; eski callback ardından eski token'ı iptal ettiği için tutarlı). Uygulama kodu bunları çağırmaz; eski kod yayından tamamen kalkınca ayrı bir migration'la kaldırılabilirler.

## Akış

Hesap ekle (hesap yokken "Bağla", varken "Hesap ekle") ya da bir hesabı yeniden bağla:

1. Ayarlar > AI > Bağlantılar: kısa bilgilendirme paneli (Lumi'nin ne yapıp yapmadığı; Google'da incelenmemiş uygulama uyarısı, iki takvim izni ve isteğe bağlı Görevler izni). "Google'a devam et".
2. İstemci `POST /api/integrations/google-calendar/connect` çağırır (aynı köken + oturum). Gövde boş ya da `{}`: yeni hesap; sınır doluysa 409 `{ code: "limit_reached" }` ve çerez yazılmaz (arayüz "Hesap ekle"yi sınır dolunca zaten gizler; 409 yarış ya da başka sekme içindir). `{ accountId }`: o hesabı yeniden bağla (yenilenmeli hesap ya da Görevler iznini eklemek); sınır denetlenmez, hesap yoksa 404 `{ code: "account_not_found" }`. Cevap `{ url }`, ayrıca şifreli durum çerezi (`{ state, verifier, uid, iat }`, 10 dk). CSP `form-action 'self'` olduğu için form değil fetch + `location.assign(url)` kullanılır.
3. Google yetki ekranı: `response_type=code`, `access_type=offline`, `include_granted_scopes=false`, `state`, PKCE S256. Yeni hesapta `prompt=consent select_account` (her bağlanışta refresh token gelsin ve hesap seçilebilsin); yeniden bağlamada `prompt=consent` ve `login_hint=<hesabın e-postası>` (hesap seçici zorlanmaz). Kullanıcı Google'da yine başka bir hesap seçebilir; dönüş her zaman Google `sub`'ına göre işlenir.
4. Dönüş `GET /api/integrations/google-calendar/callback`, sırasıyla: çerez + `state` (sabit zamanlı karşılaştırma) → Google hatası (`access_denied` → `denied`) → o anki oturum çerezdeki `uid` ile eşleşmeli (eşleşmezse kod hiç takas edilmez: `account_mismatch`) → kod takası (client secret + PKCE verifier) → zorunlu takvim kapsamları → refresh token zorunlu → id_token'dan `sub` ve e-posta → şifreli kayıt (`save_google_calendar_account`, upsert kullanıcı + `sub`):
   - Aynı Google hesabı: o satır güncellenir, Plan ve Bugün seçimi ve varsayılanlık korunur → `connected`.
   - Yeni Google hesabı: yeni satır (ilk hesapsa varsayılan) → `connected`. Sınır doluysa yeni izin Google'da iptal edilir, kayıt yapılmaz → `limit_reached`.
   - Takvim kapsamlarından biri verilmediyse ya da refresh token gelmediyse yeni token iptal edilir, kayıt yapılmaz. Google'da iptal o Google hesabının bu client'a verdiği izni bütünüyle kaldırdığı için o hesap zaten kayıtlıysa yalnız o satır `needs_reauth` olur (`scope_missing` / `invalid_grant`); diğer hesaplara dokunulmaz.
   - Görevler kapsamı verilmediyse bağlantı yine kurulur (hesabın görev yeteneği kapalı).
   - Başka bir hesabın token'ı hiçbir durumda iptal edilmez (tek hesap dönemindeki "başka hesaba geçince eskisini iptal et" adımı kalktı).
5. Sonuç her durumda `303` ile `/dashboard/settings?tab=ai&calendar=<sonuç>` adresine döner (`connected`'da ayrıca `&account=<hesap kimliği>`); durum çerezi silinir. Ayarlar sonucu bir kez toast olarak gösterir (bağlanan hesabın e-postasıyla; Görevler izni verilmediyse sakin bir ek cümleyle) ve iki parametreyi adresten siler.

Hesaplar: `GET /api/integrations/google-calendar` (oturum) → `{ enabled, accounts: [{ id, email, status, lastError, isDefault, connectedAt, capabilities: { calendar, tasks }, calendarIds }], maxAccounts, maxDisplayCalendars, status, email, lastError }`. Hesaplar en eski önce; şifreli metin, Google kimliği (`sub`) ve ham kapsamlar dönmez. `status` / `email` / `lastError` varsayılan hesabın özetidir (eski istemci uyumu; hesap yoksa `"not_connected"`). Özellik kapalıyken veritabanına gidilmez (`enabled: false`, `accounts: []`).

Varsayılan hesap: `PATCH /api/integrations/google-calendar` (aynı köken + oturum) `{ defaultAccountId }` → GET ile aynı biçimde güncel liste; hesap yoksa 404 `{ code: "account_not_found" }`. İstemci `CALENDAR_CHANGED_EVENT` yayar (aynı etkinliğin hangi hesaptaki kopyasının gösterileceği varsayılana bağlıdır).

Kaldır: `DELETE /api/integrations/google-calendar?accountId=<uuid>` (aynı köken + oturum; `accountId` yoksa varsayılan hesap, eski istemci uyumu). Yalnız o hesabın refresh token'ı çözülür ve Google'da iptal edilir (`400 invalid_token` zaten geçersiz sayılır), ardından satır silinir (varsayılansa kalan en eski devralır); diğer hesaplara dokunulmaz. Cevap `{ accountId, revoked, revokeAttempted, deleted }`; hesap yoksa `accountId: null` ve hepsi false. İptal başarısız olsa da satır silinir; arayüz bu durumda o hesap için Google hesap izinleri sayfasını (`https://myaccount.google.com/permissions`) gösterir. "Yeniden bağlanmalı" hesapta token zaten silinmiştir (`revokeAttempted: false`). Satırla birlikte o hesabın Plan ve Bugün seçimi de silinir; istemci `CALENDAR_CHANGED_EVENT` yayar, cihazdaki etkinlik önbelleği bırakılır ve yeniden okunur.

Hesap kimliği UUID biçiminde değilse 400; büyük/küçük harf duyarsızdır (sunucu küçültür).

## Kapsamlar

İstenen: `openid`, `email`, `https://www.googleapis.com/auth/calendar.events`, `https://www.googleapis.com/auth/calendar.calendarlist.readonly`, `https://www.googleapis.com/auth/tasks`.

- Zorunlu: iki takvim kapsamı. Ayrıntılı izinlerde (granular consent) biri verilmezse bağlantı kurulmaz (`scope_missing`); token yenilenirken eksik çıkarsa o hesap `needs_reauth` olur.
- İsteğe bağlı: `tasks` (Google Görevler). Verilmezse bağlantı kurulur, hesabın görev yeteneği kapalıdır (`capabilities.tasks: false`); kullanıcı Ayarlar'da hesabın "İzin ver" düğmesiyle (hesabı yeniden bağlar) ekler. Bu kapsam istenmeden önce kurulan bağlantılarda Görevler izni yoktur.
- Yetenek saklanan kapsamlardan okunur (`accountCapabilities`); kullanılabilmesi için ayrıca hesap `active` olmalıdır (`canUseGoogleAccount`). Token yenilenirken saklanan kapsamlar güncellenmez: kullanıcı Görevler iznini Google'dan sonradan kaldırırsa Tasks API 403 döner, görev araçları bunu "Görevler izni yok" diye söyler, hesap "yeniden bağlanmalı" sayılmaz (takvim sürer); durum yeniden bağlanınca düzelir.
- `openid email` yalnız kimlik (`sub`) ve gösterim e-postası içindir. Kimlik anahtarı `sub`'dır; e-posta değişebilir.

## Token saklama

- Refresh token uygulama sunucusunda AES-256-GCM ile şifrelenir. Anahtar `INTEGRATION_TOKEN_KEY` (32 bayt, base64). AAD `gcal:v1:<user_id>` (hesaptan bağımsız): şifreli metin başka kullanıcının satırına taşınırsa çözülmez. Biçim `v1.<kid>.<iv>.<tag>.<ct>`; `kid` anahtarın SHA-256 özetinin ilk 8 hex karakteridir.
- Tablo bütün Data API rollerine kapalıdır; erişim yalnız oturum sahibinin kendi satırlarına dokunan security definer RPC'lerle olur (yukarıda "Hesaplar ve veri modeli"). Service-role ve Supabase Vault kullanılmaz. Kullanıcı kendi şifreli metnini RPC ile okuyabilir; sunucu anahtarı olmadan işe yaramaz.
- Durumlar hesap başınadır: `active` (şifreli token ve `key_id` dolu) ve `needs_reauth` (token silinmiş; e-posta, kapsamlar ve seçim kalır). `last_error` yalnız `invalid_grant`, `scope_missing`, `decrypt_failed` olabilir.
- Access token saklanmaz: tur (istek) boyunca bellekte, hesap başına ayrı kimlik nesnesinde (`createGoogleCalendarAuth(db, userId, { accountId })`; kimlik verilmezse varsayılan hesap) tutulur, süresine 60 sn kala yenilenir; eşzamanlı yenilemeler birleşir. Nesne ilk okumada çözdüğü hesaba sabitlenir: tur ortasında varsayılan değişse de yenileme, CAS ve işaretleme aynı hesaba gider. Google Görevler çağrıları aynı hesabın aynı access token'ını kullanır.
- Google yenilemede yeni refresh token döndürürse ya da kayıt önceki anahtarla şifreliyse yeni değer compare-and-swap ile yazılır; arada yenilenmiş ya da silinmiş hesap ezilmez. `needs_reauth` işaretlemesi de turun okuduğu şifreli metne bağlıdır.
- OAuth durum çerezi aynı ana anahtardan HKDF ile türetilen ayrı bir anahtarla şifrelenir; refresh token şifreli metniyle karıştırılamaz.

### Anahtar döndürme sırası

1. Yeni anahtar üretilir (komut aşağıda).
2. Aynı deploy'da `INTEGRATION_TOKEN_KEY` = yeni anahtar, `INTEGRATION_TOKEN_KEY_PREVIOUS` = eski anahtar tanımlanır.
3. Her hesap ilk kullanımda (asistan ya da Plan ve Bugün o hesaba eriştiğinde) önceki anahtarla çözülür, yeni anahtarla yeniden şifrelenip CAS ile yazılır. Toplu yeniden şifreleme aracı yoktur.
4. `_PREVIOUS` ancak bütün `active` satırlar yeni anahtara geçince kaldırılır. Kontrol (SQL editörü): `select key_id, count(*) from app_private.google_calendar_connections where status = 'active' group by 1;`
5. Eski anahtarla kalmış satır `_PREVIOUS` kalkınca çözülemez: o hesap `needs_reauth` (`decrypt_failed`) olur, kullanıcı yeniden bağlar; o token Google'da iptal edilemediği için izin Google izinler sayfasından kaldırılır. `INTEGRATION_TOKEN_KEY`'i `_PREVIOUS` olmadan değiştirmek bütün hesaplar için aynı sonucu doğurur.
6. Durum çerezi her zaman güncel anahtarla açılır: döndürme anında süren bağlanma akışı (10 dk) `error` ile döner, yeniden denenir.

## Hata durumları

Bağlanma sonucu (`?calendar=`):

| Sonuç | Ne zaman |
| --- | --- |
| `connected` | Hesap eklendi ya da yeniden bağlandı (`account` = hesap kimliği) |
| `limit_reached` | Yeni bir Google hesabı seçildi ama 3 hesap dolu; yeni izin iptal edildi, kayıt yok |
| `denied` | Kullanıcı Google'da izin vermedi (`access_denied`) |
| `scope_missing` | İki takvim kapsamından biri verilmedi; token iptal edildi, kayıt yok (yeniden bağlanan hesap `needs_reauth` olmuş olabilir) |
| `account_mismatch` | Dönüşteki LumiMate oturumu akışı başlatan kullanıcı değil; kod takas edilmedi |
| `error` | Çerez/state yok, eşleşmiyor ya da süresi geçti; diğer Google hataları; kod yok; takas başarısız; refresh token ya da geçerli id_token gelmedi; kayıt yazılamadı |

Kullanımda:

- `invalid_grant` (kullanıcı izni kaldırdı, token düştü) → o hesap `needs_reauth` (`invalid_grant`); çözülemeyen kayıt → `decrypt_failed`; yenilemede takvim kapsamı eksik → `scope_missing`. Üçünde asistan hangi hesabın (e-postasıyla) "Ayarlar › AI › Bağlantılar'dan yenilenmesi" gerektiğini söyler (`calendar_reauth`); turun kalanında o hesap için Google'a gidilmez, diğer hesaplar sürer.
- Ağ hatası, zaman aşımı, Google 5xx ve client yapılandırma hatası (`invalid_client`) geçici sayılır (`calendar_unavailable`); hesaba dokunulmaz.
- API'de 401 işlem başına bir kez token yenileyip yeniden denenir; yine 401 ya da kapsam yetersiz 403 → takvimde `calendar_reauth` (Görevler'de kapsam 403'ü `google_tasks_no_permission`; aşağıda). 429 ve hız sınırı 403'ü `Retry-After` ile (en çok 2 sn) bir kez beklenir; 5xx yalnız idempotent isteklerde bir kez tekrarlanır.
- Araç hata kodları ve kart metinleri: `calendar_not_connected`, `calendar_reauth`, `calendar_forbidden`, `calendar_read_only`, `calendar_conflict`, `calendar_rate_limited`, `calendar_unavailable`, `google_account_not_found` (eylemin hesabı artık bağlı değil; başka hesaba yazılmaz), Görevler için `google_tasks_no_permission`, `google_tasks_forbidden`, `google_tasks_rate_limited`, `google_tasks_unavailable`, ayrıca ortak `stale_record`, `not_found`, `unknown_ref`, `invalid_input` (`lib/ai/tools/action-view.ts`).

## Asistan: hesaplar

Liste ve onay/geri alma tablosu `AI_TOOL_CALLING_PLAN.md` > Araçlar. Hesaplara özgü kurallar (`lib/ai/tools/google-accounts.ts`):

- Hesap listesi tur başına bir kez okunur; takvim araçları, Görevler araçları ve sohbet bağlamı aynı okumayı ve hesap başına aynı kimlik nesnesini paylaşır.
- Modele her turda giden (özellik açıkken, sohbet bağlamının `CURRENT_USER_CONTEXT.calendar` alanı): hesap yoksa "bağlı değil" notu; hesaplar varsa her biri için tur içi takma ad (`a1` her zaman varsayılan hesap, sonra en eski önce), e-posta, `default`, `needsReauth` ve `tasks` (Görevler izni var mı), ayrıca kısa not (hesap söylenmezse varsayılan hesap; yenilenmeli hesap; Görevler izninin nasıl verileceği). E-postalar kullanıcı kararıyla gider (hesapları ayırt edebilsin; 2026-11-23); bu bizim verimizdir, takvim ve görev içeriği bu alanda yoktur. Hesap kimliği (UUID) ve Google `sub`'ı modele gitmez.
- Birden çok hesapta araç sonuçlarındaki satırlar hesabın takma adını taşır (`account: "a1"`); `calendar_list_calendars` hesap listesini de döner. Okunamayan hesaplar sonuçta takma ad ve nedenle söylenir. Hata mesajları ilgili hesabın e-postasını içerir (ör. hangi hesap yenilenmeli, hangisinde Görevler izni yok).
- Onay kartındaki hesap satırı ("Takvim: <ad> · <e-posta>", "Liste: <ad> · <e-posta>") modele gitmez (modele yalnız kart başlığı döner); `ai_tool_calls.preview`'da saklanır.
- Saklanan args ve geri alma yükü `accountId` taşır. `accountId`'siz eski kayıtlar (tek hesap döneminden kalan bekleyen kart ya da geri alma) varsayılan hesaba düşer; verilen hesap artık yoksa `google_account_not_found` ile kapanır (başka hesaba yazılmaz). Araç kullanılabilirken eylemin kendi hesabı yenilenmeliyse (Görevler eyleminde izin yoksa) onay ve geri al satıra dokunmadan nedeni döner, kart bekler (`targetUnavailableError`; `AI_TOOL_CALLING_PLAN.md` > Durum makinesi).

## Araçlar (takvim)

- Sunulma: özellik açık ve en az bir hesap takvim için kullanılabilir (`active` ve iki takvim kapsamı). Hiçbiri değilse nedeni (bağlı değil / hangi hesaplar yenilenmeli) bağlam notunda ve kartta söylenir.
- Okuma: varsayılan olarak bütün kullanılabilir hesapların Google'da görünen (seçili) ya da ana takvimleri; `account` (`a1`) ya da `calendars` (`c1`) ile daraltılır. Varsayılan okumada yenilenmeli hesap atlanır ve sonuçta söylenir; bir hesabın okuma hatası diğerlerini durdurmaz (hepsi başarısızsa hata). Etkinlik listesi en çok 31 gün, hesap başına sorgu başına 10 takvim, toplam 50 etkinlik; notlar listede yoktur (`hasNotes`), `calendar_get_event` kısaltılmış notu verir. Aynı etkinlik birden çok hesapta görünüyorsa bir kez: Google etkinlik kimliğiyle eşlenir, düzenleyebilen (ve düzenleyicisi olan) kopya kalır, eşitse varsayılan hesabınki. Takvim listesi bütün hesaplarda en çok 40. Boş zaman bütün hesapların meşgul zamanlarına göre (boş aralıkların kesişimi) her gün varsayılan 09:00–18:00 arasında, şu andan sonra en çok 10 aralık; "meşgul" işaretli tüm gün etkinlikleri hesaba katılmaz (sonuçta uyarı olarak söylenir).
- Tutamaçlar: takvim `c1` = (hesap, takvim), etkinlik `e1` = (hesap, takvim, etkinlik); aynı paylaşılan takvim iki hesapta iki ayrı ad alır. Önceki sürümün iki öğeli etkinlik hedefi varsayılan hesaba düşer.
- Oluşturma: hesap ve takvim verilmezse varsayılan hesabın ana takvimi; `account` ile başka hesabın ana takvimi, `calendar` ile o takvim; yalnız sahip/yazar yetkili takvime. Saatli etkinlikte bitiş yoksa 1 saat varsayılır ve kartta yazar. Basit tekrar: günlük, haftalık (seçili günler), aylık; bitiş `until` ya da `count` (2–365); ham RRULE kabul edilmez. Etkinliğe `extendedProperties.private.lumimate = "1"` yazılır. Etkinlik kimliği eylem kimliğinden türetilir (çift onay çift etkinlik açmaz).
- Değiştirme ve silme: etkinliğin okunduğu hesapta, yalnız kullanıcının düzenleyebildiği etkinlik (yazılabilir takvim, kilitli değil; kullanıcı organizatör ya da etkinlikte `guestsCanModify` açık). Katılımcılı etkinlik onayla değiştirilebilir/silinebilir; kart kaç katılımcının takviminde değişeceğini ve kimseye e-posta gitmeyeceğini söyler. Tekrarlayan serinin ana kaydı değiştirilemez/silinemez; yalnız tek tekrar. Yazma etag (`If-Match`) ile yapılır: kart hazırlandıktan sonra etkinlik değiştiyse `stale_record`.
- Not: `notes` mevcut notu tamamen değiştirir (kartta uyarı; toplantı bağlantıları silinebilir), `append_notes` sonuna ekler.
- Geri al: oluşturma → etkinlik silinir; değiştirme → önceki başlık, zaman ve konum geri yazılır. İkisi de etkinlik sonradan değiştiyse reddedilir. Silme, tekrarlı oluşturma ve not değişikliği geri alınamaz (kartta yazar).
- Saat dilimi sabit `Europe/Istanbul`.

## Google Görevler araçları

Kod `lib/ai/tools/google-tasks.ts`, istemci `lib/integrations/google-tasks/` (REST v1, düz `fetch`, harici kütüphane yok).

- `google_tasks_list` (okuma, harici): varsayılan olarak varsayılan hesabın varsayılan listesindeki açık görevler; `account` (`a1`), `list` (`l1`), `include_completed`, `due_from` / `due_to` ile değişir. Sonuç: listeler (en çok 20; ad), seçili liste ve görevler (en çok 50; temizlenmiş başlık en çok 200 ve not en çok 300 karakter, bitiş günü, tamamlandı mı, alt görev mi). Toplam boyut tavanlıdır (6000 karakter; önce notlar kısalır, sonra liste kırpılır, `truncated`). Sonuç turu kirletir (`source: "external"`).
- `google_tasks_create_task` (yazma, dış, onaylı): başlık (en çok 200), not (en çok 2000), bitiş günü (Google Görevler'de yalnız tarih; saat yok). Hesap ve liste verilmezse varsayılan hesabın varsayılan listesi. Geri al görevi siler; görev sonradan değiştiyse (etag) silinmez. Tasks API istemci kimliği desteklemez: çift eklemeyi onay kaydı önler, POST ağ/5xx hatasında yeniden denenmez, sonucu belirsiz ekleme "sonuç bilinmiyor" (`timeout`) kaydedilir.
- `google_tasks_set_task_done` (yazma, dış, onaylı): görevi tamamlandı ya da yeniden açık yapar; geri al önceki durumu yazar. Görev zaten o durumdaysa yazma ve kart yok.
- Sunulma: en az bir etkin hesapta Görevler izni varken. Hiçbirinde yoksa araçlar sunulmaz; bağlam notu iznin nasıl verileceğini söyler.
- Hesap: söylenmezse varsayılan hesap. Varsayılan hesabın izni yoksa başka hesaba sessizce düşülmez (`google_tasks_no_permission`): kullanıcı izni verir ya da başka hesabı açıkça söyler.
- "Görev" varsayılan olarak LumiMate'in kendi görevidir: `google_tasks_` araçları yalnız kullanıcı açıkça Google görevlerini (Google Tasks, Google Görevler, "Google Takvim'e görev") isterse kullanılır (sistem talimatı `today-assistant-v6` ve araç açıklamaları).
- Tutamaçlar: liste `l1` = (hesap, liste), görev `g1` = (hesap, liste, görev); gerçek kimlikler yalnız sunucuda.
- Hata eşlemesi: kapsam yetersiz 403 → `google_tasks_no_permission` (hesap "yeniden bağlanmalı" sayılmaz, takvim sürer); token yenilenemedi → takvimle ortak `calendar_reauth` (yalnız o hesap); Tasks API kapalıysa (`accessNotConfigured`) `google_tasks_unavailable`. İstemci kuralları takvimle aynıdır (8 sn, 401'de bir kez yenileme, hız sınırında bir kez bekleme, 5xx yalnız idempotent istekte bir kez); araç aşaması 15 sn.
- Araçlar takvimin domain'ini paylaşır: kartta Google Takvim logosu durur ve uygulanan eylem `changed: calendar` taşır (Plan ve Bugün etkinlikleri yeniden okunur; görevler orada gösterilmediği için yalnız fazladan bir okuma).

## Plan ve Bugün'de etkinlikler

Davranış:

- Bütün hesapların seçili takvimlerinin etkinlikleri görünür: Plan'ın gün ajandasında görevlerle saat sırasıyla (tüm gün olanlar başta), hafta panosunda (≥768) ince çerçeveli çip, hafta şişelerinde ve telefondaki ay ızgarasında rakam kutusunda küçük nokta, ≥768 ay hücresinde "N etkinlik"; Bugün'de "Takvimde" bölümü (biten saatli etkinlik düşer, süren "Şimdi" taşır, ilk üç satır, kalanı Plan'ın bugününe gider). Satıra dokununca ayrıntı paneli: başlık, zaman, takvim (birden çok hesapta altında hesabın e-postası), konum, tekrar, yanıt durumu ve "Google Takvim'de aç" (etkinliğin okunduğu hesapta açılır: `authuser=<e-posta>`). Görsel kurallar `DESIGN_SYSTEM.md` > Ekran Kuralları.
- Etkinlikler görev değildir: görev sayısına, yüzdeye, tempoya, seriye, "Bu hafta" şişelerine ve "Sıradaki" seçimine girmez; tamamlanmaz, düzenlenmez.
- Hiç hesap yokken ekranlar bugünkü gibidir, hiçbir yerde dürtme yoktur (bağlanma Ayarlar'dadır). Bir hesap "yeniden bağlanmalı" iken diğer hesapların etkinlikleri görünmeye devam eder; Plan ajandasının altında hangi hesabın (e-postasıyla) yenilenmesi gerektiğini söyleyen tek satırlık sakin not ve Ayarlar bağlantısı durur. Hiçbir hesap etkin değilse etkinlikler gizlenir, yalnız not kalır.
- Ayarlar > AI > Bağlantılar'da en az bir etkin hesap varken "Plan ve Bugün" satırı takvim seçimi panelini açar: liste o an Google'dan okunur, takvimler hesap başlıklarıyla gruplanır, bütün hesaplarda toplam en çok 10 seçilir (varsayılan her hesabın birincil takvimi; hepsi kaldırılırsa etkinlik gösterilmez). Yenilenmeli ya da listesi okunamayan hesabın grubu seçilemez; kayıtlı seçimi korunur ve toplama girer.

Mimari:

- `POST /api/integrations/google-calendar/events { from, to }` (aynı köken + oturum; en çok 62 gün). Hesap listesi okunur; her etkin ve seçimi olan hesap kendi kimlik nesnesiyle, hesaplar paralel okunur (`listAccountsDisplayEvents`): `singleEvents=true` (tekrarlar tek tek), `orderBy=startTime`, `timeZone=Europe/Istanbul`, sayfa 250, takvim başına en çok 4 sayfa, cevapta toplam en çok 1500 etkinlik (`truncated`). Seçim bütün hesaplarda toplam en çok 10 takvim olduğu için Google'a giden istek tek hesapla aynı düzeydedir (+ hesap başına bir takvim listesi).
- Cevap `{ enabled, status, accounts: [{ id, email, status, hidden, partial, error }], events, calendars, partial, truncated, hidden }`. Genel `status`: en az bir hesap etkin → `active`; hesap yok → `not_connected`; hepsi yenilenmeli → `needs_reauth`. Hesap `error` (`unavailable` | `rate_limited`): o hesabın okuması başarısız, diğerleri sürer (genel `partial: true`). Hesap `hidden`: o hesapta seçili takvim yok (Google'a gidilmez); genel `hidden`: etkin hesapların hepsinde seçim boş. Yenilenmeli hesap okunmaz; okuma sırasında kimlik hatası alan hesap da `needs_reauth` sayılır. Etkinlik `accountId`, takvim `accountId` ve `accountEmail` taşır: takvim ve etkinlik kimlikleri hesaplar arasında tekil değildir (paylaşılan takvim iki hesapta da ayrı takvim olarak döner). Okunması gereken hesapların HİÇBİRİ okunamazsa 503 `{ code: "unavailable" | "rate_limited" }` (istemci önbellekteki etkinlikleri korur ve yeniden dener); en az biri okunduysa 200 + `partial`. Hesap yok, hepsi yenilenmeli ya da hiçbir takvim seçili değilse Google'a gidilmez.
- Aynı etkinlik iki takvimde ya da iki hesapta görünüyorsa bir kez gösterilir (kullanıcı kararı 5). Eşleştirme anahtarı `iCalUID` + tekrar örneğinin `originalStartTime`'ı (anlık değere çevrilir; serinin bütün örnekleri aynı iCalUID'yi taşır), iCalUID yoksa Google etkinlik kimliği. Kalan kopya: düzenleyebilen (takvim erişimi sahip/yazar VE etkinlik düzeyinde değiştirilebilir: kilitli değil, düzenleyici bu takvim ya da `guestsCanModify`); eşitse varsayılan hesabınki; o da eşitse ilk okunan (hesap sırası, sonra seçim sırası). Yalnız takvim erişimine bakmak davetlinin kendi birincil takvimindeki kopyasını da "düzenleyebilir" sayardı. Asistanın etkinlik listesi kopyaları Google etkinlik kimliğiyle ayıklar (yukarıda Araçlar).
- Takvim seçimi hesap satırının `display_calendar_ids` kolonundadır (null = o hesabın birincil takvimi, `[]` = hiçbiri). Ayarlar'daki "Kaydet" bütün hesapların seçimini tek işlemde yazar (`set_google_calendar_display_selections`): hesap hesap yazmak, bir hesaptan diğerine takvim taşırken ara toplamda 10'u aşıp reddedilirdi. Kimlikler kırpılır, tekrarlar atılır, boşluk/kontrol karakterli kimlik reddedilir. Hesap silinince seçimi satırla gider.
- `POST /api/integrations/google-calendar/calendars` (Google'a gider) hesap hesap takvim listesi ve seçim döner: `{ enabled, maxDisplayCalendars, accounts: [{ id, email, status, isDefault, calendars: [{ id, name, primary, shown }], selection, error }] }`. Hesaplar en eski önce, paralel; yenilenmeli hesap Google'a gitmeden `calendars: []`; bir hesabın geçici Google hatası yalnız o hesabın `error`'ıdır (POST 503 dönmez). Yalnız meşgul/boş bilgisi verilen takvim (`freeBusyReader`) listelenmez. `PUT` aynı yol `{ selections: [{ accountId, calendarIds: string[] | null }] }` (1-3 hesap, tekil; yalnız veritabanı; takvim kimlikleri biçim olarak denetlenir, listede olmayan takvim etkinlik okumasında atlanır) → 200 `{ selections }`, toplam 10 aşılırsa 409 `{ code: "display_limit" }`, hesaplardan biri yoksa 404 `{ code: "account_not_found" }` (hiçbir şey yazılmaz), biçim hatasında 400. Tek hesap dönemindeki `{ calendarIds }` gövdesi artık 400'dür.
- Google iki POST okumasında da POST'tur: kota harcatır ve tarayıcı aynı kökenli GET'te Origin göndermez (köken denetimi yapılamaz).

Saklanan ve taşınan alanlar:

- Google'dan kısmi yanıtla (`fields`) yalnız `accessRole` ve etkinliklerin `id, iCalUID, status, summary, location, start, end, originalStartTime, recurringEventId, transparency, eventType, attendees(self,responseStatus), organizer(self), guestsCanModify, locked, htmlLink` alanları istenir; `maxAttendees=1` ile katılımcı listesinde yalnız kullanıcının kendisi gelir. Düzenleyiciden yalnız "düzenleyici bu takvim mi" bayrağı alınır, kimliği ya da e-postası alınmaz. Not (açıklama), katılımcı e-postaları, konferans ve ekler Google'dan hiç alınmaz.
- Ayıklama alanları (`iCalUID`, örnek zamanı, düzenlenebilirlik) yalnız sunucu içindir, istemciye gitmez. İstemciye giden etkinlik: kimlik, hesap ve takvim kimliği, başlık (düz metin, en çok 300), tüm gün mü, başlangıç/bitiş (İstanbul tarihi ve saati), konum (düz metin, en çok 300), Google bağlantısı (yalnız `https://www.google.com` / `calendar.google.com`), tekrar mı, yanıt kesin değil mi. Takvim adları ve hesap e-postaları ayrı listededir.
- İptal edilen etkinlik, kullanıcının reddettiği davet ve çalışma yeri işaretleri (`eventType: workingLocation`) gelmez.
- Veritabanı etkinlik saklamaz. İstemci son okumayı cihazdaki okuma önbelleğine yazar (IndexedDB, `calendar-events:v2:<from>:<to>`, kullanıcıya bağlı anahtar; tek hesap dönemindeki `calendar-events:<from>:<to>` girdileri okunmaz, aynı önekle silinir; çıkışta silinir, 45 günden eskisi açılışta silinir). Etkinlik metni log'a, Sentry'ye ve `product_events`'e yazılmaz; route yalnız sabit hata kodu loglar.

Tazelik ve çevrimdışı (`lib/features/calendar/calendar-events-store.ts`):

- Ekran açılınca cihazdaki son liste hemen gösterilir; 5 dakikadan eskiyse arka planda okunur (ekran beklemez, görevlerin yüklenmesini de geciktirmez). Plan ve Bugün aynı ay aralığını kullandığı için bu ayda tek okuma iki ekrana yeter.
- Sekmeye dönünce, bağlantı gelince ve sekme görünürken dakikada bir yalnız eskimiş aralıklar okunur; başarısız okuma 1 dakika dolmadan tekrarlanmaz, gösterilen veri kalır. Çevrimdışıyken istek atılmaz, son bilinen etkinlikler görünür.
- Bir hesabın geçici okuma hatasında o hesabın son bilinen etkinlikleri önceki yükten taşınır ve aralık eskimiş sayılır (1 dakika sonra yeniden okunur); yenilenmeli hesabınkiler taşınmaz.
- Hiçbir hesap etkin değil cevabı (bağlı değil ya da hepsi yenilenmeli) gelince bellek ve cihazdaki etkinlikler silinir; bu durum 30 dakika yeniden sorulmaz (bağlı olmayan kullanıcı için dakikalık istek yok). Özellik kapalıysa (env yok) oturum boyunca sorulmaz.
- `CALENDAR_CHANGED_EVENT` (`lib/events.ts`) beklemeyi bozar: asistanın takvim ya da Görevler eylemi uygulanınca veya geri alınınca (`action-model.ts` `eventsForDomains`; cihaz önbelleği de silinir), Ayarlar'da seçim kaydedilince, varsayılan hesap değişince, bir hesap kaldırılınca ve OAuth dönüşü `connected` olunca açık aralıklar hemen yeniden okunur. Başka cihaz en geç 5 dakikada (açıkken) güncellenir.

Gün sınırları (saat dilimi sabit `Europe/Istanbul`; Google saatleri `timeZone` ile İstanbul'a çevirir, başka saat diliminde oluşturulan etkinlik doğru güne düşer):

- Tüm gün etkinlik başlangıç gününden (Google'ın hariç bitişinden bir önceki) son gününe kadar her günde "Tüm gün"; çok günlüde "Tüm gün · 20 – 22 Kasım".
- Gece yarısını geçen saatli etkinlik ilk günde başlangıç saatiyle ("23:00 – ertesi gün 01:30"), ertesi günde "Önceki günden · bitiş 01:30" olarak; tam 00:00'da biten etkinlik ertesi güne düşmez. Günü baştan sona kaplayan saatli etkinlik o günde "Devam ediyor" tüm gün satırıdır.

Hata durumları: Google kimlik hatası (`invalid_grant`, kapsam eksik, çözülemeyen kayıt) mevcut kurallarla yalnız o hesabı `needs_reauth` yapar ve cevapta o hesabın durumu döner; bir hesabın Google 5xx, zaman aşımı ya da hız sınırı hatası yalnız o hesabı düşürür (`partial`), okunması gereken bütün hesaplar düşerse 503 döner; bir takvimin okunamaması diğerlerini durdurmaz (hesap `partial`).

Elenen seçenekler (karar `DECISIONS.md`):

- Sunucuda `calendar_events` önbellek tablosu: etkinlik başlıklarını ilk kez veritabanında kalıcı tutmak (yeni gizlilik yüzeyi, saklama ve silme kuralları, gizlilik metni) karşılığında yalnız cihazlar arası ilk açılışı hızlandırırdı; cihazdaki önbellek tek cihazlı PWA kullanımında aynı işi görüyor. Arka plan eşitlemesi gelirse yeniden düşünülür.
- Zamanlanmış arka plan eşitlemesi (pg_cron → pg_net → sırla korunan Vercel route): kullanıcı oturumu olmadan bütün kullanıcıların şifreli token'larına erişen yeni bir yol, yeni Vault sırrı ve dar RPC'ler gerektirir. Etkinliklerin tek tüketicisi açık ekranlar olduğu ve ekran açılınca 5 dakikalık tazelik yettiği için somut ihtiyaç görülmedi. Bildirim (ör. "toplantın 10 dk sonra") ya da asistan bağlamı istenirse yeniden değerlendirilir.
- `syncToken` ile artımlı okuma: Google `timeMin`/`timeMax` ile birlikte kullanılamadığını ve 410 sonrası tam eşitleme gerektiğini belgeliyor; pencereli okuma birkaç kullanıcıda daha basit. `events.watch`: bildirim gövdesiz ve garantisiz, kanal yenileme işi ister.

## Güvenlik

- Takvim metni (başlık, not, konum, takvim adı) ve Google görev metni (başlık, not, liste adı) güvenilmeyen harici içeriktir. Modele yalnız `sanitize.ts` (görevler için `google-tasks/sanitize.ts`, aynı kurallar) görünümüyle gider: HTML ayıklanır, bağlantılar `[bağlantı]`, e-postalar `[e-posta]` olur; katılımcı e-postası, `htmlLink`, konferans, ek ve `extendedProperties` taşınmaz; katılımcılar yalnız sayıdır; boyut tavanlıdır. Sonuç `trust: "untrusted_external"` zarfındadır ve okunduğu tur kirlenir: sonraki yazmalar onaya düşer. Okunan turun cevabı işaretlenir; sonraki turlar bu cevap sohbet geçmişi penceresinde (son 10 mesaj) kaldıkça onaylı yazar ama işareti zincirlemez (`AI_TOOL_CALLING_PLAN.md` > Yazma politikası). Temizleme yönerge enjeksiyonunu tek başına önlemez; asıl koruma her takvim ve Görevler yazmasının onaylı olması ve kartın kullanıcının gördüğü işi aynen çalıştırmasıdır.
- Bağlı hesapların e-postaları modele gider (kullanıcı kararı 2026-11-23; gizlilik sayfasında yazar). Bunlar kullanıcının kendi hesap verisidir, güvenilmeyen içerik değildir. Hesap kimliği ve Google `sub`'ı modele ve istemciye gitmez (istemci `sub` ve ham kapsamları da görmez).
- Plan ve Bugün'de gösterilen etkinlik metni modele hiç gitmez (asistan bağlamına eklenmez; eklenirse yukarıdaki `untrusted_external` kuralları gerekir). Arayüz metni düz metin olarak çizer (HTML yorumlanmaz); "Google Takvim'de aç" yalnız Google alan adlarına giden https bağlantısıdır (sunucu ve istemci ayrı ayrı denetler) ve `noopener noreferrer` ile yeni sekmede açılır.
- CSRF: `POST .../connect`, `POST .../events`, `/calendars` (POST/PUT), `PATCH` ve `DELETE /api/integrations/google-calendar` isteğin `Origin` başlığını ister (isteğin kendi kökeni ya da dönüş adresinin kökeni; `lib/security/same-origin.ts`). Dönüşte koruma şifreli durum çerezidir: HttpOnly, SameSite=Lax (Google'dan dönüş üst düzey GET gezinmesidir), `Path` yalnız dönüş yolu, https'te `__Secure-` önekli ve Secure, 10 dk, tek kullanımlık; `state` sabit zamanlı karşılaştırılır, oturum çerezdeki `uid` ile eşleşmelidir.
- PKCE: `config.ts` içindeki `GOOGLE_CALENDAR_USE_PKCE = true` sabiti (env değil). Google'ın web sunucusu rehberi `code_challenge`'ı web client için ayrıca belgelemiyor; OpenID discovery belgesi S256 desteğini ilan ediyor. Google reddederse (yetki dönüşünde ya da token takasında `invalid_request`; loglarda `authorization_failed` / `token_exchange_failed` nedeni) sabit `false` yapılıp yeniden deploy edilir; state, çerez ve client secret korumaları sürer.
- Dönüş adresi env'den okunur, `Host` başlığından türetilmez; Ayarlar'a yönlendirme aynı kökeni kullanır. Dönüş cevabı `Cache-Control: no-store` ve `Referrer-Policy: no-referrer` taşır. `login_hint` yalnız kullanıcının kendi kayıtlı hesabının e-postasıdır (boşluk/kontrol karakteri içermeyen, en çok 320 karakter).
- id_token imza doğrulamadan okunur: yalnız Google'ın token uç noktasından, TLS üzerinden ve client secret'lı istekle alındığı için. `iss` ve `aud` yine denetlenir. Başka kaynaktan gelen id_token için kullanılmaz.
- Loglara yalnız sabit olay/neden kodları yazılır; kod, state, token, client secret, e-posta ve hesap kimliği yazılmaz; Google'ın `error_description`'ı okunmaz. Sentry scrubber `code`, `state`, `code_verifier`, `code_challenge` sorgu değerlerini gizler (`SENTRY_MONITORING.md`). Yapılandırma nesnesi loglanırsa yalnız gizli olmayan alanlar görünür.

## Kurulum (kullanıcının yapacakları)

Sıra: hosted migration'lar (dosya adı sırasıyla) → GCP → Vercel → deploy → kontrol (migration ve env durumu `ENVIRONMENT_STATUS.md`).

Birden çok hesap ve Google Görevler için:

1. Migration `20261123100000_google_calendar_multi_account` deploy'dan ÖNCE hosted'a uygulanır. Yeni kod yalnız yeni RPC'leri çağırır: migration yoksa hesap listesi ve bağlanma başlatma 500 döner (Ayarlar'da bölüm "yüklenemedi" der), Plan ve Bugün etkinliksiz çalışır, asistana takvim ve Görevler aracı sunulmaz. Migration `20261117110000_add_google_calendar_display_calendars`'ın kolonunu kullanır; o da uygulanmış olmalıdır (hosted durumu bu belgede doğrulanmadı). Migration uygulanıp eski kod çalışırken eski RPC'ler varsayılan hesapla eski davranışı sürdürür.
2. GCP (`lumimate-takvim`): APIs & Services > Library > "Google Tasks API" > Enable; Google Auth Platform > Data Access > "Add or remove scopes" ile `https://www.googleapis.com/auth/tasks` eklenir. Yeni env, Vault sırrı ya da cron yoktur. Tasks API açılmazsa Görevler araçları `google_tasks_unavailable` döner (takvim etkilenmez). Kapsam Data Access'e eklenmeden bağlanma ekranının nasıl davranacağı denenmedi; bu adımı deploy'dan önce yapın.

Plan ve Bugün'deki etkinlikler için ayrıca yalnız `20261117110000` migration'ı gerekir (yeni env, Vault sırrı ya da cron yok).

GCP konsolu (ilk kurulum):

1. Yeni bir proje açın (girişteki Google OAuth client'ının projesi değil; bu kurulumda `lumimate-takvim`). Faturalandırma hesabı bağlamayın.
2. APIs & Services > Library > "Google Calendar API" > Enable; aynı yerden "Google Tasks API" > Enable.
3. OAuth onay ekranı (Google Auth Platform):
   - Branding: uygulama adı ve destek e-postası; "App domain" altında ana sayfa `https://app.lumimateai.com`, gizlilik politikası `https://app.lumimateai.com/gizlilik`; yetkili alan adı (Authorized domains) `lumimateai.com`. Bu üçü olmadan uygulama yayına ("In production") alınamaz. Gizlilik sayfası girişsiz açılır (`apps/web/app/gizlilik`; `/privacy` oraya 308 ile yönlenir); ana sayfa oturumsuz kullanıcıyı giriş ekranına götürür ve giriş ekranının dibinde gizlilik bağlantısı vardır.
   - Audience: User type "External". Yayın durumu "In production" olmalı ("Publish app"). "Testing"de refresh token 7 günde düşer. Google doğrulaması yapılmaz (kişisel kullanım, 100 kullanıcıdan az): bağlanırken "Google bu uygulamayı doğrulamadı" uyarısı çıkar, "Gelişmiş" > devam edilir.
   - Data Access (kapsamlar): `openid`, `.../auth/userinfo.email`, `.../auth/calendar.events`, `.../auth/calendar.calendarlist.readonly`, `.../auth/tasks`.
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

- Ayarlar > AI'de "Bağlantılar" bölümü görünür; bağlanma `?calendar=connected` ile döner; ikinci hesap "Hesap ekle" ile eklenir, üçüncüden sonra "Hesap ekle" yerini sınır notuna bırakır.
- Girişe dokunulmadığının kontrolü: Supabase Auth'taki Google provider ayarları ve giriş client'ının projesi değişmedi; çıkış yapıp "Google ile giriş" hâlâ çalışır (hesapları kaldırdıktan sonra da).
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
- Birden çok hesap: yeniden bağlamada `login_hint` + `prompt=consent` ile Google'ın doğru hesabı önermesi; bir hesabın kaldırılmasının (iptal) diğer hesapların iznine dokunmaması (Google izni hesap + client başına tutar; beklenen davranış); `authuser=<e-posta>` ile "Google Takvim'de aç"ın doğru hesapta açılması (masaüstü tarayıcı ve Android); iki hesapta görünen paylaşılan takvimde ve davet kopyalarında iCalUID eşleşmesinin ve düzenlenebilirlik seçiminin gerçek veride beklenen kopyayı bırakması.
- Google Görevler: ayrıntılı izin ekranında Görevler kutusunun takvimden ayrı ve isteğe bağlı görünmesi (doğrulanmamış uygulamada); `tasks` kapsamıyla uyarı ekranı; kapsam Data Access'e eklenmeden istenirse Google'ın davranışı; Tasks API'nin `due` (yalnız tarih), alt görev, etag ve varsayılan liste (`@default`) davranışlarının istemcinin beklediği gibi olması; asistanın "görev" isteğinde LumiMate görevini, açıkça Google görevi istenince Google Görevler'i seçmesi (gerçek modelle denenmedi).

Bilinen sınırlar:

- En çok 3 Google hesabı; Plan ve Bugün'de bütün hesaplarda toplam en çok 10 takvim.
- Arka plan eşitlemesi/webhook yok: etkinlikler ekran açıkken (en çok 5 dakikalık önbellekle) okunur; başka cihazda yapılan değişiklik o cihaz açılınca gelir. Plan ve Bugün dışında (Gün Akışı, İlerleme) etkinlik gösterilmez.
- Takvim renkleri kullanılmaz (etkinlikler renksizdir). Etkinlik notu ve katılımcıları uygulamada görünmez ("Google Takvim'de aç").
- Asistanın etkinlik listesi aynı etkinliğin kopyalarını Google etkinlik kimliğiyle, Plan ve Bugün iCalUID + örnekle ayıklar: kimliği farklı ama iCalUID'si aynı kopya asistanın listesinde iki kez görünebilir.
- Google görevleri Plan ve Bugün'de gösterilmez (kullanıcı kararı). Görevler araçları yalnız listeler, ekler ve tamamlar: görev düzenleme, silme, taşıma, alt görev ve tekrar yok; bitiş saati yok (Google Görevler yalnız tarih tutar).
- Saklanan kapsamlar token yenilenirken güncellenmez: Google'da sonradan kaldırılan Görevler izni ilk Tasks çağrısındaki 403'e kadar "var" görünür.
- Eski parametresiz RPC'ler veritabanında duruyor (yayın penceresi); eski kod yayından tamamen kalkınca ayrı migration'la kaldırılır.
- Seri ana kaydı değiştirilemez/silinemez; tekrar türleri basit.
- Toplu yeniden şifreleme aracı yok (anahtar döndürme ilk kullanımda ilerler).
- Ham `args` ve `undo` (hesap ve takvim kimliği, yazılan metin, değiştirilen etkinliğin eski başlığı/konumu, Google görevinin kimliği) tembel temizlikle silinir (`AI_TOOL_CALLING_PLAN.md` > Bilinen sınırlar).
