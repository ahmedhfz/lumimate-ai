# Environment Status

Son güncelleme: 2026-12-07

Bu dosya canlı doğrulama, env ve hosted servis durumunu tutar. Secret değerleri hiçbir zaman yazılmaz.

## Son Doğrulananlar

| Alan | Durum |
| --- | --- |
| Production domain | 2026-10-30: uygulama `app.lumimateai.com` üzerinde; `lumimateai.com` aynı Vercel projesinde kalıcı `308` ile yolu koruyarak `app.`'a yönlenir (`www` projeye bağlı değil; Vercel varsayılanıyla köke, oradan `app.`'a gider). Supabase Auth `site_url` `https://app.lumimateai.com`; eski kök dönüş adresleri geçiş için izin listesinde tutulur |
| GitHub repository | `ahmedhfz/lumimate-ai` canonical repository adı |
| Vercel project | `lumimate-ai`; `app.lumimateai.com` ve yönlendiren `lumimateai.com` aynı project üzerinde |
| Vercel function bölgesi | 2026-10-30 kararı: `lhr1` (Londra), `apps/web/vercel.json` içinde `regions: ["lhr1"]`. Gerekçe: Supabase `eu-west-2` (Londra); o güne kadar varsayılan `iad1` (Washington) kullanılıyordu (`X-Vercel-Id: fra1::iad1::…`), bu yüzden `proxy.ts` `getUser`, dashboard bootstrap ve API sorgularının her biri Atlantik'i geçiyordu. `/api/ai/chat` ve beslenme ayrıştırmadaki Claude çağrısı ABD'ye tek uzun tur olarak kalır. Deploy sonrası `X-Vercel-Id` içinde `::lhr1::` görülmeli |
| Production auth smoke | 2026-06-14: unauthenticated root/dashboard redirect, login, authenticated redirects, signup/verify-email sayfaları, forgot-password request ve Google OAuth başlatma doğrulandı |
| Task smoke | 2026-06-14: hosted Supabase üzerinde task create/update/complete/undo/delete RPC akışı E2E kullanıcıyla doğrulandı ve test kaydı temizlendi |
| AI QA | Playwright E2E 19/19 geçti; AI limit `429` targeted production smoke 2026-06-14 geçti |
| Supabase project | Görünen ad `LumiMate AI`; ref `rvxruspxuqgcdtsqfigh` ve hosted bağlantılar korunur |
| AI usage migration | `20260614165445_harden_ai_usage_and_memory_limits` hosted migration history içinde |
| Onboarding migration | `20260616120000_add_onboarding_preferences` hosted migration history içinde; MCP post-apply smoke 2026-06-25 geçti |
| Vercel env | Production ve preview için Supabase/Sentry key adları mevcut; AI sağlayıcısı 2026-10-19'da Gemini'den Anthropic'e taşındı; `ANTHROPIC_API_KEY` 2026-10-19'da production'a eklendi (preview'da yok), `ANTHROPIC_MODEL` tanımsız (chat varsayılanı main'de `claude-sonnet-5-5`; `feat/agentik-asistan` yayına girince `claude-haiku-5-5`). Google Takvim env'leri 2026-11-11 itibarıyla tanımlı değil (aşağıda "Google Takvim") |
| Supabase migration alignment | 2026-11-02: `20261102120000_ai_usage_read_and_thread_management` `supabase db push` ile uygulandı; hosted history repodaki 30 migration ile eşit. 2026-10-31: audit migration'ları (`20261030120000`…`20261030120400`) `supabase db push` ile uygulandı; `supabase migration list` ile hosted history repodaki 29 migration ile birebir eşit, sonuncusu `20261030120400_limit_ai_message_content`. 2026-10-30: `list_migrations` ile hosted history'de 24 migration var, sonuncusu `20261020130000_allow_nutrition_ai_log_routes`; o tarihte repodaki 24 migration ile birebir eşleşti. 2026-07-14: 20 local migration eşleşti; linked schema lint error vermedi |
| PR 1 local route smoke | 2026-07-14: login `200`, unauthenticated dashboard `307 -> /login`, AI route `401`; security header'ları ve report-only CSP üç response'ta da mevcut |
| PR 1 preview smoke | 2026-07-14: korumalı Vercel preview'da Playwright 24 geçti, provider kotasına bağlı 2 kontrollü skip oldu; login/dashboard, task create-update-complete-delete, reports ve authenticated AI doğrulandı; test görevi temizlendi |
| PR 2 local DB | 2026-07-14: forward migration fresh izole PostgreSQL'de uygulandı; 34 assertion ile bağımsız session lock, rollback, same-ID restore, 1.205 kayıt pagination, analytics ve label conflict doğrulandı. 2026-10-19: review düzeltmeleri sonrası Supabase CLI 2.109.1 ile `db reset`, `db lint` hatasız ve 38 assertion geçti (canlı streak decay ve case-variant label merge dahil) |
| Dependency audit | 2026-10-30: 5 low, 3 moderate, 4 high, 0 critical; tamamı mobil/Expo araç zincirinde. High'ların tamamı patch'siz build/CLI-only `image-size` ve `zod@3` istisnaları; `audit:ci` geçiyor (`DEPENDENCY_AUDIT_PLAN.md`) |
| PWA local smoke | 2026-10-19: `VERCEL_ENV=production` build + `next start` ile girişsiz `/manifest.webmanifest` yönlendirmesiz `200 application/manifest+json`, 4 ikon `200 image/png`; `/login` head'inde manifest, apple-touch-icon ve theme-color var; enforce CSP altında tarayıcıda ihlal yok. Telefonda kurulum henüz doğrulanmadı |
| Veritabanı yedeği | 2026-11-16: `db-backup.yml` iş akışı ve `scripts/backup` hazır. 2026-12-07: canlıda `lumimate_backup` rolü salt-okunur sorguyla doğrulandı (`bypassrls`, `pg_read_all_data`, `default_transaction_read_only=on`, bağlantı sınırı 5, süper kullanıcı değil; sunucu 17.6; uygulama şemaları yalnız `app_api`, `app_private`, `app_push`, `public`, hepsi `postgres` sahipli). `BACKUP_DATABASE_URL` secret'ı ve iki X25519 alıcılı `BACKUP_AGE_RECIPIENTS` variable'ı tanımlı. İlk elle çalışma (run 47828526894) yeşil: döküm, geçici yerel Supabase'e geri yükleme ve karşılaştırma geçti (`verified = yes`, 46 uygulama tablosu, 4.103 satır, şifreli ~350 KB); yedek indirilip iki özel anahtarla da yerelde açıldı, açılan kopya silindi (aşağıda "Veritabanı Yedeği"). Aynı gün Docker'sız yerel emülasyonda (PostgreSQL 18, Supabase platform taslakları, repodaki 47 migration, örnek veri) `dump.sh` salt-okunur rolle ve `restore-check.sh` değiştirilmeden geçti: satır sayıları ve 1.240 yapı/yetki satırı birebir; silinen satır ve kaldırılan GRANT yakalandı. Canlıya karşı hiç çalışmadı; ilk çalışmaya kadar canlı veritabanının hiç yedeği yok |
| Çevrimdışı açılış ve fotoğraf paylaşımı (local) | 2026-11-11: production build + `next start`, Playwright Chromium kalıcı profil, 390 px (açık ve koyu): bir kez çevrimiçi açıldıktan sonra sunucu kapalı ve tarayıcı çevrimdışıyken kabuk, IndexedDB verisi ve çevrimdışı şeridi açıldı; sekmeler arası gezinme, kısayol adresleri ve sıraya alınan tamamlama çalıştı; önbellek yokken uygulamanın çevrimdışı sayfası çıktı; iki yayın arasında eski önbellekle açılış bozulmadı, yeni yayına geçildi; çıkışta kabuklar silindi; POST paylaşım benzetiminde fotoğraf analize (istek kesilerek) ulaştı, metin görev paneline gitti; kapatma bayrağı worker'ı ve önbellekleri sildi. Gerçek telefonda (WebAPK paylaş menüsü, uçak modunda soğuk açılış) henüz doğrulanmadı |

Monorepo sonrası deploy notu:

- Vercel root directory `apps/web` (2026-10-30 production build log'uyla doğrulandı); proje düzeyindeki Vercel ayarları (`vercel.json`) bu yüzden `apps/web` altında durur.
- Install ve build komutları Vercel'in Turbo varsayılanıdır: install `npm install --prefix=../..` (repo kökü), build `turbo run build` (scope `@lumimate/web`).
- Env denetimi web derlemesinin parçasıdır: `apps/web` `build` komutu `next build`'den önce `scripts/validate-env.mjs build` çalıştırır; Vercel, CI ve yereldeki `npm run build` aynı yoldan geçer (kök `package.json` pre-script'leri Vercel'de çalışmaz; 2026-11-12'de geçersiz `INTEGRATION_TOKEN_KEY` bu yüzden fark edilmeden canlıya çıkmıştı). Geçersiz ya da yarım env'le (ör. Takvim dörtlüsünden biri eksik, anahtar 32 bayt değil, push dörtlüsü yarım, public adla sır) derleme düşer ve canlı önceki yayında kalır. `build` modu hiçbir değişkeni zorunlu tutmaz; değişkensiz Preview derlemesi geçer. Turbo strict env modunda denetim yalnız `turbo.json` `tasks.build.env`'deki değişkenleri (ve Next.js çıkarımıyla `NEXT_PUBLIC_*`'ı) görür: denetime yeni bir sunucu değişkeni eklenirse oraya da eklenir (`apps/web/tests/unit/build-env-gate.test.mjs` bunu denetler).
- Env variable key isimleri değişmemeli.

## Canlı Smoke Notları

2026-06-14 production smoke kapsamı:

- Root ve dashboard unauthenticated istekleri `/login` akışına gidiyor.
- E2E kullanıcı login olabiliyor; aktif dashboard route'ları server/runtime error üretmeden yükleniyor.
- Signup ve verify-email sayfaları server error üretmeden açılıyor.
- Forgot-password request production üzerinden gönderilebiliyor.
- Google OAuth butonu provider redirect akışını başlatıyor.
- Hosted Supabase task RPC lifecycle create/update/complete/undo/delete olarak geçti.
- AI limit doluyken normal `/api/ai/chat` isteği `429` döndü; reply üretmedi, `ai_usage_daily.request_count` artmadı ve chat message persist edilmedi.
- AI limit doluyken explicit memory command `200` + `memory_ambiguous` döndü; quota tüketmedi. Bu smoke için oluşan geçici chat mesajları temizlendi.

Bu smoke mailbox link takibi, gerçek şifre reset tamamlama ve gerçek Google hesabıyla final OAuth login adımını kapsamaz; bu adımlar kullanıcı mailbox/Google hesabı gerektirdiği için manuel doğrulanır.

## PWA Kurulumu

Kurulum HTTPS ister (`app.lumimateai.com`); manifest ve ikonlar girişsiz erişilebilir. Kökten (`lumimateai.com`) eklenmiş eski kısayol yönlendirmeyle açılır ama çerez ve `localStorage` adrese bağlı olduğu için bir kez yeniden giriş ister ve görünüm ayarları varsayılana döner; kısayolu `app.` adresinden yeniden eklemek önerilir.

Kurulu uygulamanın çevrimdışı davranışı: service worker her dashboard açılışında kaydedilir (bildirim izni gerekmez). Uygulama en az bir kez çevrimiçi açıldıktan (ve arka plandaki ısıtma birkaç saniyede bittikten) sonra internetsiz açılır: kabuk, son veriler ve çevrimdışı şeridi görünür, sekmeler ve kısayollar açılır, görev ekleme/tamamlama ve su sıraya alınır. Önbellekte olmayan adres ya da giriş ekranı uygulamanın "Çevrimdışısın" sayfasını gösterir. Çıkışta kabuklar cihazdan silinir. Yeni yayından sonra ilk çevrimiçi açılışta yeni sürüm önbelleğe alınır.

- Android: Chrome'da site açılır, menüden "Uygulamayı yükle" / "Ana ekrana ekle" seçilir. Chrome WebAPK oluşturur; launcher ikonu maskable varyanttır.
- Xiaomi HyperOS/MIUI: Chrome'un uygulama bilgisi > Diğer izinler > "Ana ekran kısayolları" izni açık olmalıdır. İzin kapalıysa kurulum hata vermeden başarısız olur ve ikon ana ekranda görünmez.
- Android hızlı giriş: ikona basılı tutunca "Görev ekle", "Öğün ekle", "Öğün fotoğrafı" kısayolları; başka uygulamadaki Paylaş menüsünde LumiMate (metin/bağlantı → görev, fotoğraf → Beslenme'de öğün analizi). Daha önce kurulmuş uygulamada bunlar Chrome WebAPK'yı güncelleyince gelir (manifest değişikliğini Chrome günde en çok bir kez, uygulama kapalıyken ve tercihen şarjda/Wi-Fi'da alır; birkaç gün sürebilir); hemen görmek için kaldırıp yeniden kurulur. Fotoğraf paylaşımının LumiMate'te görünmesi için kurulu uygulamanın POST paylaşım hedefli manifesti almış olması gerekir; o zamana kadar paylaş menüsü yalnız metin/bağlantı gönderir. Gerçek telefonda henüz doğrulanmadı.
- iOS: Safari'de Paylaş > "Ana Ekrana Ekle". Ana ekran adı `LumiMate`, ikon 180x180 apple-touch-icon'dur; uygulama manifest `display: standalone` ile tarayıcı arayüzü olmadan açılır.
- iOS ana ekran uygulamasının çerez/depolama alanı Safari'den ayrıdır. iOS 17+ eklerken Safari çerezlerini kopyalar; sonrasında oturumlar ayrı yürür, Safari'de sonradan yapılan giriş/çıkış uygulamaya yansımaz.

## Vercel Env Key'leri

Production/preview tarafında beklenen app key adları:

```txt
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
ANTHROPIC_API_KEY
ANTHROPIC_MODEL
ANTHROPIC_NUTRITION_MODEL
ANTHROPIC_MEMORY_MODEL             (opsiyonel; boşsa claude-sonnet-5-5)
AI_WEB_SEARCH_ENABLED              (opsiyonel; varsayılan kapalı)
NEXT_PUBLIC_SENTRY_DSN
SENTRY_AUTH_TOKEN
SENTRY_ORG
SENTRY_PROJECT
NEXT_PUBLIC_VAPID_PUBLIC_KEY
VAPID_PRIVATE_KEY
VAPID_SUBJECT
PUSH_DISPATCH_SECRET
NEXT_PUBLIC_PUSH_DISABLED
NEXT_PUBLIC_OFFLINE_DISABLED
GOOGLE_CALENDAR_CLIENT_ID          (yalnız Production)
GOOGLE_CALENDAR_CLIENT_SECRET      (yalnız Production)
GOOGLE_CALENDAR_REDIRECT_URI       (yalnız Production)
INTEGRATION_TOKEN_KEY              (yalnız Production)
INTEGRATION_TOKEN_KEY_PREVIOUS     (opsiyonel, yalnız anahtar döndürürken)
```

Google Takvim notu (2026-11-13): dört anahtar Vercel Production'da tanımlı (`INTEGRATION_TOKEN_KEY_PREVIOUS` yok); özellik production'da açık. Preview ve development deploy'larında tanımlanmaz, orada özellik kapalı kalır (Ayarlar'da bölüm görünmez, asistana takvim aracı sunulmaz). Dördü birlikte tanımlanmalıdır; biri eksik ya da geçersizse özellik kapalı kalır ve `env:check:*` hata verir. Hepsi yalnız sunucudadır (`NEXT_PUBLIC_`/`EXPO_PUBLIC_` adlarıyla yasak). Dönüş adresi `https://app.lumimateai.com/api/integrations/google-calendar/callback`. Değerler, GCP kurulumu ve anahtar döndürme sırası: `GOOGLE_CALENDAR_INTEGRATION.md`.

Service worker notu: `NEXT_PUBLIC_OFFLINE_DISABLED=1` (opsiyonel, normalde tanımsız) yalnız çevrimdışı önbelleği ve paylaş menüsünün worker'da yakalanmasını kapatır: sonraki açılışta worker önbellekleri siler ve istekleri ağa bırakır, bildirimler sürer. `NEXT_PUBLIC_PUSH_DISABLED=1` tam kapatmadır (worker kaydı ve bütün `lumimate-*` önbellekleri silinir; bildirim, çevrimdışı açılış ve fotoğraf paylaşımı birlikte kalkar). İkisi de yayın gerektirir ve istemciye uygulamanın bir sonraki açılışında ulaşır. Yayın kimliği (`LUMIMATE_BUILD_ID`) Vercel'de commit SHA'sından kendiliğinden üretilir; tanımlanması gerekmez.

Bildirim notu: dört push anahtarı (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PUSH_DISPATCH_SECRET`) opsiyoneldir; hiçbiri yoksa bildirimler kullanılamaz görünür, biri tanımlıysa `env:check:*` hepsini ister. `VAPID_PRIVATE_KEY` ve `PUSH_DISPATCH_SECRET` yalnız sunucudadır (`NEXT_PUBLIC_`/`EXPO_PUBLIC_` adlarıyla yasak). `VAPID_SUBJECT` `mailto:` ya da `https://` ile başlar ve repoya yazılmaz. `PUSH_DISPATCH_SECRET` Vault'taki `lumimate_push_dispatch_secret` ile aynı olmalı (en az 32 karakter). `NEXT_PUBLIC_PUSH_DISABLED=1` kapatma yoludur: yayından sonra istemciler service worker kaydını ve önbelleklerini siler (çevrimdışı açılış ve fotoğraf paylaşımı da kalkar; aşağıdaki service worker notu). Public anahtar derlemede gömülür; değişince yeniden yayın gerekir (istemciler açılışta yeni anahtarla yeniden abone olur). Yayın kurulumu: aşağıda "Bildirimler (hosted kurulum)".

Claude geçişi notu: `ANTHROPIC_API_KEY` Vercel production'da tanımlı (2026-10-19). Preview'da tanımlı değil; preview deploy'larında chat `missing_provider_config` ile `500` döner. Release smoke için GitHub Actions secret'ı `ANTHROPIC_API_KEY` eklenene kadar `env:check:release` fail eder. `ANTHROPIC_MODEL` opsiyoneldir (Vercel env / GitHub `vars`); boşsa chat için kodun varsayılanı kullanılır (main'de `claude-sonnet-5-5`; `feat/agentik-asistan` ile `claude-haiku-5-5`). `ANTHROPIC_NUTRITION_MODEL` da opsiyoneldir; boşsa öğün, tabak ve etiket ayrıştırma `claude-opus-5-6` kullanır. `ANTHROPIC_MEMORY_MODEL` (2026-11-18) de opsiyoneldir; boşsa bellek revizyonu ve eski kayıtların taşınması `claude-sonnet-5-5` kullanır (`output_config.effort` destekleyen güncel nesil model olmalı). Eski Gemini key'leri artık okunmaz.

Web araması notu (2026-11-13): `AI_WEB_SEARCH_ENABLED` opsiyoneldir ve Vercel'de TANIMLI DEĞİL; özellik kapalıdır. Yalnız `1` açar (`0`/boş kapalı; başka değeri `env:check:*` ve web derlemesindeki denetim reddeder; anahtar `turbo.json` build env'indedir). Yalnız sunucudadır (`NEXT_PUBLIC_`/`EXPO_PUBLIC_` önekli adı `env:check:*` reddeder). Açmadan önce: (1) migration `20261113180000_add_ai_web_search_usage` hosted'a uygulanmış olmalı (uygulanmadıysa sayaç okunamaz ve arama kapalı kalır, fail-closed); (2) Anthropic Console > Settings > Capabilities'te web aramasının açık olduğu kontrol edilmeli (kapalıysa araçlı istek 400 alır; kod turu aramasız yeniden dener ve aracı 10 dk kapatır, Sentry'ye `web_search_rejected` düşer). Arama başı ~0,01 USD; sınırlar ve gözlem `AI_TOOL_CALLING_PLAN.md` > Web araması, `AI_OBSERVABILITY.md` > Web Araması Maliyeti. Console'da aylık harcama limiti önerilir.

Beslenme dış bağımlılığı: barkod araması sunucudan Open Food Facts API v2'ye gider (anahtarsız; tanımlayıcı User-Agent; ürün okumada IP başına dakikada ~15 istek sınırı, aşılırsa kullanıcıya 503 döner). Beslenme migration'ları (`20261020120000_add_nutrition`, `20261020130000_allow_nutrition_ai_log_routes`) hosted'da uygulandı (2026-10-30'da `list_migrations` ile doğrulandı).

Mobile M8 lokal/Expo public key adları:

```txt
EXPO_PUBLIC_SUPABASE_URL
EXPO_PUBLIC_SUPABASE_ANON_KEY
```

Opsiyonel hosted smoke key adları:

```txt
E2E_SECOND_USER_EMAIL
E2E_SECOND_USER_PASSWORD
```

GitHub release smoke ayrıca `E2E_BASE_URL`, `E2E_USER_EMAIL`, `E2E_USER_PASSWORD` ve Sentry release key'lerini zorunlu tutar. Eksik key authenticated/LLM testlerini skip ettirmez; workflow env validation adımında fail eder.

GitHub veritabanı yedeği (`db-backup.yml`) adları; eksikse iş akışı ilk adımda fail eder:

```txt
BACKUP_DATABASE_URL     (secret; salt-okunur lumimate_backup rolü, session pooler 5432)
BACKUP_AGE_RECIPIENTS   (variable; age açık anahtarları, satır başına bir; gizli değil)
BACKUP_HEARTBEAT_URL    (secret, opsiyonel; Healthchecks.io ping adresi)
```

Kurallar:

- Değerler yazılmaz.
- Key varlığı değerin doğru olduğu anlamına gelmez; kritik akışlar canlı smoke ile doğrulanır.
- Yeni preview branch açılırsa env scope tekrar kontrol edilir.
- `E2E_SECOND_USER_*` yalnızca cross-user ownership negatif smoke için opsiyoneldir.
- Mobile env key'leri public kabul edilir; service role, Anthropic key veya private secret Expo bundle'a konmaz.

## Supabase Hosted Durumu

Project ref:

```txt
rvxruspxuqgcdtsqfigh
```

Hosted migration history içinde bilinen son migration'lar (2026-11-02 `supabase migration list` ile doğrulandı; sonrakiler yayın notuna göre):

```txt
20261102120000_ai_usage_read_and_thread_management
20261111120000_add_recurring_tasks              (2026-11-11, tekrarlayan görevlerle yayına girdi)
```

Bekleyen: `20261111140000_add_push_notifications` (hatırlatma bildirimleri; kod yayından önce uygulanır, aşağıya bakın).

Asistan eylemleri ve Google Takvim: iki migration hosted'a uygulandı (2026-11-12 kullanıcı bildirimi; `supabase migration list` çıktısı bu belgeye henüz işlenmedi):

```txt
20261111160000_create_ai_tool_calls                (ai_tool_calls, eylem RPC'leri; ai_logs'a araç sayaçları ve "ai_action" route_type)
20261111160100_add_google_calendar_connections     (app_private.google_calendar_connections ve bağlantı RPC'leri)
```

- Sıra: main'in migration'larından (`20261111120000`, `20261111140000`, `20261111150000`) sonra, dosya adı sırasıyla. `20261111150000_add_idempotent_offline_writes`'in hosted durumu bu belgede kayıtlı değil; uygulamadan önce `supabase migration list` ile kontrol edilir.
- Web deploy'undan ÖNCE uygulanmalı. Yeni kod `ai_logs`'a yeni kolonlarla ve `ai_action` route_type'ıyla yazar, `ai_tool_calls`'ı okur ve RPC'lerini çağırır; migration'sız yayında log yazımı ve eylemler başarısız olur ("Yeniden yanıtla" eylem denetimi okunamadığı için 500 döner). Takvim migration'ı yalnız takvim env'leri tanımlanınca kullanılır ama aynı yayında uygulanır.

Web araması (bekleyen, hosted'a UYGULANMADI):

```txt
20261113180000_add_ai_web_search_usage             (ai_usage_daily.web_search_count, get_ai_web_search_usage, record_ai_web_searches; ai_logs.web_search_requests)
```

- Geriye uyumlu: yalnız kolon ve RPC ekler, mevcut RPC'leri değiştirmez. Bayrak kapalıyken yeni kod bu migration'a hiç dokunmaz; bayrak açıkken migration yoksa arama kapalı kalır. Yine de bayrak açılmadan ÖNCE uygulanır; sıra dosya adı sırasıdır (aynı gün açılan diğer dalların `20261113…` migration'larından sonra).

Hatırlatma paketi (bekleyen, hosted'a UYGULANMADI; dal `feat/hatirlatma-paketi`): `20261117100000_add_reminder_package` (`notification_preferences`'a yeni tercih sütunları, `tasks`/`task_recurrences.reminder_lead_minutes`, kuyruk türleri, `push_enqueue_due` ve `claim_deliveries` yeniden tanımı, `get/save_notification_settings`, `get_task_reminder_settings`, `set_task_reminder_lead`, `set_recurrence_reminder_lead`). Yeni env, cron işi ya da Vault sırrı yok (aynı dakikalık tick). Geriye uyumlu: yeni türler varsayılan kapalı, eski tercih RPC'leri aynen kalır, kuyruktaki eski görev satırları doğrulanmaya devam eder, saatinde bildiriminin anahtarı değişmedi. Web deploy'undan ÖNCE uygulanır; migration'sız yeni web'de Ayarlar > Bildirimler "yüklenemedi" der ve görev formunda Bildirim bölümü görünmez. pgTAP (`supabase/tests/reminder_package.test.sql`) yerelde koşulmadı (Docker kullanılmadı); migration'ın kendisi ve mevcut `push_notifications` testi yerel izole yığında uygulanıp koşuldu.

Google Takvim etkinlikleri Plan ve Bugün'de (`GOOGLE_CALENDAR_INTEGRATION.md` > Plan ve Bugün'de etkinlikler): `20261117110000_add_google_calendar_display_calendars` hosted'a henüz uygulanmadı (2026-11-17; `feat/takvim-etkinlikleri` dalı; kod sonra #91 ile `main`'e girdi, sonraki hosted durumu bu belgede doğrulanmadı: `supabase migration list` ile bakılır). Bağlantı satırına kolon, tetikleyici ve iki RPC ekler; mevcut RPC'leri değiştirmez. Yeni env, Vault sırrı ya da cron yok. Web deploy'undan ÖNCE uygulanır: migration'sız yayında etkinlik route'u ve Ayarlar'daki takvim seçimi 500 döner, Plan ve Bugün etkinliksiz (bugünkü gibi) çalışır, asistan etkilenmez.

Ajan test hesabı işareti (`AI_QA_PLAYWRIGHT.md` > Ajan Test Hesabı): `20261125100000_add_agent_test_accounts` hosted'a henüz uygulanmadı (2026-11-25; dal `feat/ajan-test-ortami`; yerelde taklit Supabase + taklit pgTAP ile migration zinciri ve `supabase/tests/agent_test_accounts.test.sql` koşuldu, gerçek pgTAP CI'da). `app_private.agent_test_accounts` (RLS açık, politika yok, anon/authenticated yetkisiz) ve `public.is_agent_test_account()` (yalnız `authenticated`, yalnız oturum sahibi için) ekler; hiçbir uygulama akışı bunu okumaz, satır içermez. Uygulamadan sonra test hesabı admin SQL ile işaretlenir (komut `AI_QA_PLAYWRIGHT.md`'de; e-posta/kimlik repoya yazılmaz). Migration'sız ya da satırsız test modu açılmaz (kapalı başarısızlık); web deploy'uyla sıra bağımlılığı yok. Yeni yerel (yalnız geliştirici makinesi, Vercel'de yok) env adları: `LIVE_ACCOUNT` (`real`|`test`, boş = `real`), `LIVE_TEST_SESSION_DIR` (varsayılan `~/.lumimate-oturum-test/`), `TEST_WRITES_LOG`.

Öğün kalemlerinin ekleme sırası (`NUTRITION_PLAN.md` > Veri modeli, `add_meal_entries`): `20261124100000_meal_entries_insert_order` hosted'a uygulandı (2026-11-24, `db push`; hosted'da son migration kaydı ve yeni işlev gövdesi sorguyla doğrulandı; pgTAP CI'da geçti). Yalnız `app_private.add_meal_entries` gövdesini yeniden tanımlar (kalemler dizideki sırayla, `created_at = updated_at` açıkça artan zamanla yazılır); tablo, varsayılan, imza ve dönüş tipi değişmez. Yeni env, Vault sırrı ya da cron yok. Merge'den önce uygulanır; eski web migration'lı veritabanında aynen çalışır, migration'sız yayında yalnız aynı anda eklenen kalemlerin sırası rastgele kalır (bugünkü gibi).

Birden çok Google hesabı ve Google Görevler (`GOOGLE_CALENDAR_INTEGRATION.md` > Kurulum): `20261123100000_google_calendar_multi_account` hosted'a uygulandı (2026-11-24: hosted migration listesinde son kayıt olarak doğrulandı; kod #98 ile `main`'de; pgTAP CI'da koşar, yerelde yalnız taklit pgTAP ile koşuldu). Aynı bağlantı tablosunu hesap başına satıra evrimleştirir (birincil anahtar `id`, en çok 3 hesap, toplam 10 takvim), hesap kimlikli yeni RPC'ler ekler, eski parametresiz RPC'leri varsayılan hesaba bakacak biçimde yeniden tanımlar ve hesap değişiminde seçimi sıfırlayan tetikleyiciyi kaldırır. `20261117110000`'ın kolonunu kullanır; ondan sonra uygulanır. Web deploy'undan ÖNCE uygulanır: migration'sız yeni web'de Ayarlar'daki Google Takvim bölümü "yüklenemedi" der, bağlanma başlatılamaz, Plan ve Bugün etkinliksiz çalışır, asistana takvim ve Google Görevler aracı sunulmaz. Migration uygulanıp eski web çalışırken eski RPC'ler varsayılan hesapla eski davranışı sürdürür. Yeni env, Vault sırrı ya da cron yok. GCP adımı yapıldı (2026-11-25): `lumimate-takvim` projesinde Google Tasks API etkin, OAuth onay ekranı Data Access'te `https://www.googleapis.com/auth/tasks` kapsamı kayıtlı (aşağıdaki GCP maddesi).

Takvim adresi (görevlerin iCalendar beslemesi, `CALENDAR_FEED.md`): `20261116120000_add_calendar_feeds` hosted'a henüz uygulanmadı (2026-11-16; yalnız yerel izole Supabase'de `db reset`, `db lint` ve pgTAP ile denendi). Yeni env yok. Merge'den önce uygulanır; migration'sız yayında Ayarlar'daki "Takvim adresi" satırı "durumu okunamadı" der ve adres oluşturulamaz, başka bir akış etkilenmez.

Haftalık değerlendirme (İlerleme): `20261116130000_add_weekly_reviews` hosted'a henüz uygulanmadı (2026-11-16; yalnız yerel izole Supabase'de migration zinciri ve pgTAP ile denendi). Yeni env yok (model sohbetin `ANTHROPIC_MODEL` / `ANTHROPIC_API_KEY`'ini kullanır). Web deploy'undan ÖNCE uygulanır; migration'sız yayında İlerleme'deki haftalık değerlendirme paneli "Haftanın verileri yüklenemedi" der, `weekly_review` log satırları route_type check'ine takılır (log yazımı hatayı yutar), başka akış etkilenmez. Migration `ai_logs_route_type_check`'i `20261111160000`'deki son listeye `weekly_review` ekleyerek yeniden kurar: sonradan route_type ekleyen migration bu değeri korumalıdır.

### Bildirimler (hosted kurulum)

Migration `pg_cron` (pg_catalog), `pg_net` (extensions) ve `supabase_vault` uzantılarını `if not exists` ile açar ve üç cron işi kurar: `lumimate-push-tick` (her dakika), `lumimate-recurring-tasks` (21:05 UTC = 00:05 İstanbul, `generate_recurring_tasks_for_all_users(7)`), `lumimate-push-cleanup` (00:20 UTC). Vault'a sır yazmaz; sırlar yokken tick hiçbir istek atmaz. Gönderimi açmak için iki Vault sırrı gerekir (değerler yazılmaz):

```txt
lumimate_push_dispatch_url      https://app.lumimateai.com/api/push/dispatch
lumimate_push_dispatch_secret   Vercel PUSH_DISPATCH_SECRET ile aynı değer
```

Kontrol: `select jobname, schedule from cron.job;`, `select status, count(*) from app_private.push_deliveries group by 1;`, `select status_code, count(*) from net._http_response group by 1;` (pg_net yanıtları 6 saat tutulur). Service worker adresi `https://app.lumimateai.com/_next/static/service-worker/sw.js` `Service-Worker-Allowed: /` başlığıyla dönmelidir; dönmüyorsa kapsam `/` kaydı reddedilir.

Tarihsel not: `20260714173000_harden_task_integrity_and_queries` 2026-10-19'da PR #33 merge'ünden önce Supabase MCP `apply_migration` ile hosted ortama uygulandı; MCP'nin atadığı version history'de repo version'ına (`20260714173000`) eşitlendi. Post-apply kontrol: legacy `Is` label kalmadı, orphan link yok, task sayısı korundu, yeni RPC'ler yalnız `authenticated` için açık, security advisor'da yeni bulgu yok.

Notlar:

- Legacy `001 002 003 004 005 006 008` migration version'ları hosted migration history'de applied olarak repair edildi; bu işlem schema SQL çalıştırmadı.
- `007_task_atomic_rpc_and_progress.sql`, hosted history'deki `20260522161655_task_atomic_rpc_and_progress` ile eşleşmek için localde timestamp'li ada taşındı; SQL içeriği değişmedi.
- Onboarding migration apply sonrası hosted DB'de `user_preferences`, `onboarding_responses`, `product_events`, public/private RPC yüzeyi, RLS/grants, idempotency, invalid payload rejection ve product event PII guard transaction rollback smoke ile doğrulandı.
- Eski migration dosyaları bu branch'te rewrite edilmez.

## Veritabanı Yedeği

Tasarım, kurulum komutları ve geri yükleme: `DATABASE_BACKUP.md`. Durum (2026-12-07): canlıda çalışıyor; ilk elle çalışma yeşil, sonraki çalışmalar her gün 05:41 (İstanbul).

- [x] İki age (X25519) anahtar çifti üretildi (2026-12-07); özel anahtarlar kullanıcının bilgisayarında, parola yöneticisine taşınması kullanıcıda
- [x] `lumimate_backup` rolü canlıda açıldı (`bypassrls`, `pg_read_all_data`, salt-okunur varsayılan, bağlantı sınırı 5), parolası SCRAM özetiyle verildi (2026-12-07 sorguyla doğrulandı)
- [x] `BACKUP_DATABASE_URL` secret tanımlandı (biçimi ilk çalışmada doğrulanacak)
- [x] `BACKUP_AGE_RECIPIENTS` variable tanımlandı (2026-12-07, iki alıcı)
- [x] İlk elle çalışma yeşil (2026-12-07; geri yükleme karşılaştırması CI'da geçti); yedek yerelde iki anahtarla açıldı. Yerelde `restore-check.sh` provası yapılmadı (Docker kullanılmadı)
- [ ] (Opsiyonel) depo artifact/günlük saklaması 400 güne çıkarıldı; Healthchecks.io ping'i tanımlandı

## Dashboard / Manuel Ayarlar

Repo env dosyasında tutulmayan ama public beta için kontrol edilmesi gerekenler:

- Supabase leaked password protection: kod/migration yüzeyi değildir; Free planda açılamadığı için accepted external platform limitation (aşağıdaki not).
- Supabase Auth SMTP / Resend ayarları.
- Google OAuth Client ID/Secret (giriş).
- Production Site URL.
- Auth redirect URLs.
- Google Takvim için ayrı GCP projesi, onay ekranı ("In production") ve "Web application" OAuth client'ı (2026-11-12: proje `lumimate-takvim` açıldı; onay ekranının Branding'i (ana sayfa, `https://app.lumimateai.com/gizlilik` gizlilik adresi, yetkili alan adı `lumimateai.com`) ve yayına alınması bekliyor; `GOOGLE_CALENDAR_INTEGRATION.md` > Kurulum; o belgeye göre 2026-11-13 itibarıyla Branding dolu ve yayın durumu "In production"). 2026-11-23: Google Görevler için "Google Tasks API" açılmalı ve Data Access'e `https://www.googleapis.com/auth/tasks` eklenmeli; 2026-11-25'te ikisi de yapıldı (konsolda "Status: Enabled" ve kayıttan sonra kapsam listesinde görüldü). Gerçek hesapla Görevler izni henüz denenmedi. Girişin Google OAuth ayarlarından bağımsızdır.

Leaked password protection notu:

- Bu repo veya migration yüzeyiyle kapatılamayan accepted external platform limitation olarak tutulur; aktif roadmap/gate aksiyonu değildir.
- 2026-10-30: security advisor `auth_leaked_password_protection` WARN veriyor. HaveIBeenPwned kontrolü Supabase Pro ve üstü planlarda var; organizasyon `free` planda olduğu için WARN bilinçli kabul edilir. Plan Pro'ya geçerse Dashboard > Authentication > Password security'den açılmalı.
- Minimum şifre uzunluğu bilinçli olarak 6'dır. Değişirse `supabase/config.toml` `minimum_password_length`, canlı Auth ayarı ve `apps/web/components/auth/auth-validation.ts` `MIN_PASSWORD_LENGTH` birlikte güncellenir.

## Public Beta Kalan Gate

Critical:

- Critical blocker yok.

Important:

- Kalan audit bulguları (Expo SDK zinciri low/moderate'leri ve patch'siz `image-size`/`zod@3` high'ları) `DEPENDENCY_AUDIT_PLAN.md` içinde izlenir.
- Fresh Supabase bootstrap öncesi hosted/local migration baseline kontrol edilmeli.

## .env.local.example

Lokal örnek dosyada app'in kullandığı key adları ve E2E key'leri tutulur. Supabase SMTP, Google OAuth (giriş), Site URL ve redirect URL ayarları dashboard/Vercel tarafındadır; app runtime env'i gibi yazılmamalıdır. Google Takvim'in dört (+1) anahtarı ve web araması bayrağı (`AI_WEB_SEARCH_ENABLED`) ise app runtime env'idir ve örnek dosyada yer alır (yerel dönüş adresi `http://localhost:3000/api/integrations/google-calendar/callback`).

Web app env'i `next dev`, `build` ve `start`'ta şu öncelikle okur: süreç/hosting env > `apps/web/.env*` > kök `.env*` (kök dosyaları `apps/web/lib/env/root-env.ts` Next'in dosya sırasıyla, yalnız tanımsız anahtarlar için ve sunucu başlarken yükler; kökte değişiklikten sonra sunucu yeniden başlatılır). Turbo strict env modu `npm run dev`/`build` görevlerine shell'den yalnız `turbo.json`'da izin verilen anahtarları geçirir; env dosyaları bundan etkilenmez ve `build` cache'i iki konumdaki `.env*` dosyalarını girdi sayar.
