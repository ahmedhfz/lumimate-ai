# Mimari

Bu dosya kalıcı teknik mimariyi özetler. Canlı/env durumu `ENVIRONMENT_STATUS.md`, güncel gate'ler `CURRENT_STATUS.md`, kararlar `DECISIONS.md` içindedir.

## Stack

- npm workspaces + Turborepo monorepo.
- Node.js 24 LTS + npm 11.12.1.
- `apps/web` altında Next.js 16 App Router.
- `apps/mobile` altında Expo SDK 57 + React Native 0.86 TypeScript uygulaması.
- React 19 + TypeScript.
- Tailwind CSS.
- Supabase Auth, Supabase Postgres, RLS ve RPC.
- Anthropic Claude API, resmi `@anthropic-ai/sdk` ile server-side route üzerinden.
- Sentry runtime exception monitoring.
- Playwright E2E smoke.

## İsimlendirme ve Kalıcı Kimlikler

- Kullanıcıya görünen ürün adı `LumiMate AI`.
- GitHub ve Vercel project slug'ı `lumimate-ai`.
- Production uygulama adresi `app.lumimateai.com`; kök `lumimateai.com` oraya `308` ile yönlenir.
- Workspace package scope'u `@lumimate/*`, browser storage prefix'i `lumimate:*` ve mobile deep-link scheme'i `lumimate://` olarak korunur.
- Supabase project ref ve bu ref'ten türeyen API URL'leri yeniden adlandırılmaz.
- GitHub Actions credential'sız PR quality/schema gate'i ve ayrı hosted release smoke.

## Ana Klasörler

```txt
apps/web/app/         App Router route'ları
apps/web/components/  UI ve feature componentleri
apps/web/lib/         data layer, AI, monitoring, Supabase client'ları
apps/mobile/          Expo TypeScript mobile bootstrap
packages/shared/      framework bağımsız type/constant/business rule iskeleti
packages/design/      ortak design token kategori iskeleti
packages/config/      ileride ortak configler için yer tutucu
packages/api-client/  ileride backend API contract/client alanı
supabase/migrations/ SQL migration geçmişi
tests/e2e/           Playwright smoke testleri
docs/                source-of-truth dokümantasyon
```

## Route Scope

Public beta aktif route'ları:

- `/`: yalnız yönlendirir (auth-first). Session yoksa `/login`, varsa `/dashboard/today`.
- `/login`, `/signup`, `/verify-email`, `/forgot-password`, `/reset-password`: auth ekranları (`components/auth/AuthShell`). `/login?next=` girişten sonra dönülecek adresi taşır (bkz. Auth).
- `/auth/callback`: OAuth ve e-posta bağlantısı dönüşü; güvenli relatif `next`.
- `/gizlilik`: gizlilik politikası; girişsiz ve statik (Supabase okumaz). Google Takvim OAuth onay ekranının gizlilik adresidir; `/privacy` buraya kalıcı (308) yönlenir (`next.config.ts`).
- `/onboarding`: yalnız yönlendirir. Oturumluyu `/dashboard/today`'e (tanışma orada açılır), oturumsuzu `/signup`'a gönderir.
- `/share`: paylaş menüsü hedefi (manifest `share_target`, GET). Veri okumaz/yazmaz; `title`/`text`/`url`'den görev başlığı üretir ve `/dashboard/today?add=task&title=` adresine yönlendirir (bkz. PWA).
- `/dashboard/today`: Bugün. `?close=day` "Günü kapat" panelini saatten bağımsız bir kez açar ve adresten silinir (akşam bildirimi için; `lib/quick-entry.ts` `closeDayHref`).
- `/dashboard/day-flow`: Gün Akışı (Bugün'ün alt görünümü).
- `/dashboard/plan`: Plan; `?task=&date=` görev detayını açar.
- Bütün dashboard sayfalarında `?add=task[&title=]` görev ekleme panelini (bugün tarihli, başlık doluysa o başlıkla) açar (bkz. PWA).
- `/dashboard/companion`: Asistan (AI sohbeti).
- `/dashboard/nutrition`: Beslenme; `?add=meal` öğün ekleme panelini, `&method=camera` ile kamerayı açar; `&meal=breakfast|lunch|dinner|snack` paneli saatten bağımsız o öğünle açar (öğün hatırlatması).
- `/dashboard/progress`: İlerleme (seri, rank/XP, haftalık değerlendirme, son 7 gün, içgörüler, bellek). `?review=week` haftalık değerlendirme panelini en yeni değerlendirilebilir haftayla, `&week=YYYY-MM-DD` o haftayla (12 haftalık pencereye oturtulur) açar; parametreler bir kez okunup adresten silinir (hızlı giriş parametreleriyle aynı yol).
- `/dashboard/settings`: Ayarlar, Genel ve AI sekmeleri. `?tab=ai-memory` (ya da `ai`) AI sekmesini açar; diğer eski `?tab=` değerleri Genel'e düşer. `&open=memory` "Lumi'nin belleği" panelini de açar (sohbetteki "Yönet"; parametre bir kez okunup adresten silinir). `&calendar=<sonuç>` (başarıda ayrıca `&account=<hesap kimliği>`) Google Takvim bağlanma dönüşünü bir kez toast olarak gösterir; iki parametre de adresten silinir. AI > Bağlantılar'da Google Takvim, "Takvim adresi" (görevlerin iCalendar beslemesi), hava durumu ve "Ana ekran kısayolları" (kişisel API anahtarları) satırları durur.
- `/api/v1/tasks`, `/api/v1/water` (POST): kişisel API; oturumsuz, `Authorization: Bearer <kişisel anahtar>`. Sözleşme ve güvenlik modeli `PERSONAL_API.md`.
- `/api/v1/calendar/<belirteç>.ics` (GET): takvim adresi, görevlerin salt-okunur iCalendar beslemesi. Oturumsuz ve bilerek köken denetimsizdir (takvim sunucuları çerezsiz, Origin'siz okur); kimlik adresteki gizli belirteçtir, `proxy.ts` matcher'ı `/api/v1/` yollarını dışarıda bırakır. Sözleşme ve güvenlik modeli `CALENDAR_FEED.md`.

`/dashboard/streak`, `/dashboard/reports` ve `/dashboard/suggestions` eski bağlantılar için korunur ve `/dashboard/progress`'e yönlenir.

Eski `/dashboard/habits`, `/dashboard/goals`, `/dashboard/weekly`, `/dashboard/profile` route'ları şu an public beta scope dışıdır.

## Web UI Katmanı

Tasarım sistemi ve UI kuralları `DESIGN_SYSTEM.md` içindedir.

- `app/layout.tsx`:
  - Inter'i `next/font` ile kendi barındırır.
  - İlk boyama betiği şunları yapar: Chromium'da cam kırılma sınıfını (`html.lm-refract`) ekler, temalı route'larda görünüm ayarlarını `html` özniteliklerine yazar, `theme-color`'u geçerli temaya göre yönetir.
  - Kırılma SVG filtresini (`#lmRefract`) taşır.
- Dashboard kabuğu `components/layout/DashboardShell.tsx` şu sırayla sarar:
  - `SettingsApplier`, `AppBackground`, `DashboardDataProvider`.
  - `OnboardingDraftSubmitter` ve `OnboardingRoot` (tanışma ve tanıtım durumu, `useOnboarding`).
  - `ShellLayout`: mobil üst bar ve gooey alt nav, web kenar çubuğu, komut paleti, "+" görev paneli, `ToastProvider` ve onboarding katmanı (`IntroHost`).
- Auth kabuğu `components/auth/AuthShell.tsx` kendi `SettingsApplier`, arka plan ve toast sağlayıcısını kurar.
- Route dosyaları incedir. Ekranlar `components/<alan>` altındadır: `assistant`, `nutrition`, `progress`, `settings`, `dashboard/{today,day-flow,plan}`, `onboarding`, `auth`. Görev panelleri `components/tasks` altındadır.
- Kabuk verisi: Lumi önerileri ve komut paletinin "bugün" listesi `useDashboardTasks().todayRangeTasks` / `todayRangeStatus` okur.
  - Yüklü aralık (`loadedRange`) bugünü içermiyorsa, ör. Plan başka bir aydaysa, bugünün ayı ayrıca yüklenir.
  - Kabuğa `useDashboardDefaultTaskRange` eklenmez; Plan'ın aralığıyla çekişir.
- Görünüm ayarları tarayıcıda (`localStorage` `lumimate:settings`) tutulur.

## Onboarding ve Kullanıcı Meta Verisi

- Tanışma ve sayfa tanıtımları `components/onboarding` altındadır: `OnboardingRoot` hangi akışın açılacağına karar verir, `IntroFlow` adımları çizer, saf durum mantığı `lib/onboarding/intro-state.ts` içindedir.
- Cinsiyet (`sex`), doğum günü (`birth_date`) ve tanıtım durumu (`intro_state`: `welcome`, `today`, `plan`, `assistant`, `nutrition`, `progress`) Supabase auth `user_metadata`'da tutulur.
  - Okuma `getUser()` ile ağdan yapılır; yazma `auth.updateUser({ data })` ile sıralı yapılır.
  - Şema değişikliği yoktur. `user_metadata` kullanıcı tarafından yazılabildiği için yetki kararında kullanılmaz.
- Tanışma yalnız yeni hesapta açılır: meta veride `intro_state` yoktur ve `profiles.onboarding_completed` false'tur. Tanışma bitince bütün sayfa tanıtımları bekler duruma geçer; "Tanıtımları yeniden göster" aynı duruma döndürür.
- Sayfa tanıtımlarının AI tercih cevapları `PATCH /api/user-preferences` (`update_user_preferences`) ile kaydedilir.
- Beslenme tanıtımı hedefleri `calculateNutritionTargets` ile hesaplar ve `upsert_nutrition_profile` + `upsert_weight_log` ile yazar. Profilden cinsiyet/doğum günü düzenlemesi meta veriyi ve varsa beslenme profilini günceller.
- Tanışma tamamlanınca `product_events`'e `onboarding_completed` yazılır (yalnız atlanan adım bayrakları; cevap yok).
- Eski misafir taslağı (`lumimate:onboarding-draft:v1`) yalnız okunur. `OnboardingDraftSubmitter` geçerli taslağı geriye uyum için `POST /api/onboarding/complete` → `complete_onboarding` ile bir kez gönderir.

## Auth

- Aynı-köken denetimi (CSRF): çerezli oturumla durum değiştiren ya da AI kotası ve sağlayıcı maliyeti harcatan her route isteğin `Origin` başlığını ister (`lib/security/same-origin.ts`; Origin yoksa, `null` ise ya da başka kökense 403 `{ error: "İstek kaynağı doğrulanamadı." }`). Kabul edilen köken isteğin URL kökeni ya da tarayıcının gönderdiği `Host` / `X-Forwarded-Host`'tur (yerel ağ IP'si, `next start`, Vercel önizleme adresi); route ek köken de verebilir. Sıra: oturum (401) → köken (403) → yazma, kota, sağlayıcı. Bazı route'larda gövde doğrulaması (400) oturumdan önce gelir; yan etkisizdir.
  - Denetlenen: `POST /api/ai/chat`, `POST /api/ai/actions/[id]`, `/api/ai/chat/threads` (POST/PATCH/DELETE), `/api/ai/memory` (POST/PUT/PATCH), `POST /api/ai/memory/versions`, `PATCH /api/user-preferences`, `POST /api/nutrition/parse` (`ai_logs` kaydı, bağlam okuma, kota ve Anthropic çağrısından önce), `POST /api/ai/weekly-review` (oturumdan da önce; okuma, üretim hakkı ve Anthropic çağrısından önce), `POST /api/onboarding/complete`, `POST /api/product-events`, `/api/weather/location` (PUT/DELETE), `/api/integrations/google-calendar` (PATCH varsayılan hesap / DELETE hesabı kaldır), `POST .../connect`, `POST .../events` ve `/api/integrations/google-calendar/calendars` (POST/PUT) (hepsi env'deki dönüş adresinin kökenini de kabul eder). `POST .../events` ve `POST .../calendars` okumadır ama Google'a gider (kota): aynı kökenli GET Origin taşımadığı için POST'tur.
  - Bildirim route'ları (`POST /api/push/action`, `POST /api/push/test`) kendi denetimini kullanır (`lib/push/request-guard.ts`: Origin host'u aynı, `Sec-Fetch-Site` varsa `same-origin`, gövde JSON). Service worker'ın eylem isteği de Origin taşır.
  - Bilerek muaf: kişisel API `/api/v1/*` (çerez taşımaz, kimlik `Authorization` başlığındaki anahtardır; `proxy.ts` matcher'ı bu yolları dışarıda bırakır, `PERSONAL_API.md`); `POST /api/push/dispatch` (çerezsiz; pg_cron tick'i `Bearer` sırrıyla çağırır); `GET .../google-calendar/callback` ve `GET /auth/callback` (sağlayıcıdan dönen GET gezinmesi; koruma şifreli state çerezi ve PKCE); `/share` (paylaş menüsü hedefi; veri okumaz ve yazmaz, yalnız yönlendirir; işletim sisteminin başlattığı gezinme POST'u Origin taşımayabilir).
  - Diğer GET route'ları denetlenmez: yalnız okurlar, kota ya da ücretli sağlayıcı harcatmazlar (barkod ve şehir araması ücretsiz Open Food Facts / Open-Meteo'ya gider) ve tarayıcı aynı kökenli GET'te Origin göndermeyebilir.
  - Envanter: `apps/web/tests/unit/same-origin-routes.test.mjs` `app/` altındaki her route handler'ını sınıflandırır. Yeni route ya da yöntem tabloya eklenmeden, korunan bir handler'dan denetim çağrısı kalkınca ya da korunan route'un 403 bekleyen testi yoksa test kırılır.
  - Oturum çerezleri `SameSite=Lax`'tır (`@supabase/ssr` varsayılanı): güncel tarayıcıda başka siteden gelen POST zaten oturum çerezi taşımaz. Köken denetimi bunun üstüne ikinci katmandır: aynı sitedeki başka kökenlere (alt alan adları), SameSite uygulamayan tarayıcılara ve ileride değişebilecek çerez ayarına karşı.
- Supabase server/browser client'ları `apps/web/lib/supabase/server.ts` ve `apps/web/lib/supabase/client.ts` içindedir.
- Mobile Supabase React Native client `apps/mobile/src/lib/supabase.ts` içindedir.
- `apps/web/proxy.ts` Supabase auth cookie refresh akışını yönetir; `getClaims()` süresi dolmuş token'ı yeniler ve ES256 access token'ı önbellekteki JWKS ile yerelde doğrular.
- Sunucu tarafı kimlik (dashboard layout, `/`, `/login`, `/onboarding` ve API route'ları) `apps/web/lib/supabase/session-user.ts` `getSessionUser` ile alınır: yerel JWT doğrulaması, her istekte Auth sunucusuna tur yok. Ödünleşim: çıkış yapılmış ya da iptal edilmiş oturumun token'ı süresi dolana kadar (en çok 1 saat) geçerli sayılır; veri erişimini yine RLS sınırlar. `user_metadata` okuyan kod `getSession()`/`getUser()` kullanır.
- Dashboard route'ları server-side auth guard ile korunur.
- Girişten sonra hedefe dönüş: `proxy.ts` istenen yol ve sorguyu `x-lumimate-path` istek başlığıyla iletir (istemcinin gönderdiği aynı adlı başlık ezilir). Dashboard layout oturum yoksa `/login?next=<adres>` adresine yönlendirir (hedef `/dashboard/today` ise yalnız `/login`). Giriş ekranı (sunucuda oturum varsa doğrudan, e-posta/şifre girişinden sonra istemcide) ve Google girişi (`/auth/callback?next=`) bu adrese döner; OAuth dönüşü başarısızsa giriş ekranı hedefi korur. Kayıt ve e-posta doğrulama akışları hedefi taşımaz, Bugün'e gider.
- `next` yalnız `apps/web/lib/auth-redirect.ts` `getSafeNextPath` ile kabul edilir (açık yönlendirme koruması): "/" ile başlayan, "//", ters bölü, boşluk ya da kontrol karakteri içermeyen, en çok 4096 karakterlik ve URL ayrıştırmasıyla değişmeyen aynı-origin yollar. Değilse `/dashboard/today`.
- Auth sonrası `bootstrap_user` RPC kullanılır.
- Mobile M8 auth sonrası da `bootstrap_user` RPC kullanır; auth state `onAuthStateChange` event'i, tek in-flight bootstrap ve epoch guard ile uygulanır.
- Auth provider teknik hataları kullanıcıya raw gösterilmez.
- SMTP/OAuth ayarları Supabase Dashboard tarafında doğrulanır.
- Mobile M8 session persistence AsyncStorage ile yapılır; SecureStore / Keychain / Keystore production öncesi ayrı security hardening adayıdır.

## Task / Progress Data Flow

- UI `apps/web/lib/use-dashboard-data.ts` ve data layer üzerinden çalışır.
- Mobile Today `apps/mobile/src/services/tasks.ts` içindeki sade Supabase service layer üzerinden çalışır.
- Web/mobile task reads yalnız `list_tasks_in_date_range` bounded cursor RPC'sinden gelir; eski şema için direct-table fallback yoktur.
- Web dashboard sayfaları ihtiyaç duydukları tarih aralığını `useDashboardTaskRange` / `useDashboardDefaultTaskRange` ile bildirir; Plan'ın seçtiği aralık diğer sayfalara taşınmaz ve yalnız en son task/analytics isteği state'e yazar.
  - Aralık `getTaskListRange` (`lib/features/date/range.ts`) ile hesaplanır: ayın 42 günlük ızgarası; ızgara bugünü içeriyorsa başı bugünden önceki 7 güne (`CARRYOVER_DAYS`) kadar uzatılır (en çok 48 gün). Bugün, Plan ve Gün Akışı aynı hesabı kullandığı için aynı ayda üçü aynı istektir.
  - Bugün'ün "Dünden kalanlar"ı (önceki 7 günün açık, tekrarsız görevleri) bu listeden okunur; ayrı sorgu ya da RPC yoktur. `todayRange` `todayRangeTasks`'ın aralığıdır; pencereyi tam kapsamayan listede kalanlar gösterilmez. "Bırak" sessiz silmedir (`dropTask` / `restoreTask`: `deleteTask` ile aynı arşivleme ve geri yükleme, ama `deletedTask` dolmaz; çağıran birden çok görevi tek "Geri al"lı toast'la duyurur).
- App modeli `apps/web/lib/features/tasks` mapper/selector katmanında üretilir.
- Task create/update/complete/archive/restore RPC/service sınırında kalır.
- Web görev yazmaları iyimserdir (`lib/features/tasks/mutation-controller.ts`, kanca `use-dashboard-data.ts`):
  - Değişiklik ana listeye ve bugün görüntüsüne hemen uygulanır. Havadaki okuma (ör. Plan'da aralık değişimi) atılmaz: sonucu gelince bekleyen değişiklikler değişiklik günlüğünden (`OptimisticJournal`) üstüne yeniden uygulanır. Bir değişiklik, sonucundan sonra başlayan ilk başarılı okumaya kadar günlükte kalır. RPC'ler `mutation-queue.ts` sıra kuyruğundan tek tek gider ("Geri al" ilk isteğin önüne geçmez). Başarıda profil/analitik yenilenir; liste yalnız kuyruk boşalınca sunucudan yeniden okunur ve son durum kesinleşir. Gösterilen liste varken bu arka plan okuması düşerse (ör. çevrimdışı) liste silinmez.
  - Hata olursa yalnız o işlemin değişikliği geri alınır (araya giren işlemler korunur).
  - `saveTask` (ekle, düzenle, ertele) sunucuyu beklemeden döner: panel hemen kapanır, toast hemen çıkar. Sunucu hatası `taskNotice` olarak yayımlanır, `TaskNoticeToast` "Görev eklenemedi · Tekrar dene" gösterir. `toggleTask`, `deleteTask` ve `undoDeleteTask` sonucu sunucu cevabıyla döner; hatayı çağıran gösterir.
  - Silme `deletedTask`'ı silmeyle aynı anda doldurur ("Geri al" toast'ı hemen çıkar). Toast o silmeye bağlıdır: yeni işlemin toast'ı yerini alınca kapanır ve `dismissDeletedTask(task)` yalnız o silmeyi temizler. "Geri al" görevi hemen geri getirir; geri yükleme hatasında görev yeniden kalkar.
  - Yeni (tekrarsız) görevin kimliğini istemci üretir (UUID) ve sunucu aynı kimlikle yazar (`create_task_with_id`); liste anahtarı ve açık panel hiç değişmez. Tekrarlı görevin ilk örneğinin kimliğini sunucu ürettiği için o, cevaba kadar geçici kimlikle (`tmp-…`) listededir; sunucudan okunan liste `TaskIdRegistry.toClient` ile geri eşlenir. Bu arada yapılan tamamlama/silme kuyrukta oluşturmanın ardından sunucu kimliğiyle gider; oluşturma başarısızsa bu bağlı istekler sunucuya gönderilmez.
  - Ekleme ve tamamlama/geri açma kalıcı kuyruktan gider ve çevrimdışıyken de çalışır (bkz. Çevrimdışı Veri Katmanı); düzenleme, erteleme, silme, geri yükleme ve tekrar kuralı internet ister.
  - Hata metinleri `lib/features/tasks/feedback.ts`: tarayıcı çevrimdışıysa "Bağlantı yok · …", değilse ne olmadığı ve "Tekrar dene".
- Hızlı ekleme: görev adındaki Türkçe tarih/saat ifadesi ("yarın 9'da", "cuma 14:30", "bugün akşam") tarayıcıda, AI'sız ayrıştırılır (`lib/features/tasks/quick-parse.ts`); form ifadeyi vurgular, tarih/saati uygular ve kayıtta addan çıkarır, çipten geri alınabilir (`components/tasks/quick-add.ts`). Addaki bağlantıların (http(s):// ya da www.) içi aranmaz: paylaşılan başlıktaki "…/2026/11/05/…?t=14:30" tarih/saat sayılmaz, bağlantı bozulmaz.
- Tekrarlayan görevler (karar kaydı `DECISIONS.md` > Database / Supabase):
  - Kural `task_recurrences` tablosundadır (tür, günler, ayın günü, başlangıç/bitiş, yerel saatli görev şablonu, `timezone`, `stopped_at`). Örnekler gerçek `tasks` satırı olarak önceden üretilir (`source = 'recurring'`, `recurrence_id`, `occurrence_date`; `(recurrence_id, occurrence_date)` tekil). Seri, XP, haftalık analitik, Plan/Gün Akışı, AI bağlamı ve mobil örnekleri normal görev gibi okur; tamamlama, silme, düzenleme ve erteleme mevcut görev RPC'leriyle yalnız o satırı değiştirir.
  - Üretim her zaman bugünden (kuralın saat dilimi) ileriye ve en fazla bugün + 92 güne kadardır; geçmişe örnek üretilmez. Kural yazmaları (oluştur, güncelle) bu pencereyi kendisi doldurur. Web, okuduğu her aralık için oturumda gün başına bir kez `ensure_recurring_tasks`'ı okumayla paralel çağırır; yeni örnek eklendiyse liste bir kez daha okunur (`use-dashboard-data.ts`). Uygulama açılmadan üretim için `app_private.generate_recurring_tasks_for_all_users` vardır; zamanlaması (pg_cron) henüz kurulmadı.
  - Kural eşleşmesi SQL'de `app_private.recurrence_matches_day`, istemcide `@lumimate/shared` (`recurrenceMatchesDate`, `firstRecurrenceDate`) ile aynıdır. Özet metinleri ve form yardımcıları `lib/features/tasks/recurrence.ts`'tedir.
  - Web: yeni görevde `TaskFormValues.recurrence` verilirse `createTask` `create_recurring_task`'ı çağırır; ilk örnek iyimser olarak hemen listeye girer (kural kimliği sonraki okumayla gelir). Kural güncelleme ve durdurma sunucu onaylıdır (hangi örneklerin değişeceğini sunucu bilir), sıra kuyruğundan gider ve kuyruk boşalınca liste yeniden okunur. Kural formu şablonu `task_recurrences`'tan RLS altında okur.
- XP/rank/streak etkileri client UI içine yayılmaz.

## Çevrimdışı Veri Katmanı

Web, bağlantı koparsa ya da zayıfken son verileri gösterir ve basit yazmaları sıraya alır (karar kaydı `DECISIONS.md` > Teknik). Kod `apps/web/lib/offline/`. Veri ve kuyruk service worker'dan bağımsızdır (IndexedDB, sayfa); uygulamanın ağsız soğuk açılışını (kabuk ve statik dosyalar) service worker sağlar (bkz. Service Worker).

- Kapsam: son görülen veriler (Bugün/Plan/Gün Akışı görevleri, seri ve XP analitiği, profil, Beslenme günü, son 7 gün ve haftası) çevrimdışı görünür. Görev ekleme (tekrarsız), tamamlama/geri açma ve su ekleme/geri alma sıraya alınır. Öğün analizi ve kaydı, kilo, hedefler, görev düzenleme/erteleme/silme, tekrarlı görev, asistan ve ayarlar internet ister.
- Bağlantı durumu (`connectivity.ts`) tek kaynaktır: tarayıcının `offline` olayı ya da bir Supabase isteğinin ağ hatasıyla düşmesi çevrimdışına geçirir (`lib/supabase/client.ts` istemcinin `fetch`'ini sarar); `online` olayı, başarılı istek ya da arka plandaki yoklama (Auth sağlık uç noktası, 2 → 30 sn) geri getirir. `navigator.onLine` tek başına kullanılmaz (kaptif portal).
- Okuma önbelleği (`read-cache.ts`, IndexedDB `lumimate-offline` / `cache`): her başarılı okuma saklanır; anahtar oturumdaki kullanıcının kimliğini içerir (`${kullanıcı}|v1|${ad}`; kullanıcı kimliği dashboard layout'unun sunucu kararından gelir). Kancalar (`use-dashboard-data.ts`, `use-nutrition-day.ts`, `use-nutrition-week.ts`, `use-weekly-review.ts`, Google Takvim etkinlikleri için `lib/features/calendar/use-calendar-events.ts`) o veri henüz gösterilmiyorsa önce önbelleği gösterir, sonra ağdan tazeler (takvim etkinlikleri yalnız 5 dakikadan eskiyse; hiçbir Google hesabı etkin değilse `calendar-events:` girdileri silinir); okunamazsa önbellekteki veri bayat olarak kalır, çevrimdışıyken hata kartı yerine kabuktaki şerit "Son güncelleme 14:32" der. Açılışta başka hesapların ve 45 günden eski girdiler silinir.
- Yazma kuyruğu (`outbox.ts`, depo `outbox`): görev ve su yazmaları tek sıra kuyruğundan gider (`mutation-queue.ts`; görev denetleyicisinin kuyruğu budur, ayrı ikinci kuyruk yoktur). Çevrimdışı yapılabilen yazma (`task.create`, `task.complete`, `water.add`, `water.remove`) gönderilmeden önce `{id, seq, userId, op, createdAt, attempts, status, error}` olarak saklanır, sunucu kabul edince silinir. Açılışta saklı kayıtlar sırayla yeniden kuyruğa girer ve iyimser hâlleri kurulur (görevler `OptimisticJournal`'a, su `water-queue.ts`'e); yükleme bitene kadar yeni yazmalar bekler.
- Kimlikler istemcide üretilir (`client-id.ts`, UUID v4; `crypto.randomUUID` yoksa `getRandomValues`): görev ve su kaydı bu kimlikle yazılır (`create_task_with_id`, `add_water_log_with_id`). Cevap kaybolup istek yeniden gönderilirse sunucu aynı kaydı döner, ikinci kayıt oluşmaz; kuyruktaki bağlı yazma (eklenen görevi tamamlamak) eşleme tutmadan aynı kimliği kullanır, bu yüzden sayfa kapanıp açılsa da geçici kimlik eşlemesi kaybolmaz. Tamamlama hedef durumu taşır (`set_task_completion`), su silme olmayan kayıtta başarı sayılır: ikisi de tekrar gönderilebilir.
- Gönderme kapısı (`send-gate.ts`): kuyruğu sayfa boşaltır (Supabase JS; token yenilemesini kütüphane yapar): açılışta, bağlantı gelince ve sekme görünür olunca. Bağlantı gelince önce oturum denetlenir (`getSession` süresi dolan token'ı yeniler); oturum yoksa ya da başka kullanıcınınsa kuyruk donar. 401'de oturum bir kez zorla tazelenir; olmazsa kuyruk donar ve şerit yeniden giriş ister; kayıtlar asla atılmaz. Ağ hatasında kayıt bağlantıyı, geçici sunucu hatasında (408/425/429/5xx, şema önbelleğinde henüz olmayan fonksiyon) 1 → 60 sn artan beklemeyle yeniden denenir. Kalıcı hatada (doğrulama, RLS, "bulunamadı", kimlik çakışması) kayıt kuyruktan çıkar: yazma az önce çevrimiçi yapıldıysa çağıranın "Tekrar dene"li bildirimi gösterir; bekleyip sonradan gönderildiyse "Gönderilemedi" listesine girer (Tekrar dene / Vazgeç) ve cihazda kalır.
- Çalışma örneği (`runtime.ts`) kullanıcı başınadır; dashboard kabuğu (`OfflineProvider`, `use-offline.ts`) bağlanınca kurulur, kabuk yeniden bağlansa da aynı kalır. Çıkışta (`LogoutSheet`) `clearOfflineData` örneği kapatır, bu kullanıcının kuyruğunu ve bütün okuma önbelleğini siler.
- Arayüz: kabuktaki şerit (`components/offline/OfflineStrip.tsx`), bekleyen görev satırlarında "bekliyor" işareti, su kartında "250 ml bekliyor", internet isteyen eylemlerde devre dışı düğme ve "İnternet gerekli" notu (`useCanWriteOnline`).
- Gezinme: `next.config.ts` `experimental.useOffline` açıktır (ağ hatasında kabuk içi gezinme bekler, bağlantı gelince yeniden dener) ve `experimental.staleTimes.dynamic` 4 saattir (oturumda açılan dashboard sekmeleri istemci önbelleğinden açılır). İstemci önbelleğinde olmayan sekmeye ağsız gezinmede service worker RSC isteğine RSC olmayan 503 döner; Next bunu tam sayfa yüklemesi sayar ve sekme worker'daki kabuktan açılır (soğuk açılışta sekmeler arası gezinme de böyle çalışır).
- Service worker kuyruğa dokunmaz: kuyruğu sayfa boşaltır. IndexedDB şeması (`lumimate-offline` v1) service worker'dan okunabilir ama yazma sırası yalnız sayfadadır; ileride arka plan eşitlemesi eklenirse worker sayfaya mesajla haber verip kuyruğu `peekOfflineRuntime()?.gate.wake()` ile uyandırabilir.
- Çıkışta (`LogoutSheet`) cihazda gönderilmemiş değişiklik (bekleyen ya da gönderilemeyen) varsa panel "Gönderilmemiş N değişiklik bu cihazdan silinecek" der.
- Reports/Streak `get_task_dashboard_analytics` üzerinden exact 14 günlük haftalık ve 10 günlük recent aggregate okur; güncel seri istek günü (`p_today`) üzerinden canlı hesaplanır, `streaks.current_count` mutation olmayan günlerde bayat kalabileceği için okunmaz. Rekor seri de `p_today`'e kadar ardışık tamamlanmış günlerden canlı hesaplanır; ileri tarihli tamamlanmış günler sayılmaz ve `streaks.best_count` okunmaz. Incomplete/error durumda sahte sıfır metrik render edilmez.
- Aynı kullanıcı progress mutation'ları `app_private.lock_user_progress` transaction advisory lock'u ile serialize edilir. Delete undo `app_private.task_delete_snapshots` üzerinden aynı task ID ve ilişkileri korur.
- `@lumimate/shared` generated Supabase type'ları ile task category/priority/status/color/date contract'ının source-of-truth'udur.

## Supabase

Önemli tablolar:

- `profiles`, `user_settings`
- `tasks`, `task_labels`, `task_label_links`
- `task_recurrences`: tekrarlayan görev kuralı ve şablonu; `tasks.recurrence_id` + `occurrence_date` örnek bağıdır. authenticated yalnız kendi kurallarını select eder, yazma yalnız RPC'lerle.
- `ranks`, `xp_events`, `streaks`
- `ai_threads`, `ai_messages`
- `ai_tool_calls`: asistanın eylemleri (onay bekleyen, uygulanan, geri alınan); sohbet ve kullanıcı mesajıyla cascade silinir. authenticated yalnız kendi satırlarını select eder; yazma yalnız RPC'lerle, durum makinesine göre (`AI_TOOL_CALLING_PLAN.md`).
- `app_private.google_calendar_connections`: bağlı her Google hesabı bir satır (kullanıcı başına en çok 3; kimlik `id`, `unique (user_id, google_sub)`, kullanıcı başına tek `is_default`): şifreli refresh token, `key_id`, durum, kapsamlar ve o hesabın Plan/Bugün'de gösterilecek takvim seçimi (`display_calendar_ids`; null = birincil; bütün hesaplarda toplam en çok 10). Data API rollerine kapalı; erişim oturum sahibinin kendi satırlarına dokunan security definer RPC'lerle (`GOOGLE_CALENDAR_INTEGRATION.md`). Takvim etkinlikleri ve Google görevleri veritabanına yazılmaz.
- `weather_locations`: kullanıcı başına hava durumu şehri (Open-Meteo yer kimliği, ad, il, ülke kodu, 2 ondalık koordinat). authenticated yalnız kendi satırını select eder; yazma yalnız RPC'lerle (`WEATHER_INTEGRATION.md`).
- `app_private.personal_api_keys` (anahtarın yalnız SHA-256 özeti, ön ek, ad, zamanlar) ve `app_private.personal_api_rate_limits` (kullanıcı başına dakika/gün sayacı): Data API rollerine kapalı (`PERSONAL_API.md`).
- `app_private.calendar_feeds`: kullanıcı başına tek takvim adresi (belirtecin yalnız SHA-256 özeti, ön ek, oluşturulma, son okunma, dakika/gün sayacı). Data API rollerine kapalı (`CALENDAR_FEED.md`).
- `weekly_reviews`: kullanıcı + hafta (Pazartesi) başına haftalık değerlendirmenin Lumi metni (1-3 gözlem, öneri), metnin üretildiği model girdisinin parmak izi (`input_hash`) ve haftanın üretim sayacı (en çok 3). Sayılar saklanmaz, her açılışta hesaplanır. authenticated yalnız kendi satırını select eder; yazma yalnız RPC'lerle.
- `user_memory_documents`: kullanıcı başına tek bellek belgesi (Markdown içerik, sürüm, aç/kapa, eski kayıtların taşındığı zaman). `user_memory_revisions`: belgenin son 30 sürümü (içerik, uygulanan işlemler, kaynak, isteğe bağlı kullanıcı mesajı). authenticated yalnız kendi satırlarını select eder; yazma yalnız RPC'lerle.
- `user_memories`: eski bellek kayıtları (Explicit Memory v1). 2026-11-18'den beri salt okunur; yalnız belgeye taşıma için okunur.
- `ai_logs`
- `ai_usage_daily`
- `app_private.ai_usage_overrides`: kullanıcı bazlı AI günlük limit override'ı; RLS açık, policy yok, yalnız owner (`postgres`) yetkili.
- Beslenme (`NUTRITION_PLAN.md`): `nutrition_profiles`, `foods` (ev yemeği tarifleri de `source = 'recipe'` satırıdır), `recipe_ingredients`, `saved_meals`, `saved_meal_items`, `meal_entries`, `weight_logs`, `water_logs`. Hepsi `profiles` üzerinden cascade ile silinir; authenticated yalnız kendi satırlarını select eder, direkt yazma yetkisi yoktur.

Önemli RPC'ler:

- `bootstrap_user`
- `create_task_with_label`
- `update_task_with_label`
- `set_task_completion`
- `delete_task_with_progress`
- `archive_task_with_progress`
- `restore_task_with_progress`
- `list_tasks_in_date_range` (tekrar özeti kolonlarını da döner: `recurrence_id`, `occurrence_date`, `recurrence_kind`, `recurrence_weekdays`, `recurrence_month_day`, `recurrence_ends_on`, `recurrence_active`)
- Tekrar: `create_recurring_task`, `update_task_recurrence`, `stop_task_recurrence`, `ensure_recurring_tasks` (`app_private` security definer gövde + public security invoker wrapper). `app_private.generate_recurring_tasks_for_all_users` yalnız veritabanı sahibi rolündedir (anon/authenticated/service_role çalıştıramaz).
- Çevrimdışı kuyruğun idempotent yazmaları: `create_task_with_id`, `add_water_log_with_id` (kimliği istemci verir; aynı kullanıcı aynı kimlikle yeniden çağırırsa mevcut kayıt döner, başka kullanıcının kimliği `23505` ile reddedilir; aynı desen). Gövdeleri kullanıcıyı parametre alan, API rollerine kapalı çekirdeklerdedir (`app_private.create_task_with_id_for_user`, `add_water_log_with_id_for_user`); kişisel API de aynı çekirdekleri kullanır. Eski `create_task_with_label` ve `add_water_log` mobil ve AI araçları için değişmeden kalır.
- Kişisel API (`PERSONAL_API.md`): yönetim `create_personal_api_key`, `list_personal_api_keys`, `revoke_personal_api_key` (authenticated; `app_private` security definer gövde + public security invoker wrapper); yakalama `personal_api_create_task`, `personal_api_add_water` (yalnız anon; gövdeler API'ye açık olmayan `app_api` şemasında, her çağrıda anahtarı doğrular, hız sınırını ve son kullanımı işler).
- Takvim adresi (`CALENDAR_FEED.md`): yönetim `create_calendar_feed` (oluştur ya da yenile), `get_calendar_feed`, `delete_calendar_feed` (authenticated; aynı desen); okuma `calendar_feed_events` (yalnız anon; gövde `app_api` şemasında, belirteci doğrular, hız sınırını ve son okunmayı işler, yalnız başlık/gün/saat/durum/zaman damgası döner).
- `get_task_dashboard_analytics`
- `consume_ai_daily_usage`
- Asistan eylemleri: `ai_record_tool_call`, `ai_claim_tool_call`, `ai_finish_tool_call`, `ai_link_tool_calls` (`app_private` security definer gövde + public security invoker wrapper).
- Google hesapları (Google Takvim / Görevler): `list_google_calendar_accounts`, `get_google_calendar_account_credentials`, `save_google_calendar_account`, `replace_google_calendar_account_token`, `mark_google_calendar_account_needs_reauth`, `delete_google_calendar_account`, `set_google_calendar_default_account`, `set_google_calendar_account_display_calendars`, `set_google_calendar_display_selections` (aynı desen; hesap sınırı ve toplam seçim sınırı `54000`). Tek hesap döneminin parametresiz RPC'leri (`get_google_calendar_status`, `get_google_calendar_credentials`, `save_google_calendar_connection`, `replace_google_calendar_token`, `mark_google_calendar_needs_reauth`, `delete_google_calendar_connection`, `get_google_calendar_display_settings`, `set_google_calendar_display_calendars`) yayın penceresi için duruyor ve varsayılan hesaba bakıyor; uygulama çağırmaz.
- Hava durumu şehri: `save_weather_location`, `delete_weather_location` (aynı desen).
- Beslenme yazma: `upsert_nutrition_profile`, `add_meal_entries`, `update_meal_entry`, `delete_meal_entry`, `upsert_food`, `delete_food`, `save_recipe`, `save_saved_meal`, `delete_saved_meal`, `add_water_log`, `delete_water_log`, `upsert_weight_log`, `delete_weight_log` (`app_private` security definer gövde + public security invoker wrapper).
- Beslenme okuma: `get_nutrition_day` (günlük özet jsonb), `get_nutrition_week` (7 günlük satırlar); security invoker, RLS altında çalışır.
- Haftalık değerlendirme: `get_weekly_review(p_week_start)` (security invoker, RLS altında; haftanın ve önceki haftanın 14 günlük toplamları: planlanan/tamamlanan görev, öğün kalem sayısı, kcal, protein, su, kilo; hafta sonundaki seri, güncel beslenme hedefleri, saklı metin ve üretim sınırı; ham kayıt dönmez), `claim_weekly_review_generation` (model çağrısından önce atomik hak; Pazar'ı gelmiş ve en çok 12 hafta önceki haftalar), `save_weekly_review` (`app_private` security definer gövde + public security invoker wrapper).
- Bellek: `save_memory_document(p_expected_version, p_content, p_ops, p_source, p_user_message_id)` (sürüm denetimli tek yazma yolu; `40001` sürüm çakışması, `55000` taşıma gerekli ya da bellek kapalı, `22023` geçersiz girdi; sürümü kaydeder ve son 30'u tutar), `set_memory_enabled`, `claim_memory_revision` (günlük revizyon hakkı, İstanbul günü başına 30; `ai_usage_daily.memory_revision_count`) (`app_private` security definer gövde + public security invoker wrapper).
- `refund_ai_daily_usage` legacy/private function olarak kalabilir ama authenticated kullanıcıya execute açık değildir.

Kurallar:

- Public user-owned tablolarda RLS açık olmalı.
- Frontend sorununu çözmek için RLS zayıflatılmaz.
- Eski migration history rewrite edilmez.
- Hosted migration state'i lokal dosyalarla aynı varsayılmaz.

## AI / LLM

- Ana route: `apps/web/app/api/ai/chat/route.ts`. İstek `Accept: text/event-stream` taşırsa yanıt SSE'dir (`start → delta… / tool_start / action → done | error`), taşımazsa tek JSON. Sohbet (thread) ilk mesajla açılır; boş sohbet kaydı oluşmaz. `GET /api/ai/usage` günlük AI hakkını kotayı tüketmeden okur: `{ usage: { limit, used, remaining, resetsAt } }`. Ayrıntılı sözleşme ve hata durumları: `docs/AI_OBSERVABILITY.md` (Route Davranışı).
- Provider: Anthropic Claude API (`@anthropic-ai/sdk`); chat modeli `ANTHROPIC_MODEL` env'inden okunur, varsayılan `claude-haiku-5-5`. Safety classifier reddi için server-side fallback (`fallbacks: "default"`) destekleyen modellerde açıktır; Haiku ailesine gönderilmez.
- Asistan araçları (`apps/web/lib/ai/tools/`, kanonik belge `AI_TOOL_CALLING_PLAN.md`): sohbet route'u en çok 4 model isteklik araç döngüsü çalıştırır; araçlar görev, beslenme, Google Takvim ve (izin verilmiş hesapta) Google Görevler verisini okur ve yazar, hava tahminini okur. Küçük yazmalar hemen uygulanır ve geri alınabilir, silme/toplu taşıma/takvim ve Google Görevler yazması onay kartı ister. Eylemler `ai_tool_calls`'a kaydedilir ve kullanıcı mesajı + parmak iziyle tekrar uygulanmaz. Kart düğmeleri `POST /api/ai/actions/[id]` (`{ op: "approve" | "reject" | "undo" }`; oturum + aynı köken; model çağırmaz, kota tüketmez; `maxDuration` 120 sn).
- Google Takvim (`apps/web/lib/integrations/google-calendar/`, Google Görevler istemcisi `lib/integrations/google-tasks/`; kanonik belge `GOOGLE_CALENDAR_INTEGRATION.md`): birden çok Google hesabı (en çok 3). `GET` / `PATCH` / `DELETE /api/integrations/google-calendar` (hesap listesi / varsayılan hesabı değiştir / `?accountId=` ile hesabı kaldır), `POST .../connect` (yeni hesap ya da `{ accountId }` ile yeniden bağlama; Google yetki adresi + şifreli durum çerezi), `GET .../callback` (Google dönüşü; sonuç `/dashboard/settings?tab=ai&calendar=…`), `POST .../events` (Plan ve Bugün'ün salt-okunur etkinlikleri, bütün hesaplardan; kullanıcının oturumuyla Google'dan okunur, veritabanına yazılmaz, istemci IndexedDB'de önbelleğe alır: `lib/features/calendar/`), `POST` / `PUT .../calendars` (hesap hesap takvim listesi ve bütün hesapların seçimi tek işlemde). Girişteki Google OAuth'tan ayrı client; düz `fetch` ile REST v3, harici kütüphane yok. Özellik dört env birlikte tanımlıyken açıktır; değilse hesap okuması `enabled: false` döner (veritabanına gidilmez), diğer route'lar 404 döner, takvim ve Görevler araçları sunulmaz.
- Hava durumu (`apps/web/lib/integrations/weather/`, kanonik belge `WEATHER_INTEGRATION.md`): Open-Meteo (anahtarsız, env yok; düz `fetch`, Next veri önbelleği: tahmin 30 dk, arama 1 gün). `GET /api/weather/places?q=` (oturum; şehir arama sunucudan geçer, tarayıcı sağlayıcıya gitmez), `GET` / `PUT { placeId }` / `DELETE /api/weather/location` (kayıtlı şehir; PUT ve DELETE aynı köken ister, sunucu yeri kimlikle yeniden çözer). Asistanın `get_weather` aracı kayıtlı şehri ya da sorulan yeri kullanır.
- GET/POST auth gerektirir.
- Yeni kullanıcı mesajı en çok 1200 karaktere kesilir (`lib/ai/today-assistant.ts` `MAX_USER_MESSAGE_LENGTH`). Thread geçmişi modele sınırlı gider: kullanıcı satırı 1200, asistan satırı 4000, toplam 16000 karakter; en yeni satırdan geriye doldurulur. Veritabanı da `ai_messages.content` uzunluğunu sınırlar (kullanıcı 1200, asistan 64000) ve authenticated yalnız route'un yazdığı kolonlara insert edebilir.
- Beslenme ayrıştırma route'u: `apps/web/app/api/nutrition/parse/route.ts` (POST, oturum ve aynı köken zorunlu). Öğün metnini (`kind: "meal"`), tabak fotoğrafını (`kind: "plate"`) veya paket besin tablosu fotoğrafını (`kind: "label"`) structured output (JSON schema) ile ayrıştırır, çıktıyı `lib/ai/nutrition/` validator'larıyla ayrıca doğrular ve yalnız sonucu döner; kayıt yapmaz. Model `ANTHROPIC_NUTRITION_MODEL` env'inden okunur, varsayılan `claude-opus-5-5`, effort `medium`, server-side fallback açık. Chat ile aynı günlük AI kotasını tüketir. İstek gövdesinde yalnız metin (veya görsel) gelir; öğün isteği ayrıca isteğe bağlı `day` (Beslenme'de seçili gün, `YYYY-MM-DD`) taşır. Gün yoksa bugün kullanılır, ileri tarih bugüne, 30 günden eskisi 30 gün öncesine sınırlanır; biçimi bozuk gün 400 `invalid_meal_day` döner. Öğün bağlamı (seçili günün kayıtları ve en fazla 50 kütüphane kalemi) route'ta oturum sahibinin verisinden `get_nutrition_day` ve `foods` ile okunur (`lib/ai/nutrition/meal-estimate.ts`; asistanın `add_meal` aracı aynı okuyucuları ve hesaplayıcıyı kullanır), okunamazsa kota tüketilmeden 500 döner. Öğün ve tabak ayrıştırmasına ayrıca kullanıcının son 90 günlük `meal_entries` kayıtlarından kişisel porsiyonlar eklenir; bu okuma başarısız olursa ayrıştırma bağlamsız sürer. Öğün ve tabak kalemlerinin değerleri sunucuda besin referansına bağlanır (`lib/ai/nutrition/grounding.ts`): eşleşen kalemin kcal ve makroları referansın 100 g değerinden gramla hesaplanır, eşleşmeyen kalem AI tahmini olarak işaretli döner.
- Besin referansı: `apps/web/lib/nutrition-reference/` (USDA FoodData Central, Türkçe adlarla). Veri `foods.json` dosyasındadır, `scripts/food-reference/build.mjs` ile üretilir ve yalnız sunucuda yüklenir; veritabanında tablo yoktur. `GET /api/nutrition/search?q=` (auth zorunlu, AI çağırmaz) oturum sahibinin `foods` kütüphanesini ve referansı Türkçe arar. `GET /api/nutrition/barcode?code=` (auth zorunlu, AI çağırmaz) barkodu önce `foods`'ta, sonra Open Food Facts'te arar.
- Beslenme UI akışı (`/dashboard/nutrition`, `components/nutrition/MealAddSheet`, mantık `lib/features/nutrition/meal-compose.ts`):
  - Öğün seçilir; tek kutu kısa yazıda arar (`/api/nutrition/search`), cümlede "Lumi ile ayrıştır" (`kind: "meal"`) önerir. Ses tarayıcının Web Speech API'siyle metne çevrilir; ses kaydı sunucuya gitmez.
  - Tam ekran kamera (`MealCamera`): tabak fotoğrafı (`kind: "plate"`), barkod (`/api/nutrition/barcode`; tarayıcının `BarcodeDetector`'ı, yoksa `@zxing/library`) ve etiket (`kind: "label"`).
  - Bütün yollar aynı taslak listesine (`MealComposeList`) ekler; gram düzenlenir, alternatif eşleşme seçilir. Kayıt yalnız onayla `add_meal_entries` RPC'siyle yapılır; barkodlu ürünler kayıttan sonra `upsert_food` ile kütüphaneye yazılır (`open_food_facts` ya da `label_photo`).
  - Bugün ekranı yalnız beslenme özetini ve kalan kcal'ı gösterir, öğün kaydı Beslenme'dedir.
  - İstemci servisleri ve saf dönüşümler `lib/features/nutrition/` altındadır: `DataResult`/`MutationResult`, RPC hata kodları Türkçe mesaja eşlenir, gün anahtarı İstanbul'dur.
- AI sohbet arayüzü Asistan sekmesindedir (`/dashboard/companion`, `components/assistant`); Bugün'de sohbet yoktur.
- Ortak Anthropic client (60 sn timeout, 1 retry, `logLevel: "warn"`), SDK hata eşleme ve token toplama `lib/ai/anthropic-client.ts` içindedir.
- Haftalık değerlendirme (İlerleme; karar kaydı `DECISIONS.md` > AI):
  - Sayılar `lib/features/weekly-review/stats.ts`'te tek yerde hesaplanır (`get_weekly_review` toplamlarından): görev oranı, en verimli gün (yalnız açık ara önde gün varken; İlerleme'nin "Son 7 gün" kartıyla aynı kural, `lib/features/analytics/best-day.ts`), seri, kayıtlı günlerin kalori ortalaması (Beslenme'nin hafta görünümüyle aynı `buildWeekKcal`; kayıtsız gün sıfır sayılmaz, bitmemiş bugün ortalamaya girmez), hafta içi/sonu farkı, protein ve su hedef günleri, haftalık ortalama kilo farkı, geçen haftayla karşılaştırma ve her alanın veri yeterliliği (`none` / `low` / `ok`). Ekran ve model girdisi aynı modülden üretilir.
  - Tarayıcı sayıları oturumla RPC'den okur ve okuma önbelleğine yazar (`use-weekly-review.ts`; çevrimdışıyken son görülen hafta). Metin: saklı metnin parmak izi bugünkü girdiyle aynıysa o; değilse ve hak varsa `POST /api/ai/weekly-review { week, regenerate? }` (oturum + aynı köken) Lumi'ye yazdırır. Route sayıları kendisi yeniden okur (istemcinin sayılarına güvenmez), boş haftada ve API anahtarı yokken modeli çağırmaz, hakkı model çağrısından önce alır, metni saklar, `ai_logs`'a `weekly_review` yazar; günlük AI hakkı tüketmez.
  - Model sohbetle aynıdır (`ANTHROPIC_MODEL`, varsayılan Haiku 5.5), thinking adaptive, effort `medium`, structured output (`lib/ai/weekly-review.ts`). Yalnız hesaplanmış sayıları görür (görev başlığı, öğün adı, tarih, kimlik gitmez). Metindeki her sayı girdide olmalıdır: olmayan gözlem atılır; öneride yalnız girdideki sayılar ve 1-10 arası küçük adetler serbesttir. Hiç gözlem kalmazsa ya da öneri kurala uymazsa cevap geçersizdir.
  - Lumi'ye ulaşılamazsa (hak dolu, çevrimdışı, sağlayıcı hatası, anahtar yok) aynı sayılardan kural tabanlı metin gösterilir (`rule-based.ts`); ekran AI'ya bağlı değildir.
- Web araması (opsiyonel, `AI_WEB_SEARCH_ENABLED=1`; varsayılan kapalı): sohbet turuna Anthropic'in sunucu tarafı `web_search` aracı eklenir (`lib/ai/web-search.ts`). Kademeli günlük sınır `get_ai_web_search_usage` / `record_ai_web_searches` RPC'leriyle (`ai_usage_daily.web_search_count`) uygulanır, sayaç okunamazsa arama kapalıdır. Web sonucu güvenilmeyen harici içeriktir (yazmalar onaya düşer); cevabın kaynakları `ai_messages.metadata.webSources`'ta saklanır ve "Kaynaklar" olarak gösterilir. Ayrıntı `AI_TOOL_CALLING_PLAN.md` > Web araması.
- Normal chat ve bellek komutu akışları persist edilir.
- Chat title ilk kullanıcı mesajından deterministic türetilir.
- Bellek (`apps/web/lib/ai/memory/`; karar kaydı `DECISIONS.md` > AI > 2026-11-18 bellek belgesi):
  - Kullanıcı başına tek Markdown belge, sabit başlıklarla (`document.ts`: İletişim, Hakkımda, Tercihler, Hedefler, Rutinler, Kaçınılacaklar, Beslenme, Sağlık, Kişiler). Sohbet turunda belge bir kez okunur ve modele bağlam mesajı olarak (`USER_MEMORY:`) veri diye gider; kapalıysa, boşsa ya da okunamazsa yalnız durum satırı gider (`context.ts`).
  - Yazma: sohbet modeli `update_memory` aracını kısa notlarla (`remember` / `correct` / `forget`) çağırır (`lib/ai/tools/memory.ts`). Aracın hazırlık adımı revizyonu planlar (`service.ts`): gerekirse eski kayıtları taşır, bellek kapalıysa durur, günlük revizyon hakkını alır, revizyon modelini çağırır ve işlemleri sunucuda uygular (`revision.ts`, korumalar `guards.ts`). Değişiklik yoksa kart açılmaz; varsa yazma doğrudan uygulanır, kart "Bellek güncellendi" başlığıyla değişen satırları gösterir ve 24 saat geri alınabilir. Dış içerik okunan turda araç kendiliğinden yazmaz.
  - Açık komutlar ("Bunu hatırla: …", "… unut"; `commands.ts`) sohbet modeline gitmez ve günlük AI hakkı harcamaz: aynı araç yerel bir kayıt defteriyle çalıştırılır (`explicit.ts`); revizyon modeli yoksa ya da başarısızsa belirlenimci yedek yol (`fallbackRemember` / `fallbackForget`) çalışır.
  - Revizyon modeli `ANTHROPIC_MEMORY_MODEL` (boşsa `claude-sonnet-5-5`), thinking adaptive, effort `low`, structured output; numaralı satırlar üzerinde işlem döner, belgeyi baştan yazmaz. Girdisi belge, sohbet modelinin notu ve kullanıcının bu turdaki kendi mesajlarıdır; asistan cevabı, araç sonuçları, takvim ve web içeriği gitmez.
  - Eski kayıtlar (`user_memories`) kullanıcı başına bir kez taşınır (`legacy.ts`): revizyon modeli satırları ve her satırın dayandığı kayıtları döner, sunucu kapsanmayan kaydı ham satır olarak ekler; model yoksa hepsi ham taşınır. Taşıma Ayarlar'da bellek açıldığında (`POST /api/ai/memory { action: "migrate" }`) ya da ilk bellek yazmasında yapılır; o zamana kadar sohbet eski kayıtları ham görür.
  - Route'lar (oturum + aynı köken; okuma GET'leri yalnız oturum): `GET /api/ai/memory` (belge, sürüm, aç/kapa, taşıma durumu; yazmaz), `POST { action: "migrate" }`, `PUT { content, expectedVersion }` (Ayarlar'dan düz metin düzenleme; sır denetimi; sürüm çakışmasında 409), `PATCH { enabled }`; `GET /api/ai/memory/versions` (son 30 sürümün kaynak ve değişiklik listesi; `?version=N` o sürümün içeriği), `POST /api/ai/memory/versions { version, expectedVersion }` (sürüme dön).
  - Arayüz: sohbette "Bellek güncellendi" kartı (`components/assistant/ActionCard.tsx`), Ayarlar > AI > "Lumi belleği kullansın" anahtarı ve "Lumi'nin belleği" paneli (`components/settings/MemorySheet.tsx`, `use-memory-document.ts`; `?tab=ai-memory&open=memory` paneli açar), İlerleme'de bellekten örnekler. Bellek değişince `MEMORY_CHANGED_EVENT` yayılır.
- AI veriyi yalnız araçlarla, kullanıcının oturumuyla (RLS) ve mevcut RPC'lerle değiştirir; model gerçek kimlik görmez (tur içi takma adlar). Eylem kartı olan cevap "Yeniden yanıtla" ile yeniden üretilemez.
- Günlük AI limitleri server-side RPC ile uygulanır:
  - `user`: 5/gün
  - `tester`: 20/gün
  - `admin`: 100/gün
- Kullanıcı bazlı override (`app_private.ai_usage_overrides`, 1–1000/gün) varsa rol limitinin yerine geçer. Efektif limit `consume_ai_daily_usage` içinde çözülür ve yanıttaki `limit` alanında döner; `profiles.ai_daily_limit` yalnız rol varsayılanını tutar.
- Override'lar Supabase SQL editor'dan yönetilir; değişiklik bir sonraki istekte geçerli olur, günün sayacı sıfırlanmaz:

  ```sql
  -- Ekle veya güncelle
  insert into app_private.ai_usage_overrides (user_id, daily_limit, reason)
  values ('<auth-user-uuid>', 1000, 'Sahip hesap')
  on conflict (user_id) do update
  set daily_limit = excluded.daily_limit,
      reason = excluded.reason;

  -- Kaldır (rol limitine döner)
  delete from app_private.ai_usage_overrides
  where user_id = '<auth-user-uuid>';
  ```

- Limit doluysa LLM çağrısı yapılmadan `429` döner.
- Bellek komutları ve bellek revizyonu günlük AI kotası tüketmez; revizyonun kendi günlük hakkı vardır (`claim_memory_revision`, 30/gün, sayaç okunamazsa revizyon yapılmaz).
- Normal chat için limit provider çağrısından önce enforce edilir; consume sonrası provider/persistence hatasında quota refund edilmez.
- `ai_threads` ve `ai_messages` RLS ile user-owned kalır. `ai_messages.role` DB tarafında `user` ve `assistant` ile sınırlıdır. Route ve direkt DB insert aynı authenticated rolü kullandığı için assistant metadata direct insert'i tamamen ayrılamaz; bu cost doğurmaz ama history/observability kirliliği accepted limitation'dır.
- Bellek belgesinin yumuşak sınırı 4000, sert sınırı 6000 karakterdir (6000'i aşan belge yalnız kısalabilir; taşıma 16000'e kadar sığar). Satır en çok 300 karakter, revizyon başına en çok 6 işlem ve 3 silme.

## Monitoring

- `ai_logs` AI ürün observability içindir.
- Sentry runtime/frontend/API/edge exception monitoring içindir.
- Sentry ve `ai_logs` birbirinin yerine geçmez.
- Raw prompt, raw context, raw user message, raw memory content ve secret loglanmaz.
- Mobile M8 AI chat içermez; ileride mobile AI için cookie yerine Bearer-token destekli ayrı server API contract gerekir.

## CI / Security Header

- PR quality gate: temiz `npm ci`, ESLint CLI, strict typecheck, deterministic unit test, build ve high-level npm audit.
- PR schema gate: migration filename/content kontrolü, local Supabase migration reset ve schema lint.
- Hosted auth/AI/LLM smoke manual/scheduled release workflow'unda çalışır; gerekli credential eksikse workflow fail eder.
- Canlı veritabanı her gün `db-backup.yml` ile salt-okunur bir rolle dökülür, geçici yerel Supabase'e geri yüklenerek doğrulanır, `age` ile şifrelenip artifact olarak saklanır (`DATABASE_BACKUP.md`).
- E2E Turbo cache kapalıdır.
- Security header'ları Next.js route header contract'ından uygulanır. CSP preview/development için report-only, production için enforce edilir.

## PWA

- `apps/web/app/manifest.ts` Next metadata route'u olarak `/manifest.webmanifest` sunar; `<link rel="manifest">` Next tarafından eklenir. `start_url` `/dashboard/today`, `scope` `/`, `display` `standalone`. Renkler `globals.css` açık tema token'larındandır: `background_color` `--bg2` (`#f3edff`), `theme_color` `--bg1` (`#f7f3ff`).
- İkonlar `apps/web/public/icons/` altındadır (192/512 `any`, 1024 `maskable`, 180x180 `apple-touch-icon`) ve `scripts/generate-pwa-icons.mjs` ile `public/assets/logo-icon.svg`'den üretilir; elle düzenlenmez. SVG vektör değildir (gömülü 435×580 px renkli görsel + parlaklık maskesi): script bu pikselleri doğrudan okur ve her ikonu tek adımda lanczos3 ile hedef boyuta getirir. Maskable tektir ve 1024 px'tir: Android açılış ekranı (WebAPK) maskable'ı ~128 dp idealden büyük en küçük dosyadan seçip 240 dp'lik adaptive ikon alanına çizer; daha küçük bir maskable eklenirse o seçilir ve logo büyütülüp bulanıklaşır. Açılış introsunun logosu (`public/assets/launch-logo.webp`, maskable'ın zeminsiz ikizi) da buradan üretilir (DESIGN_SYSTEM.md > Hareket > Açılış introsu). Aynı script uygulama içi raster logoları da üretir: `components/icons/logo-icon-128.webp` (sidebar ve auth) ve `components/icons/logo-icon-48.png` (favicon). İkisi statik import edildiği için içerik hash'li, uzun önbellekli URL alır. Bildirim rozeti `public/icons/badge-96.png` (tek renk beyaz siluet) aynı script ile elle çizilmiş `public/assets/notification-badge.svg`'den üretilir.
- Hızlı giriş (`lib/quick-entry.ts`): ana ekran simgesine basılı tutunca çıkan üç kısayol (`shortcuts`; Android en çok üç gösterir) ve paylaş menüsü (`share_target`).
  - "Görev ekle" → `/dashboard/today?add=task`, "Öğün ekle" → `/dashboard/nutrition?add=meal`, "Öğün fotoğrafı" → `/dashboard/nutrition?add=meal&method=camera`. Adresler `scope` içindedir.
  - Kısayol ikonları PNG'dir (Android SVG kabul etmez), 96 ve 192 px, her biri `any` (saydam köşeli lila daire) ve `maskable` (tam kare lila zemin) varyantla: `public/icons/shortcut-<ad>[-maskable]-<boyut>.png`. Aynı script Solar Bold Duotone glifinden (`pen-new-square`, `chef-hat-minimalistic`, `camera`; `components/icons/solar-data.ts`) birincil mor gradyanla üretir.
  - `share_target` POST multipart'tır (`/share`, `title`/`text`/`url` ve `media` dosyası, `image/*`; manifest başına tek hedef). Metin/bağlantı görev paneline, görsel Beslenme'de öğün analizine gider; ayrıntı aşağıda Service Worker > Paylaş menüsü. Android'de `url` çoğu zaman boştur, bağlantı `text`te gelir. `lib/share-target.ts` üç alandan başlık üretir: ilk http(s) bağlantı sona olduğu gibi eklenir, kalan metin temizlenir ve 120 karakterde sözcük sınırında kısaltılır, başlık ile metin tekrarsa biri alınır. Eski (GET) manifestli kurulumlar için `/share` GET'i de çalışır.
  - Panelleri adres açar: kabuk (`ShellLayout`) `?add=task`'ı her dashboard sayfasında, `NutritionScreen` `?add=meal`'ı ilk okuma bitince işler. Hedefler kurulmamışsa ya da okunamadıysa öğün paneli açılmaz, normal Beslenme ekranı kalır. Parametreler bir kez okunup `history.replaceState` ile adresten silinir (geçmişe kayıt eklenmez, sunucuya gidilmez); yenileme ve geri tuşu paneli yeniden açmaz. Yazma bir sonraki görev turuna bırakılır: Next, `replaceState`'i router'a bağlayan yaması kökteki mount effect'inde kurar ve ilk açılışta çocuk effect'ler ondan önce çalışır. `router.replace` sayfayı sunucudan yeniden çizdirdiği için kullanılmaz.
  - Oturumsuz açılan kısayol ve paylaşım girişten sonra aynı panele döner (bkz. Auth).
  - Kurulu uygulamada kısayollar ve paylaş menüsü girişi manifest değişikliğini aldıktan sonra görünür. Chrome WebAPK'yı manifest değişince uygulama açılışlarında kendisi günceller; bu birkaç gün sürebilir, kaldırıp yeniden kurmak hemen getirir (telefonda henüz doğrulanmadı).
- iOS meta'ları (`appleWebApp`, `statusBarStyle: "default"`, apple-touch-icon) ve `viewport` (`viewportFit: "cover"`) root `layout.tsx` içindeki `metadata`/`viewport` export'larındadır.
- `theme-color`'un açık/koyu media sorgulu çifti JS'siz yedektir. Geçerli rengi ilk boyama betiğinin (`lib/pre-paint-script.ts`) head başına eklediği etiket verir; `html[data-appearance]` değiştikçe güncellenir. Açılış introsu oynarken açılış ekranının lilasıyla (`#F3EDFF`) başlar, zemin temaya dönünce temanın rengine geçer. Etiketteki büyük harf hex bilinçlidir: React Next'in etiketlerini sahiplenirken bu etiketi kaldırmasın.
- Mevcut iOS kurulumları ana ekran meta'larını ekleme anında saklar; renk değişikliği için uygulamanın ana ekrana yeniden eklenmesi gerekebilir.
- `proxy.ts` matcher'ı `.webmanifest` ve görsel uzantılarını hariç tutar; manifest ve ikonlar oturum yenilemesi yapılmadan public sunulur. Dashboard auth guard'ı bundan etkilenmez. CSP `manifest-src 'self'` ve `img-src 'self'` ile bunlara izin verir.
- Uygulama en az bir kez çevrimiçi açıldıktan sonra ağsız soğuk açılır (bkz. Service Worker); veri ve yazma kuyruğu uygulama katmanındadır (bkz. Çevrimdışı Veri Katmanı). Chrome menüden kurulum ("Uygulamayı yükle") için service worker istemez; otomatik kurulum istemi gelmeyebilir, kurulum menüden yapılır.

## Service Worker

Tek worker üç iş yapar: bildirimler (bkz. Bildirimler), çevrimdışı açılış ve paylaş menüsü (karar kaydı `DECISIONS.md` > Teknik). Kod `apps/web/lib/sw/`: kurallar `rules.ts`, çekirdek `worker-core.ts` (tarayıcı API'leri bağımlılık olarak verilir, birim testli), giriş `service-worker.ts`, çevrimdışı sayfası `offline-page.ts`, paylaşım `share.ts`, sayfa tarafı `client.ts` ve `config.ts`.

- Kayıt: her dashboard açılışında, bildirim izninden bağımsız (`components/layout/AppWorkerSync.tsx`, 1,5 sn sonra). Next derlemesi `register(new URL("./service-worker.ts", import.meta.url))` çağrısından ayrı paket üretir (`/_next/static/service-worker/sw.js`, `Service-Worker-Allowed: /`, kapsam `/`, `updateViaCache: "none"`). Worker paketine env gömülmez (Next'in worker derlemesi `process.env` değiştirmez; kullanılırsa derleme düşer).
- Yapılandırma sayfadan gelir: sayfa her açılışta `lumimate:config` (`build`: yayın kimliği `NEXT_PUBLIC_APP_BUILD`, `caching`: production ve `NEXT_PUBLIC_OFFLINE_DISABLED` değilse açık) ve `lumimate:shell-ready` (`userId`) gönderir; worker bunları `lumimate-meta` önbelleğinde saklar. Bir production sayfası önbelleği açmadıkça worker hiçbir şey saklamaz ve istekleri olduğu gibi ağa bırakır (ilk kurulum, geliştirme sunucusu). Yayın kimliği `next.config.ts`'te üretilir: `LUMIMATE_BUILD_ID` ya da Vercel commit SHA'sı (ilk 12), yoksa deploy kimliği, yoksa derleme anı.
- İstek kuralları (`classifyRequest`):
  - Dashboard sayfası gezinmesi (kabuk): ağ önce (gezinme ön yüklemesi açık). Kabuk önbellekteyse 3 sn içinde cevap gelmezse, ağ düşerse ya da sunucu 5xx dönerse önbellekteki kabuk verilir; ağ cevabı gelince kabuk arka planda tazelenir. Yalnız 200, aynı origin, yönlendirmesiz `text/html` ve sorgusuz adres saklanır; anahtar yoldur, sorgulu adres (kısayollar, bildirim adresleri) aynı kabuğu kullanır ve parametreleri sayfa okur. Kabuk yoksa çevrimdışı sayfası.
  - Diğer sayfa gezinmeleri (`/login`, `/`, kayıt, `/auth/*`): yalnız ağ, önbelleğe girmez; ağsızken çevrimdışı sayfası. Kök adres ağsızken Bugün kabuğu varsa ona yönlenir.
  - RSC istekleri önbelleğe girmez; önceden yükleme ve `HEAD` (Next'in bağlantı yoklaması) hiç karışılmaz. Gezinme RSC'si ağsız düşerse RSC olmayan 503 döner (yukarıda Gezinme).
  - Statik dosyalar: içerik hash'li `/_next/static/*` (worker paketi hariç), çevrimdışı sayfasının görseli (`/assets/offline-signal.webp`) ve açılış introsunun logosu (`/assets/launch-logo.webp`) önbellek önce; son ikisi ısıtmada ön önbelleğe alınır (`PRECACHE_PATHS`). `/api/**`, Supabase ve diğer farklı origin istekleri, POST/HEAD ve `/_next/image` worker'dan dokunulmadan geçer.
- Önbellekler: `lumimate-pages-<yayın>` (kabuklar; sahibi ve yayını başlıkta), `lumimate-assets-<yayın>`, `lumimate-share` (paylaşılan fotoğraf), `lumimate-meta`. Kabuklarda güvenlik başlıkları (CSP vb.) saklanır, çerez saklanmaz.
- Sürüm: yeni yayın kimliği görülünce geçerli yayın ve kabuğu olan bir önceki yayının önbellekleri tutulur, daha eskiler silinir; önceki yayındaki kayıt kullanılınca geçerli önbelleğe kopyalanır. Böylece eski yayının kabuğu eski parçalarıyla açılır, yeni yayının kabuğu ağ önce geldiği için yeni parçalara işaret eder. Daha önce görülmüş eski bir yayının sayfası (önbellekten açılan eski kabuk) sürümü geri almaz. Parça yükleme hatası (`ChunkLoadError`) kök hata sınırında (`app/global-error.tsx`, `lib/sw/chunk-recovery.ts`) çevrimiçiyse sayfayı bir kez tazeler (30 sn'de en çok bir), çevrimdışıysa sakin "Sayfa yüklenemedi" ekranı gösterir; Sentry'ye gitmez.
- Isıtma: `shell-ready` gelince worker Bugün, Plan, Beslenme, İlerleme, Asistan, Gün Akışı ve Ayarlar kabuklarını ve HTML'lerindeki statik dosyaları arka planda (2,5 sn sonra, sırayla) önbelleğe alır; yayın ve kullanıcı başına bir kez. Oturum yoksa (yönlendirme) ya da ağ düşerse durur. Böylece uygulama bir kez açılmış olsa da bütün sekmeler çevrimdışı açılır; dinamik içe aktarılan parçalar (ör. barkod okuyucu) ilk kullanımda önbelleğe girer.
- Kimliğe bağlı kabuk: kabuk sahibi `shell-ready`'deki kullanıcıdır. Başka kullanıcı bildirilirse önceki kullanıcının kabukları ve paylaşılan fotoğrafı silinir; sahibi farklı kabuk hiç verilmez. Girişten ya da başka siteden (Google girişi dönüşü) gelen gezinmede önbellekteki kabuk kullanılmaz. Çıkışta (`LogoutSheet` → `forgetShellOnThisDevice`) kabuklar ve paylaşılan fotoğraf silinir, statik dosyalar kalır. Sayfa açılınca tarayıcıdaki oturumun kullanıcısı sayfadaki kullanıcıdan farklıysa (eski kabuk) kabuklar silinir ve sayfa bir kez yenilenir (`AppWorkerSync`). Çevrimdışı soğuk açılışta sunucudaki oturum kararı atlanır: veriyi RLS ve IndexedDB'deki kullanıcı anahtarı korur; oturum düşmüşse bağlantı gelince mevcut "Oturumun yenilenmeli" akışı çalışır.
- Çevrimdışı sayfası: worker üretir (503, kendi CSP'si: yalnız özetle izinli kendi betiği, satır içi stil, aynı origin görsel/stil). Kopuk sinyal görseli, "Çevrimdışısın", tek cümle, "Yeniden dene" (aynı adrese bağlantı) ve Bugün kabuğu varsa "Bugün'e dön"; görünüm ayarını (Aydınlık/Karanlık/Sistem) okur, bağlantı gelince (`online`) kendini yeniler, önbellekte uygulama stili varsa Inter'i kullanır.
- Paylaş menüsü (POST `/share`): worker formu okur. Görsel varsa (ilk `image/*`, en çok 30 MB) cihazdaki `lumimate-share` önbelleğine yazar (yalnız sonuncusu; 24 saatten eskisi her açılışta atılır) ve `303` ile `/dashboard/nutrition?add=meal&method=shared&share=<kimlik>` açar; fotoğraf sunucuya gitmez, ağ gerekmez. Görsel yoksa başlık `sharedTaskTitle` ile üretilir ve görev paneli açılır (`?add=task&title=`). Kullanılamayan dosya `share_error=too-large|unsupported|failed` ile Beslenme'ye gider. Oturum yoksa dashboard girişe `next` ile gönderir; fotoğraf cihazda bekler ve girişten sonra analize gider.
  - Beslenme (`NutritionScreen`) ilk okuma bitince fotoğrafı önbellekten alıp siler ve kamerayı fotoğrafla açar (`MealCamera` `sharedPhoto`): kamera akışı açılmaz (izin sorulmaz), fotoğraf mevcut tabak analizine (`kind: "plate"`) gider. Çevrimdışıyken donmuş kare ve "İnternet gerekli · Bağlantı gelince Lumi fotoğrafa bakar" kartı kalır, bağlantı gelince analiz kendiliğinden başlar (fotoğraf bir kez gönderilir); hata kartındaki "Tekrar dene" aynı fotoğrafı yeniden dener. Hedefler kurulmamışsa ya da Beslenme okunamadıysa fotoğraf silinir ve toast ne olduğunu söyler.
  - Worker yokken (ilk açılış, kapatma yolu) POST sunucuya düşer (`app/share/route.ts`): metin kurtarılır (görev paneli), görsel işlenmez ve Beslenme "Uygulama açılmışken yeniden paylaş" der (`share_error=retry`). Vercel'in 4,5 MB gövde sınırını aşan fotoğrafta bu yedeğe hiç ulaşılmaz (Vercel hatası); worker kuruluyken bu yol kullanılmaz.
- Kapatma yolları: `NEXT_PUBLIC_PUSH_DISABLED=1` ile yayın tam kapatmadır: sayfa açılışta worker kaydını ve bütün `lumimate-*` önbelleklerini siler (bildirim, çevrimdışı açılış, paylaşım birlikte kalkar). `NEXT_PUBLIC_OFFLINE_DISABLED=1` yalnız önbelleği ve paylaşım yakalamayı kapatır: worker bütün önbellekleri siler, istekleri ağa bırakır, bildirimler sürer. Bozuk worker kodu yeni yayınla düzelir: worker baytları değişince tarayıcı gezinmede yeni worker'ı kurar.
- `skipWaiting` + `clients.claim`: kurulu uygulama Android'de arka planda açık kaldığı için "bütün sekmeler kapanınca" anı neredeyse gelmez; worker düzeltmesi ancak böyle hızla ulaşır. Önbellekler worker sürümüne değil yayın kimliğine bağlı olduğu için yeni worker eskisinin önbelleğini aynen kullanır; ilk kurulumda claim açık sayfanın işini yeniden yükleme beklemeden başlatır.

## Bildirimler (Web Push)

Hatırlatmalar: görev bildirimi (Tamamla / Yarına ertele düğmeleriyle; varsayılan başlangıç saatinde, isteğe bağlı 5/10/15/30 dk ya da 1 saat önce), seri uyarısı (varsayılan 21:00; o gün tamamlanan görev yokken ve dün tamamlanan varken) ve sabah özeti (varsayılan 08:00; o günün açık görev sayısı ve ilk işi, açık görev yoksa gönderilmez). Hatırlatma paketiyle (`20261117100000_add_reminder_package`) gelen ve hepsi varsayılan KAPALI olan türler: bitene kadar hatırlat, günü kapat (akşam saati seri uyarısıyla ortak, aynı akşam tek bildirim), haftalık değerlendirme (pazar), su ve öğün hatırlatmaları. Sessiz saatler (varsayılan 23:00–07:00) açıkken o aralığa düşen bildirim üretilmez. Saatler `Europe/Istanbul`. Karar kaydı `DECISIONS.md` > Teknik (2026-11-17).

```txt
Tarayıcı ──upsert_push_subscription──▶ public.push_subscriptions (+ notification_preferences)
pg_cron (dakikada) ─▶ app_private.push_tick()
   ├─ push_enqueue_due(now) ─▶ app_private.push_deliveries (abonelik başına satır, unique (subscription_id, dedupe_key))
   └─ gönderilecek iş + Vault'ta adres/sır varsa ─▶ pg_net POST /api/push/dispatch (Authorization: Bearer <sır>)
/api/push/dispatch ─▶ claim_push_deliveries(sır) ─▶ web-push ─▶ push servisi (FCM…) ─▶ report_push_deliveries(sır)
Service worker ─ push ─▶ showNotification;  notificationclick ─▶ /api/push/action (çerezli) ya da uygulamayı açar
```

- Veritabanı (`20261111140000_add_push_notifications`): `public.push_subscriptions` ve `public.notification_preferences` RLS'li, kullanıcı yalnız kendi satırını okur; yazmalar RPC'lerden (`upsert_push_subscription`, `delete_push_subscription`, `get_notification_preferences`, `update_notification_preferences`, `enqueue_test_push`). Endpoint yalnız bilinen push servislerinden kabul edilir (FCM, Mozilla, Apple, WNS); aynı endpoint başka hesaba kayıtlıysa (aynı tarayıcıda hesap değişti) eski kayıt silinir; kullanıcı başına en çok 10 abonelik.
- Kuyruk: tick her dakika vadesi gelenleri idempotent ekler. Görev hatırlatması başlangıçtan 30 dk, seri ve özet tercih saatinden 60 dk sonrasına kadar üretilir; daha geç kalan atlanır (pg_cron "best effort"tur, kaçan tick sonrakinde uzlaşır). Görev başlangıçtan sonra oluşturulduysa hatırlatılmaz; saat değişirse yeni saat için yeniden hatırlatılır (anahtar başlangıç anını içerir). Gönderim anında yeniden doğrulanır: görev kapandıysa ya da saati değiştiyse, tür kapatıldıysa, seri o gün korunduysa satır atlanır.
- Görev bildiriminin aşamaları (tek tür `task_due`, olgularda `phase` ve `startAt`): `early` başlangıçtan `lead` dk önce, en geç başlangıçta süresi dolar (anahtar `…:early`); `start` başlangıçta, zaman "saatinde"yse, "bitene kadar" açıksa ya da önceden bildirimi teslim edilmediyse (anahtar eskisiyle aynı: `task_due:<görev>:<epoch>`); `repeat` başlangıçtan sonra her N (10/15/30) dk, en çok 3 kez, görev açık kaldıkça (anahtar `…:r1..r3`). Zaman önceliği: `tasks.reminder_lead_minutes` → `task_recurrences.reminder_lead_minutes` → `notification_preferences.task_lead_minutes` (null = üst düzey). Göreve özel seçim görev formundan `get_task_reminder_settings` ile okunur, `set_task_reminder_lead` / `set_recurrence_reminder_lead` ile yazılır (görev yazma RPC'leri değişmedi; `lib/features/tasks/services/client.ts` görev kaydından sonra çağırır).
- Diğer yeni türler: `day_close` (akşam saati; bugünün saati gelmiş tekrarsız açık görevi varsa; aynı gün `streak_warning` ile en çok biri — hangisi önce kuyruğa girdiyse diğeri girmez), `weekly_review` (pazar, haftanın biten görev sayısı), `water_reminder` (seçilen 1–6 saatin i'ncisinde toplam < hedef × i/N; hedef `nutrition_profiles.water_ml_target`, yoksa 2000), `meal_reminder` (kahvaltı/öğle/akşam saati, o öğün girilmediyse). Pencere 60 dk; gece yarısını aşmaz. Gönderimde atlanır: tür ya da öğün kapatıldı, kapatılacak açık görev kalmadı, su payı tamamlandı, öğün girildi.
- Tercihler: web `get_notification_settings` / `save_notification_settings` (bütün tercihler) kullanır; eski `get_notification_preferences` / `update_notification_preferences` geçiş için kalır ve yeni sütunlara dokunmaz.
- Gönderici kapısı: `claim_push_deliveries` / `report_push_deliveries` anon'a açıktır ve her çağrıda Vault'taki `lumimate_push_dispatch_secret` ile karşılaştırır (özetler üzerinden); gövdeler API'ye açık olmayan `app_push` şemasındadır. Claim `for update skip locked` + 2 dk kira ile alır, yalnız gönderim için gereken alanları döner. Sonuçlar: 2xx gönderildi; 404/410 abonelik ve kuyruğu silinir; 429/5xx/ağ hatası 1, 2, 4 dk sonra yeniden (en çok 4 deneme, süre dolmadan); diğer 4xx kalıcı hata, aboneliğin ardışık 5 hatasında abonelik silinir.
- Vault'ta `lumimate_push_dispatch_url` ve `lumimate_push_dispatch_secret` yoksa (yerel, CI) tick istek atmaz. Migration Vault'a sır yazmaz.
- Gönderim seçenekleri (`lib/push/delivery.ts`): TTL kuyruktaki son geçerlilik anına kadar; saate bağlı olanlar (görev, seri, günü kapat, su, öğün) ve deneme `urgency: high`, sabah özeti ve haftalık değerlendirme `normal`; görev dışındaki türler kendi `Topic`'iyle bekleyen eskisinin yerine geçer. Bildirim metni route'ta olgulardan üretilir (`lib/push/payload.ts`); zaman göreli değil saatle yazılır ("09:00'da başlıyor"). `tag` aynı bildirimin tekrarını üst üste bindirir; yeni türler ve görev bildirimi `renotify` ile telefonu yeniden uyarır.
- Service worker (`lib/sw/service-worker.ts`; kayıt, önbellek ve paylaşım için bkz. Service Worker): `push` ve `notificationclick` işleyicileri. Bildirim `icon` olarak renkli logoyu, `badge` olarak tek renk rozeti taşır (`NOTIFICATION_ICON`, `NOTIFICATION_BADGE`; `lib/push/payload.ts`); rozet verilmezse Android durum çubuğunda Chrome'un genel ikonu görünür. Bozuk yükte de görünür bir bildirim gösterilir (`userVisibleOnly`). Eylemler aynı origin'e çerezli fetch'tir; oturum yoksa ya da işlem başarısızsa uygulama ilgili görevle açılır. CSP `worker-src 'self' blob:` ile uyumludur.
- Bildirim eylemi (`/api/push/action`): Origin aynı origin olmalı (Sec-Fetch-Site varsa same-origin), gövde JSON; oturum yoksa 401. Tamamla `set_task_completion`, Yarına ertele görev detayındaki Ertele menüsünün ilk seçeneği (`lib/features/tasks/postpone.ts`) ile `update_task_with_label`, "+250 ml" (`{ action: "water" }`) `add_water_log` ile bugüne (İstanbul). "Öğün ekle" sunucuya gitmez: worker bildirimin adresini (`/dashboard/nutrition?add=meal&meal=<öğün>`) açar.
- İstemci (`lib/push/client.ts`): izin bir düğme tıklamasından istenir; reddedilirse uygulama yeniden soramaz (Ayarlar nasıl açılacağını söyler). `pushsubscriptionchange` güvenilir olmadığı için her açılışta (`components/layout/AppWorkerSync.tsx`, worker kaydından sonra) abonelik sunucuya yeniden yazılır; VAPID anahtarı değiştiyse abonelik yenilenir. "Bu cihazda açık" kararı `localStorage` (`lumimate:push-device`) bayrağındadır. Çıkışta bu cihazın aboneliği silinir.
- Ayarlar > Genel > Bildirimler: "Bildirimler" kartında ana anahtar (bu cihaz), sessiz saatler ve deneme bildirimi (`/api/push/test`: kuyruğa ekler ve tick'i beklemeden gönderir; 10 dk'da en çok 5); bu cihazda açıkken üç grup: Görevler (görev bildirimi + zamanı, bitene kadar + aralığı), Gün (sabah özeti, seri uyarısı, günü kapat, ortak akşam saati, haftalık değerlendirme), Beslenme (su saatleri, öğün saatleri). Ayrıntılar yalnız anahtar açıkken görünür. Çevrimdışıyken ya da oturum yenilenmeliyken (`useCanWriteOnline`) anahtarlar, saatler ve deneme bildirimi devre dışıdır ve ana anahtarın altında "İnternet gerekli" yazar.
- Gece işleri (pg_cron, UTC): `lumimate-recurring-tasks` 21:05 UTC (00:05 İstanbul) `generate_recurring_tasks_for_all_users(7)`; `lumimate-push-cleanup` 00:20 UTC eski kuyruk satırlarını (14 gün) ve bu işlerin cron geçmişini (3 gün) siler.
- Android/HyperOS: pil kısıtları bildirimi geciktirebilir; Chrome için otomatik başlatma açık ve pil kısıtlaması yok olmalı (Ayarlar'da not). Android Chrome'da zamanlı yerel bildirim yoktur (Notification Triggers terk edildi): her hatırlatma sunucudan push olarak gelir, çevrimdışı telefonda yeni hatırlatma üretilemez; gecikme kodla tamamen çözülemez, kısa TTL yanlış saatte gelmeyi önler (geç kalan düşer).

## Env

Env key yüzeyi `ENVIRONMENT_STATUS.md` içinde tutulur.

Kurallar:

- Secret değerleri markdown'a yazılmaz.
- `NEXT_PUBLIC_*` dışındaki secret'lar browser'a expose edilmez.
- Google Takvim env'leri (`GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REDIRECT_URI`, `INTEGRATION_TOKEN_KEY`, isteğe bağlı `INTEGRATION_TOKEN_KEY_PREVIOUS`) yalnız sunucudadır; `NEXT_PUBLIC_`/`EXPO_PUBLIC_` adlarıyla yasaktır. Dördü birlikte ve geçerliyse özellik açıktır; aynı kuralı çalışma anında `lib/integrations/google-calendar/config.ts`, `env:check:*` komutlarında `scripts/validate-env.mjs` uygular.
- Mobile için yalnızca `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` public env olarak kullanılır.
- Supabase Auth SMTP/OAuth ve redirect ayarları dashboard üzerinden doğrulanır.

## Kısa Riskler

- Supabase leaked password protection kod/migration yüzeyi değildir; public beta kapsamında accepted external platform limitation olarak kalır.
- Dependency audit ayrı branch ister.
- Habit/goal/daily plan schema var ama görünür product flow yok.
- Hosted/local legacy migration baseline yeni ortam bootstrap öncesi doğrulanmalı.
