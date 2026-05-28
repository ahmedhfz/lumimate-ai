# Görev Takip — Codex Proje Bağlamı

Bu dosya Codex için teknik gerçeklik kaynağıdır. README ürün vizyonunu ve roadmap'i anlatır; bu dosya ise mevcut implementation durumunu, kararları, riskleri ve bir sonraki görevde dikkat edilecek noktaları tutar.

## Güncelleme Kuralı

Her anlamlı görevden sonra bu dosya gözden geçirilmeli. Eğer görev ürün davranışını, teknik mimariyi, veri akışını, deployment/auth ayarlarını veya doğrulama sonucunu değiştirdiyse aşağıdaki bölümler güncellenmeli:

- `Güncel Teknik Durum`
- `Son Değişiklikler`
- `Bilinen Riskler`
- `Doğrulama`
- gerekiyorsa `Sonraki Mantıklı Adımlar`

Bu dosya eski mock/prototip kararlarını taşımamalı. Güncel kodla çelişen bilgi varsa silinmeli veya "eski karar" olarak açıkça işaretlenmeli.

---

## Araç Kullanım Notu

- Supabase, hosted database, RLS, migration veya auth doğrulama işlerinde önce MCP tarafında kullanılabilir Supabase araçları aranmalı.
- CLI veya `psql` yoksa doğrudan "doğrulanamadı" demeden önce MCP tool/resource/template availability kontrol edilmeli.
- Repo `.mcp.json` içinde Supabase MCP server `https://mcp.supabase.com/mcp?project_ref=rvxruspxuqgcdtsqfigh` olarak tanımlı.
- MCP resource/template kontrolünde Supabase server handshake aşamasında OAuth token refresh hatası verdi; MCP ayarı açık olsa bile yeniden yetkilendirme gerekebilir.
- Supabase MCP erişilebilir durumdaysa hosted DB/RLS/migration doğrulamalarında önce MCP kullanılmalı; 2026-05-25'te MCP ile AI chat RLS ve grant kontrolleri tamamlandı.

---

## 2026-05-27 Güncel Teknik Durum

- Aktif uygulama Next.js App Router, React, TypeScript ve Tailwind CSS ile çalışır.
- Aktif branch bu güncelleme sırasında `feature/next-ui-rebuild`.
- Dashboard artık public/demo alan değildir; `app/dashboard/layout.tsx` Supabase server client ile kullanıcıyı kontrol eder.
- Oturum yoksa dashboard `/login` sayfasına yönlendirir.
- Oturum varsa `bootstrap_user()` RPC çağrılır ve dashboard shell render edilir.
- Login, signup, forgot-password, reset-password, verify-email ve auth callback akışları Supabase auth üzerine kuruludur.
- Supabase auth config içinde production domain `https://lumimateai.com` olarak tutulur.
- Redirect allow-list içinde `lumimateai.com`, `localhost:3000` ve `localhost:3001` callback/reset adresleri vardır; `www` domain şu an bilinçli olarak eklenmedi.
- Signup doğrulama ve forgot-password recovery akışları 6 haneli OTP ile uygulama içinde tamamlanır.
- Login/signup ekranlarındaki Google butonları `signInWithOAuth` ile `/auth/callback?next=/dashboard/today` redirect'ini kullanır.
- Dashboard görev verisi artık `localStorage` veya mock data üzerinden çalışmaz.
- `lib/mock-data.ts`, `createInitialTasks` ve `taskStorageKey` kaldırıldı.
- Görev, kategori, renk, profil, rank, rapor, streak ve öneri verisi Supabase kaynaklıdır veya Supabase görev verisinden hesaplanır.
- `lib/dashboard-data.ts` Supabase okuma/yazma, veri dönüştürme, rapor, streak ve öneri hesaplarını toplar.
- `lib/use-dashboard-data.ts` client dashboard sayfaları için görev/profil hook'larını sağlar.
- Görev ekleme, düzenleme, tamamlama ve silme işlemleri client içinde parçalı yazılmaz; atomik RPC'ler üzerinden yapılır.
- `set_task_completion` görev durumunu, XP event'ini, profil XP/rank bilgisini ve streak değerlerini birlikte günceller.
- Today ve Plan ekranlarındaki checkbox tamamlama optimistic çalışır; hata olursa eski state'e döner.
- Reports ve Streak ekranları bu fazda öncelikle `tasks` verisinden hesaplanır; `habit_logs` ve `daily_checkins` henüz ana hesap kaynağı değildir.
- Suggestions ekranı statik mock kartlardan değil, açık/tamamlanan görev durumundan üretilen read-only içgörü kartlarından beslenir; bu fazda task üretmez veya otomatik uygulama yapmaz.
- Settings ekranı profil bilgisini Supabase'den alır; gerçek sisteme bağlı olmayan bildirim ve AI tercih kontrolleri bu fazda gizlendi, profil/deneyim/gizlilik yüzeyi kaldı.
- Today ekranındaki "Gün Arkadaşım" alanı `/api/ai/chat` üzerinden Gemini REST API'ye bağlanır.
- Today AI persona metni `lib/ai/today-assistant.ts` içindeki `TODAY_ASSISTANT_SYSTEM_INSTRUCTION` sabitinden tek seferde değiştirilebilir.
- Today kullanıcı/görev bağlamı system instruction'a gömülmez; `buildTodayUserContext()` ile ayrı user context mesajı olarak Gemini history'ye eklenir.
- Gemini API anahtarı sadece server-side `GEMINI_API_KEY` env değişkeninden okunur; client'a expose edilmez.
- Varsayılan Gemini model adı `gemini-2.5-flash`; `.env.local.example` içindeki `GEMINI_MODEL` de aynı değeri önerir.
- AI sohbeti kullanıcı başına günlük `ai_threads` kaydı kullanır ve user/assistant mesajlarını `ai_messages` tablosuna yazar.
- Today sayfası açıldığında bugünün `ai_threads` / `ai_messages` geçmişi `/api/ai/chat` GET route'u üzerinden son 10 mesajla geri yüklenir.
- `/dashboard/companion` şimdilik `/dashboard/today` ekranına redirect eder.
- Today ekranında AI chat ana yüzeydir; desktop/tablet görünümde sol kolon tamamen AI, sağ kolon üstte gün özeti/progress ve altta bugünkü görevler olacak şekilde ikiye bölünür.
- Today prompt chip'leri gerçek `/api/ai/chat` POST gönderir; timer/bildirim gibi gerçek davranışı olmayan hızlı aksiyonlar kaldırıldı.
- Today görev tamamlama sonrası kısa `+XP` feedback gösterir; görev silme client-side snapshot ile undo toast üzerinden geri alınabilir.
- Plan ekranı weekly/monthly takvimi korur; seçili gün ajandası yan panelde güçlendirildi ve görev ekleme/düzenleme bu panel üzerinden akar.
- Dashboard arama sonucu görev tıklanınca `/dashboard/plan?task=...&date=...` ile ilgili görev düzenleme modalını açar.
- Reports/Streak görsel yönü korunur; metrik açıklamaları daha kullanıcı odaklı hale getirildi.
- Rank UI eksik `/assets/rank/rank-{n}.svg` dosyalarına istek atmaz; mevcut fallback rozetleri doğrudan kullanılır.
- Settings görünüm modu `Aydınlık`, `Karanlık`, `Sistem` seçeneklerine taşındı; `lumimate:settings` localStorage key'i korunur.
- `Sistem` görünüm modu `prefers-color-scheme` değerini izler ve OS tema değişiminde efektif `data-appearance` değerini günceller.
- Global tema renkleri CSS variable tabanlıdır; Tailwind `ink`, `muted`, `lilac`, `canvas`, `border`, `primary` token'ları bu variable'lara bağlıdır.

---

## Son Değişiklikler

### 2026-05-27

- Desktop/tablet odaklı dashboard UX pass uygulandı; mobil redesign kapsam dışı bırakıldı, yalnızca 390x844 smoke kontrolü yapıldı.
- Today ekranı AI-first akışa çekildi: full chat üstte, prompt chip'leri gerçek chat API'ye bağlı, bugünkü görevler ve gün özeti altta.
- Today içindeki gerçek davranışı olmayan hızlı aksiyonlar kaldırıldı; görev tamamlama sonrası `+XP` feedback ve silme sonrası undo toast eklendi.
- `useDashboardTasks` silinen görev snapshot'ını client state'te tutar; undo mevcut `create_task_with_label` ve gerekiyorsa `set_task_completion` RPC akışıyla görevi geri kurar.
- `createTask` dönüş değeri kullanılabilir hale getirildi; `create_task_with_label` RPC'nin döndürdüğü uuid undo akışında kullanılır.
- Plan ekranında weekly/monthly takvim korunarak seçili gün ajanda paneli güçlendirildi; boş gün kartı kalabalığı azaltıldı ve zayıf plan önerisi aksiyonu kaldırıldı.
- Topbar task search sonucu artık Plan'a kör yönlendirme yapmaz; ilgili görevi query parametreleriyle düzenleme modalında açar.
- Suggestions read-only içgörü kartlarına döndü; "Öneriyi uygula" davranışı kaldırıldı.
- Settings içinde sisteme bağlı olmayan bildirim/AI tercih kontrolleri gizlendi.
- Reports ve Streak ekranlarında metriklerin anlamını açıklayan kısa kullanıcı odaklı metinler eklendi.
- Eksik rank SVG asset'lerine istek atılmaması için rank ladder aktif rozetleri doğrudan fallback badge ile render edilir.
- Kullanıcı isteğiyle Today desktop layout'u çizime göre revize edildi: sol AI, sağ üst tamamlanma yüzdesi/streak/progress özeti, sağ alt görev listesi.
- Premium dark mode eklendi: Settings görünüm seçenekleri `Aydınlık / Karanlık / Sistem` oldu, body/card/panel/border/text/scrollbar/progress token'ları CSS variable sistemine taşındı.
- `SettingsApplier` eski `Lila Soft` / `Sade` kayıtlarını `Aydınlık` olarak normalize eder; `Sistem` modu OS dark/light değişimini dinler.
- Dashboard shell, sidebar, topbar, temel Button/Card bileşenleri ve Settings sayfasındaki açık renge sabit sınıflar dark mode uyumlu token'lara çekildi.
- Codex Browser test akışı için not: 2026-05-27 oturumunda `iab` backend'i listelenmedi, çalışan backend Chrome `extension` idi; Browser tamamen yoksa Playwright smoke fallback kullanılmalı.

### 2026-05-26

- README içinde `Phase 1 - Core Stabilization` durumu `Tamamlandı` olarak kapatıldı.
- Kapanış notu; Task CRUD, XP/rank/streak tutarlılığı, refresh sonrası görev/progress persistence, Today assistant temel akışı ve temel mobil kullanılabilirlik kapsamını yansıtacak şekilde eklendi.
- Mevcut öncelik sırası Core Stabilization sonrası faza çekildi: AI cevap kalitesi ve production auth/security son kontrolleri artık ilk odak.
- `origin/main` tabanlı `integration/main-unification` branch'i açıldı.
- `feature/gemini-api` içeriği integration branch'e merge edildi; dashboard gerçek Supabase verisi, Gemini Today asistanı, mock data kaldırma, progress animasyonları ve 005+ migration seti aynı branch'te toplandı.
- `feature/next-ui-rebuild` geçmişte `feature/gemini-api` içinde zaten kapsandığı için ikinci merge `Already up to date` döndü; main'deki auth revert'ine rağmen final auth dosyaları next-ui-rebuild sürümünden korundu.
- Login/signup/verify/forgot/reset ekranları 6 haneli OTP ve Google OAuth akışlarıyla tutuldu.
- Supabase auth config production domain olarak `https://lumimateai.com` kullanacak şekilde hizalandı; `www` redirect'i eklenmedi.
- Supabase hardening migration dosyaları hosted migration history ile aynı version adlarına hizalandı: `20260525184220_harden_ai_message_thread_ownership.sql`, `20260525184509_restrict_ai_table_grants.sql`, `20260525184542_restrict_public_helper_function_execute.sql`, `20260525185240_private_security_definer_rpc_wrappers.sql`, `20260525185248_add_missing_foreign_key_indexes.sql`.
- Repo-local agent skill cache dosyalarının ürün PR'ına karışmaması için `.agents/` ve `skills-lock.json` `.gitignore` içine alındı.
- README'deki stale Gemini MVP maddeleri temizlendi; sohbet geçmişi geri yükleme, auth backlog ve mevcut öncelik sırası güncel duruma çekildi.

### 2026-05-25

- `/api/ai/chat` route handler eklendi; oturum kontrolü, Today bağlamı, Gemini REST çağrısı ve `ai_threads` / `ai_messages` persistence akışı kuruldu.
- Today "Gün Arkadaşım" UI-only davranıştan gerçek API çağrısına bağlandı; loading, error, disabled send state ve 360px scrollable sohbet alanı eklendi.
- Today "Günün Özeti" tamamlanma progress animasyonu 2200ms'e yavaşlatıldı; halka doğrudan `animatedCompletionRate` değerine bağlanır ve sayı animasyonuyla aynı `ease-in-out` akışta ilerler.
- `.env.local.example` içine `GEMINI_API_KEY` ve opsiyonel `GEMINI_MODEL` eklendi.
- `008_ai_messages_write_access.sql` migration'ı ile authenticated kullanıcıların kendi `ai_messages` kayıtlarını insert edebilmesi için RLS policy/grant eklendi.
- `20260525184220_harden_ai_message_thread_ownership.sql` migration'ı ile `ai_messages` select/insert policy'leri thread ownership üzerinden sertleştirildi.
- `20260525184509_restrict_ai_table_grants.sql` ve `20260525184542_restrict_public_helper_function_execute.sql` migration'ları eklendi ve Supabase MCP ile hosted DB'ye uygulandı.
- `20260525185240_private_security_definer_rpc_wrappers.sql` migration'ı ile public SECURITY DEFINER RPC gövdeleri `app_private` şemasına taşındı; public tarafta aynı isimli SECURITY INVOKER wrapper'lar bırakıldı.
- `20260525185248_add_missing_foreign_key_indexes.sql` migration'ı ile Supabase Performance Advisor'ın işaretlediği composite foreign key index eksikleri kapatıldı.
- `/api/ai/chat` hata yönetimi sade client mesajı + server log düzenine çekildi; Gemini provider raw error mesajları client'a döndürülmez.
- Vercel `gorev-takip` projesinde `GEMINI_API_KEY` ve `GEMINI_MODEL` Production + Development environment'larına eklendi. Supabase public env'leri zaten Production + Development içinde vardı.

### 2026-05-24

- README, LumiMate ürün planı olarak güncellendi; `feature/gemini-api` branch'inde en yakın odağın Gemini destekli Today assistant MVP olduğu netleştirildi.
- README'ye `/api/ai/chat`, Gemini server-side çağrı, `ai_threads` / `ai_messages` persistence, "Bugünümü sadeleştir" ilk kullanım senaryosu ve başlanmayacak işler eklendi.
- README ürün planı formatına çevrildi.
- README içinde uygulamanın ne işe yaradığı, bitmiş ürünün nasıl çalışacağı, roadmap, teknik özet ve doğrulama komutları güncellendi.
- Bu dosya eski mock/prototip ağırlıklı uzun bağlamdan çıkarılıp güncel teknik gerçeklik dokümanına çevrildi.
- Görev sonrası CODEX güncelleme kuralı eklendi.

### 2026-05-23

- Dashboard demo/mock görev verisinden Supabase tabanlı veri akışına geçirildi.
- `lib/dashboard-data.ts`, `lib/use-dashboard-data.ts` ve `lib/use-animated-number.ts` eklendi.
- `lib/mock-data.ts` silindi.
- Supabase migration `005`, `006`, `007` eklendi.
- Görev CRUD ve progress güncellemeleri atomik RPC'lere taşındı.
- `npm.cmd run lint` ve `npm.cmd run build` başarılı çalıştı.

---

## Ürün Yönü

Görev Takip klasik todo uygulaması olarak ele alınmamalı. Ürün konumu:

> Kullanıcının gününü sadeleştiren, görevlerini ve ilerlemesini gösteren, zamanla AI destekli kişisel gün arkadaşına dönüşecek üretkenlik dashboard'u.

Doğru his:

- sakin
- premium
- lila-beyaz
- kişisel
- destekleyici
- modern
- yormayan

Kaçınılacak yönler:

- kurumsal/enterprise admin panel hissi
- aşırı yoğun dashboard
- çocukça oyun arayüzü
- karanlık ve ağır tema
- gereksiz uzun açıklama metinleri
- sahte demo verisini gerçek ürün davranışı gibi göstermek

---

## Mevcut Ekran Davranışları

### Auth

- `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email` route'ları auth deneyimini yönetir.
- `/auth/callback` Supabase callback akışını tamamlar.
- Dashboard route'ları oturum gerektirir.

### Today

- Bugünün görevlerini Supabase `tasks` tablosundan okur.
- Görev ekleme/düzenleme/silme/tamamlama DB'ye RPC ile yazılır.
- Günlük özet ve completion metrikleri gerçek görevlerden hesaplanır.
- "Gün Arkadaşım" alanı gerçek AI çağrısı yapar; görevleri otomatik değiştirmez, kısa yönlendirme verir.
- AI chat desktop/tablet yüzeyinde ana alan olarak üstte durur; bugünkü görev listesi altta devam eder.
- Görev tamamlama kullanıcıya `+XP` feedback verir; görev silme kısa süreli undo toast ile geri alınabilir.

### Plan

- Haftalık/aylık görünüm görev tarihleri üzerinden üretilir.
- Seçili gün ajandası yan panelde görünür; kullanıcı o güne görev ekleyebilir, mevcut görevi düzenleyebilir veya silebilir.
- Arama sonucu bir task'a tıklanınca Plan ekranında ilgili görev edit modalı açılır.
- Plan blokları için `daily_plans` ve `daily_plan_blocks` şemada hazırdır ancak ekranın ana veri kaynağı henüz bu tablolar değildir.

### Reports

- Haftalık tamamlanma, ortalama skor, XP grafiği ve üretken günler görevlerden hesaplanır.
- Recharts kullanılır.

### Streak

- Son 10 günlük görünüm tamamlanan görev günlerinden hesaplanır.
- Profil XP/rank bilgisi Supabase profil ve rank verisinden gelir.

### Suggestions

- Öneriler açık görev sayısı, bugünkü tamamlanma ve kategori dağılımına göre üretilir.
- Öneriler bu fazda read-only içgörüdür; görev üretme veya "uygula" aksiyonu yoktur.
- Gerçek AI öneri motoru henüz bağlı değildir.

### Settings

- Profil kartı Supabase profil/auth bilgisinden gelir.
- Deneyim ve gizlilik yüzeyi sade bırakıldı; sisteme bağlı olmayan bildirim ve AI tercih kontrolleri gösterilmez.
- Bu tercihlerin Supabase `user_settings` tablosuna taşınması sonraki mantıklı adımdır.

---

## Veri ve RPC Kararları

Ana tablolar:

- `profiles`
- `user_settings`
- `ranks`
- `tasks`
- `task_labels`
- `task_label_links`
- `streaks`
- `xp_events`
- `habits`
- `habit_logs`
- `daily_checkins`
- `daily_plans`
- `daily_plan_blocks`
- `ai_threads`
- `ai_messages`

Client'ın doğrudan çok adımlı görev yazması istenmez. Görev yazma akışı şu RPC'lerle yapılır:

- `create_task_with_label`
- `update_task_with_label`
- `set_task_completion`
- `delete_task_with_progress`

Progress hesapları:

- `xp_events` task completion için tekil event mantığında tutulur.
- `profiles.total_xp` ve `profiles.current_rank_id` RPC içinden yeniden hesaplanır.
- `streaks` task ve overall tipleri RPC içinden güncellenir.
- `recalculate_user_progress` public client'a açılmaz; diğer RPC'ler tarafından kullanılır.

Security:

- RLS policy'leri kullanıcı verilerinde `auth.uid()` temelli çalışır.
- `006_grant_authenticated_data_api_access.sql` Data API erişimi için authenticated role grant'lerini verir.
- RLS satır güvenliği kaldırılmadı; grant sadece API erişimini mümkün kılar.

---

## Supabase Migration Durumu

- `001_core_schema.sql`: Ana MVP şema.
- `002_rls_policies.sql`: RLS policy'leri.
- `003_seed_ranks.sql`: Rank 1-20 seed.
- `004_bootstrap_user.sql`: İlk kullanıcı bootstrap RPC.
- `005_bootstrap_default_task_labels.sql`: Yeni kullanıcıya varsayılan görev etiketleri.
- `006_grant_authenticated_data_api_access.sql`: Authenticated role tablo grant'leri.
- `007_task_atomic_rpc_and_progress.sql`: Atomik görev RPC'leri, XP/rank/streak progress güncellemeleri ve unique XP index'i.
- `008_ai_messages_write_access.sql`: Authenticated kullanıcıların kendi AI mesajlarını yazabilmesi için `ai_messages` insert policy/grant.
- `20260525184220_harden_ai_message_thread_ownership.sql`: `ai_messages` read/insert erişimini ilgili `ai_threads` owner kontrolüne bağlar; başka kullanıcı thread_id'siyle mesaj insert edilmesini RLS seviyesinde engeller.
- `20260525184509_restrict_ai_table_grants.sql`: `ai_threads` ve `ai_messages` tablo grant'lerini `authenticated` için sadece `select, insert` seviyesine indirir; `anon` erişimini kapatır.
- `20260525184542_restrict_public_helper_function_execute.sql`: Trigger/internal helper olan `set_updated_at()` ve `rls_auto_enable()` fonksiyonlarının PostgREST RPC üzerinden public/authenticated execute edilebilmesini kapatır.
- `20260525185240_private_security_definer_rpc_wrappers.sql`: App'in kullandığı RPC isimlerini bozmadan SECURITY DEFINER gövdeleri `app_private` şemasına taşır; `public` fonksiyonları SECURITY INVOKER wrapper olarak kalır.
- `20260525185248_add_missing_foreign_key_indexes.sql`: `daily_plan_blocks`, `habit_logs`, `streaks`, `task_label_links` ve `tasks` composite foreign key'leri için covering index ekler.

Önemli: Migration değişirse hem local hem hosted Supabase tarafında doğrulama yapılmalı. Hosted projeye uygulandı gibi eski notlara kör güvenilmemeli; gerektiğinde canlı state yeniden kontrol edilmeli.

---

## Bilinen Riskler

- Rank SVG asset dosyaları branch kapsamında yok. UI artık doğrudan fallback rozetleri kullanır; özel rank görsel stratejisi istenirse ayrıca tasarlanmalı.
- Settings tercihleri localStorage'da kaldığı için cihazlar arası senkronize değildir.
- Reports/Streak hesapları şimdilik ağırlıklı olarak `tasks.due_date` ve `status` üzerinden yapılır; production'da `completed_at`, timezone ve habit verisiyle daha netleştirilmeli.
- Gemini entegrasyonu `GEMINI_API_KEY` olmadan çalışmaz; local/dev ortamında env eksikse Today sohbeti hata state'i gösterir.
- AI mesaj persistence ve thread ownership hardening migration'ları hosted Supabase migration history ile aynı `20260525...` version dosya adlarını kullanır. Yeni migration eklenirse hosted state tekrar canlı doğrulanmalı.
- Supabase Auth leaked password protection advisor uyarısı SQL migration ile çözülemez; production hardening backlog maddesi olarak Supabase Dashboard Auth ayarından açılmalıdır.
- Google OAuth kod akışı bağlıdır; Supabase Dashboard provider ayarı, Google Cloud OAuth client ayarı ve production/local redirect izinleri canlı ortamda ayrıca doğrulanmalıdır.
- Supabase Performance Advisor'daki `unused_index` uyarıları erken/trafiksiz tabloda sayaç bazlı false positive olabilir. Query path'i destekleyen indexler trafik gözlemi olmadan silinmemeli.
- Vercel Preview environment'ında Supabase ve Gemini env'leri tanımlı değil; mevcut kurulum Production + Development scope'uyla çalışıyor. Preview deploy kullanılacaksa aynı env seti Preview'a da eklenmeli.
- Browser tabanlı dashboard doğrulaması oturum gerektirir; auth state yoksa `/login` görülmesi beklenen davranıştır.
- `next lint` Next.js 16 öncesi için çalışıyor ama deprecation uyarısı verir; ileride ESLint CLI'ya taşınmalı.

---

## Sonraki Mantıklı Adımlar

1. AI cevap kalitesini manuel testlerle iyileştir; özellikle yoğun gün, boş gün ve tüm görevler tamamlanmış gün senaryolarını denetle.
2. Auth/security backlog: Supabase leaked password protection ayarını production öncesi aç; Google OAuth provider/redirect ayarlarını Supabase Dashboard ve Google Cloud tarafında doğrula.
3. Özel rank SVG stratejisi gerçekten isteniyorsa ayrıca tasarla; mevcut akış fallback badge ile production-safe çalışır.
4. Settings verisini Supabase `user_settings` tablosuna taşı.

---

## Doğrulama

Son doğrulama:

- 2026-05-25 Today AI sohbet MVP sonrası `npm.cmd run lint` başarılı.
- 2026-05-25 Today AI sohbet MVP sonrası `npm.cmd run build` başarılı; build çıktısında `/api/ai/chat` route'u görünüyor.
- 2026-05-25 Today progress animasyonu yavaşlatıldıktan sonra `npm.cmd run lint` ve `npm.cmd run build` başarılı.
- Aynı doğrulamada in-app Browser `iab` açılamadı; Playwright screenshot `/dashboard/today` için auth redirect nedeniyle `/login` ekranını doğruladı, görev tamamlama tıklaması görsel olarak izlenemedi.
- 2026-05-25 Gemini chatbot merge öncesi kontrolde `npm.cmd run lint` ve `npm.cmd run build` başarılı; temiz `next start -p 3004` üzerinde `/api/ai/chat` GET/POST oturumsuz çağrıları 401 döndü.
- Önceki denemede Supabase CLI ve `psql` bu makinede bulunamadığı için AI thread ownership hardening local/hosted DB üzerinde uygulanıp runtime RLS testi yapılamamıştı.
- Önceki denemede MCP tool discovery ve MCP resource/template kontrolü de yapıldı; Supabase MCP server `.mcp.json` içinde tanımlıydı fakat handshake OAuth token refresh hatası verdiği için DB migration/RLS runtime testi MCP ile tamamlanamamıştı.
- 3000 portundaki eski dev server yeni route'u görmediği için API smoke test güvenilir kabul edilmedi; temiz test için dev server yeniden başlatılmalı.
- 2026-05-25 Supabase MCP tekrar erişilebilir oldu; hosted DB'ye `20260525184220_harden_ai_message_thread_ownership`, `20260525184509_restrict_ai_table_grants` ve `20260525184542_restrict_public_helper_function_execute` migration'ları uygulandı.
- MCP doğrulamasında `ai_threads` / `ai_messages` için `anon` grant'i kalmadı; `authenticated` sadece `SELECT` ve `INSERT` yetkisine sahip.
- MCP RLS runtime testinde kullanıcı kendi `ai_thread` kaydına bağlı `ai_messages` insert edebildi; başka kullanıcının `thread_id` değeriyle insert `new row violates row-level security policy` hatasıyla reddedildi. Test fixture kayıtları temizlendi.
- Supabase security advisor'da `set_updated_at()` ve `rls_auto_enable()` public/authenticated execute uyarıları temizlendi. Kalan SECURITY DEFINER uyarıları app'in kullandığı `authenticated` RPC fonksiyonları (`bootstrap_user`, task RPC'leri) ve dashboard ayarı olan leaked password protection için.
- 2026-05-25 Supabase MCP ile `20260525185240_private_security_definer_rpc_wrappers` ve `20260525185248_add_missing_foreign_key_indexes` hosted DB'ye uygulandı.
- Supabase security advisor tekrar çalıştırıldığında public/authenticated SECURITY DEFINER RPC uyarıları temizlendi; sadece dashboard'dan açılması gereken leaked password protection uyarısı kaldı.
- Supabase performance advisor tekrar çalıştırıldığında unindexed foreign key uyarıları temizlendi; kalan uyarılar `unused_index` sınıfında, erken ürün/trafik azlığı nedeniyle silinmeyen indexler için.
- MCP SQL testinde public RPC wrapper akışı authenticated rol ile doğrulandı: `bootstrap_user`, `create_task_with_label`, `update_task_with_label`, `set_task_completion`, `delete_task_with_progress` çalıştı. Test transaction'ları rollback edildi ve test task kaydı kalmadığı doğrulandı.
- 2026-05-25 `npx.cmd vercel env ls` ile Vercel env kontrol edildi; `GEMINI_API_KEY`, `GEMINI_MODEL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` Production + Development ortamlarında mevcut.
- 2026-05-26 kullanıcı tarafından auth'lu manuel smoke test tamamlandı: Today chat history yüklendi, mesaj yazıldı ve refresh sonrası son 10 mesaj geri geldi.
- 2026-05-26 migration dosya adları hosted Supabase migration listesiyle hizalandı; tekrar push/apply riskini azaltmak için `009`-`013` adları kullanılmıyor.
- 2026-05-26 main öncesi kontrolde `git diff --check`, `npm.cmd run lint` ve `npm.cmd run build` başarılı.
- 2026-05-26 temiz `next start -p 3004` üzerinde `/api/ai/chat` GET/POST oturumsuz çağrıları beklenen şekilde `401` döndü.
- 2026-05-26 Phase 1 kapanış kontrolünde `npm.cmd run lint` ve `npm.cmd run build` başarılı.
- 2026-05-26 temiz `next start -p 3004` üzerinde auth'lu Playwright smoke testi geçti: test hesabı giriş yaptı, Today ekranında görev eklendi, görev tamamlandı, görev `done` oldu, XP 10 artış gösterdi, task ve overall streak en az 1 olarak doğrulandı.
- 2026-05-26 mobil 390x844 Playwright kontrolünde son smoke görevi Today ekranında göründü ve sayfa refresh sonrası aynı görev tekrar yüklendi; görev/progress verisinin Supabase kaynaklı kalıcı akışı doğrulandı.
- 2026-05-26 mobil 390x844 Today assistant smoke kontrolünde auth'lu kullanıcı mesajı gönderildi, `/api/ai/chat` POST `200` döndü ve kullanıcı mesajı transcript içinde render edildi.
- 2026-05-27 desktop dashboard UX pass sonrası `npm.cmd run lint` başarılı.
- 2026-05-27 desktop dashboard UX pass sonrası `npm.cmd run build` başarılı.
- 2026-05-27 in-app Browser `iab` oturumu bu ortamda açılamadı; render doğrulaması Playwright ile yapıldı.
- 2026-05-27 temiz `next start -p 3004` üzerinde auth'lu Playwright smoke testi geçti: Today açıldı, AI prompt chip `/api/ai/chat` POST `200` gönderdi, görev eklendi, tamamlandı, `+XP` feedback göründü, görev silindi ve undo ile geri geldi.
- 2026-05-27 aynı smoke içinde Topbar arama sonucu task'a tıklanınca Plan edit modalı açıldı; seçili gün agenda paneli görev ekleme tarihini doğru taşıdı.
- 2026-05-27 viewport kontrolleri geçti: desktop Today 1440x1000, desktop Plan 1440x1000, tablet Today 1024x768 ve mobil Today 390x844 için horizontal overflow görülmedi.
- 2026-05-27 Playwright sırasında sayfa kapanışı/navigasyon sırasında abort olan auth/chat fetch console logları görüldü; `pageerror` yoktu ve kullanıcı akışları başarısız olmadı.
- 2026-05-27 Today split layout revizyonu sonrası `npm.cmd run lint` ve `npm.cmd run build` başarılı.
- 2026-05-27 temiz `next start -p 3004` üzerinde auth'lu Playwright render QA geçti: 1440x1000 ve 1024x768 viewports içinde AI solda, gün özeti sağ üstte, görevler sağ altta konumlandı; 390x844 mobil smoke'ta stacked akışta horizontal overflow görülmedi.
- 2026-05-27 aynı QA'da prompt chip mesaj gönderme davranışı korundu ve 1024px'te prompt metinlerinin tek satırda sığdığı doğrulandı.

Kod değişikliği yapılan görevlerde varsayılan doğrulama:

```powershell
npm.cmd run lint
npm.cmd run build
```

Dokümantasyon-only görevlerde en azından:

```powershell
git diff --check
```

Supabase migration/RPC değişikliklerinde ek olarak:

- migration dosyası tekrar çalıştırılabilir mi kontrol et
- RLS ve grant davranışını doğrula
- RPC execute yetkilerini doğrula
- hosted Supabase ile local config'in gerçekten aynı olduğunu varsayma, gerekirse kontrol et

---

## Codex Çalışma Notları

- Kullanıcı Türkçe, kısa ve net cevap ister.
- Ürün anlatımı istenirse önce uygulamanın ne yaptığı anlatılmalı; dosya yapısı ikinci planda kalmalı.
- UI değişikliklerinde mevcut sakin lila-beyaz yön korunmalı.
- Kullanıcı "fazla yazı" derse yardımcı metin, açıklama kutusu ve pasif paneller agresif şekilde azaltılmalı.
- Kullanıcı doğrudan uygulama/commit/araç kullanımı isterse manuel talimat vermek yerine mevcut tool ve CLI'lar kullanılmalı.
- Çalışma ağacında kullanıcıya ait değişiklikler olabilir; ilgisiz değişiklikler geri alınmamalı.
## 14. Plan Sayfası

Header:

```txt
Plan
Gününü ve haftanı sakin şekilde düzenle.
```

Üst kontrol:
- Günlük active
- Haftalık inactive
- Bugün için sade plan öner

Timeline başlık:

```txt
Bugün · 22 Mayıs Perşembe
```

Timeline blokları:

```txt
08:00–10:00 Odak Zamanı
10:30–11:00 E-posta
11:30–12:30 Proje Çalışması
17:00–18:00 Spor
20:00–20:30 Kişisel Toparlanma
```

Sağ kartlar:

### Haftalık Özet

```txt
Toplam Blok: 18
Odak Süresi: 12s 30d
Tamamlanan: 12
Tamamlama: %67
```

### Sıradaki Blok

```txt
Odak Zamanı
08:00–10:00
Başla
```

### Boş Zaman Penceresi

```txt
12:30–14:00
15:30–16:30
Bu aralıkları planına ekleyebilirsin.
```

Alt weekly strip:

```txt
Pzt 19 May — 3 blok
Sal 20 May — 4 blok
Çar 21 May — 3 blok
Per 22 May — 4 blok active
Cum 23 May — 3 blok
Cmt 24 May — 2 blok
Paz 25 May — 2 blok
```

Bottom banner:

```txt
Planını hafif tutmak da ilerlemedir. 💜
Küçük adımlar, büyük dönüşümler getirir.
```

---

## 15. Streak Sayfası

Header:

```txt
Streak
Devamlılığını sakin ama güçlü şekilde koru.
```

Top hero:

```txt
12
Günlük Seri
Harika!
```

Son 14 Gün:
- Tamamlandı
- Kısmi
- Kaçırıldı

XP İlerlemesi:

```txt
Seviye 7
1.360 / 2.000 XP
Sonraki seviye: 8
640 XP kaldı
```

Sonraki Ödül:

```txt
Odak Ustası
15 gün üst üste planlarını tamamla.
3 / 15 gün
+250 XP
```

Alışkanlık Serilerin:

```txt
Sabah meditasyonu — 12 gün
2L su iç — 9 gün
30 dk egzersiz — 7 gün
Kitap okuma — 5 gün
```

Bottom banner:

```txt
Disiplin, motivasyonun bittiği yerde devam eder.
Küçük adımlar, büyük dönüşümler getirir.

Bugün için öneri:
Küçük bir adım atmak istiyorsan, 5 dakikalık bir planlama yap.
```

---

## 16. Raporlar Sayfası

Header:

```txt
Raporlar
Ritmini gör, kendini daha iyi tanı.
```

Top KPI:
- Haftalık Tamamlanma — 86%
- Ortalama Günlük Skor — 86/100
- Toplam XP — 4.250 XP

Bar chart:

```txt
Günlere Göre Tamamlanan Görevler

Pzt 12
Sal 15
Çar 19
Per 18
Cum 14
Cmt 11
Paz 9
```

En Verimli Günler:

```txt
Çarşamba — 19 görev
Perşembe — 18 görev
Salı — 15 görev
Cuma — 14 görev
Pazartesi — 12 görev
```

XP Kazanımı:

```txt
Pzt 650
Sal 980
Çar 1420
Per 1260
Cum 1100
Cmt 870
Paz 650
```

İçgörüler:
- Çarşamba en verimli günün.
- Sabah bloklarında tamamlanma oranı daha yüksek.
- Streak’in 12 güne ulaştı.
- Yoğun günlerden sonra daha kısa görevler daha iyi çalışıyor.

Grafikler için Recharts kullanılabilir.

---

## 17. Öneriler Sayfası

Header:

```txt
Öneriler
Bugününü hafifletmek için akıllı yönlendirmeler.
```

Featured recommendation:

```txt
Bugünkü planın biraz yoğun görünüyor.

Planındaki 1 görevi başka bir güne almanı öneriyoruz.
Böylece daha dengeli ve odaklı bir gün geçirebilirsin.

Görevleri gözden geçir
Neden öneriliyor?
```

Günün Özeti:
- İş Yükü — %78
- Enerji Seviyesi — %72
- Odak Dengesi — %64

Öneri kartları:

### Streak’ini Koru

```txt
7 günlük serin var! Devam ederek motivasyonunu katlayabilirsin.

Bugün en az 1 görevi tamamla
Küçük adımlar serini güçlendirir

Öneriyi uygula
```

### Sabah Saatlerini Kullan

```txt
Verilerin, sabah saatlerinde daha verimli olduğunu gösteriyor.

10:00’a kadar odak gerektiren işlere odaklan
Sabah blokları en iyi üretkenliğini getirir

Öneriyi uygula
```

### Spor Rutinini Planla

```txt
Düzenli hareket, odak ve enerji seviyeni yükseltir.

Haftada en az 3 kez spor planla
17:00–18:00 arası sana uygun görünüyor

Öneriyi uygula
```

Senden Öğrenilenler:
- Sabahları Daha Üretkensin
- Küçük Tamamlamalar Motive Ediyor
- Akşamları Odak Düşüyor
- Cuma Günleri Daha Başarılısın

---

## 18. Component Yapısı

Önerilen yapı:

```txt
components/
  layout/
    Sidebar.tsx
    Topbar.tsx
    DashboardLayout.tsx

  ui/
    Card.tsx
    Button.tsx
    Progress.tsx
    Badge.tsx
    Chip.tsx
    IconButton.tsx

  rank/
    RankLadder.tsx

  charts/
    WeeklyTasksChart.tsx
    XpLineChart.tsx

  dashboard/
    TodayHero.tsx
    NextBestActionCard.tsx
    TodayTasksCard.tsx
    AiInsightCard.tsx
    DailyFlowCard.tsx

  companion/
    CompanionHero.tsx
    ChatPanel.tsx
    MoodCard.tsx
    QuickHelpCard.tsx

  plan/
    DayTimeline.tsx
    WeeklyStrip.tsx
    WeeklySummaryCard.tsx

  streak/
    StreakHero.tsx
    StreakHistory.tsx
    XpProgressCard.tsx
    RewardCard.tsx
    HabitStreaksCard.tsx

  reports/
    KpiCard.tsx
    ProductiveDaysCard.tsx
    InsightsCard.tsx

  suggestions/
    FeaturedSuggestion.tsx
    DaySummaryCard.tsx
    SuggestionCard.tsx
    LearnedInsightsStrip.tsx
```

Mock data arrays kullanılmalı.

---

## 19. Teknik Stack

Kullanılacak stack:

```txt
Next.js
React
TypeScript
Tailwind CSS
lucide-react
recharts
clsx
tailwind-merge
```

Backend/auth runtime entegrasyonu şimdilik frontend akışına bağlanmadı.

Mock frontend korunur; Supabase tarafı yalnızca migration altyapısı olarak tutulur.

---

## 20. Kod Kalitesi Beklentisi

Codex şu kurallara uymalı:

- Component-based yapı
- TypeScript type/interface kullanımı
- Mock data ile map edilen kartlar
- Tekrarlı JSX azaltılmalı
- Tailwind classları düzenli olmalı
- Magic number/fixed-size azaltılmalı
- Responsive grid kullanılmalı
- Horizontal overflow olmamalı
- Tasarım %100 browser zoom’da çalışmalı
- UI light mode öncelikli olmalı

---

## 21. Özellikle Kaçınılacak Şeyler

- Her şeyi bold yapmak
- Çok büyük font kullanmak
- Fixed width layout
- Browser zoom’a güvenmek
- Aşırı yoğun dashboard
- Çok fazla chart/tablo
- Arcade oyun tarzı renk patlaması
- Enterprise admin panel hissi
- Checkerboard arka planlı asset kullanmak
- Gerçek olmayan transparan asset varsaymak
- CSS ile bozuk asseti düzeltmeye çalışmak

---

## 22. Önemli Not

Bu proje ilk aşamada yalnızca frontend mockup/prototip olabilir.

Ama tasarım ve component yapısı ileride şunları kaldırabilecek şekilde hazırlanmalı:

- Auth
- Supabase
- AI chat
- Task CRUD
- Habit tracking
- XP/rank calculation
- Streak calculation
- Weekly reports
- AI suggestions
- User preferences
- Dark mode, ileriki aşamada

İlk hedef:

> Görsellerdeki tasarımı %100 browser zoom’da düzgün çalışan, temiz component yapısına sahip, production’a yakın bir Next.js frontend olarak kurmak.

---

## 23. Supabase MVP Migration Kararı

Supabase entegrasyonu için ilk checkpoint sadece migration altyapısıdır. Frontend kodunda Supabase client, auth akışı veya API route bağlantısı henüz yoktur.

Migration dosyaları:

```txt
supabase/migrations/001_core_schema.sql
supabase/migrations/002_rls_policies.sql
supabase/migrations/003_seed_ranks.sql
supabase/migrations/004_bootstrap_user.sql
```

MVP'de kalan tablolar:

```txt
ranks
profiles
user_settings
goals
task_labels
tasks
task_label_links
habits
habit_logs
daily_checkins
daily_plans
daily_plan_blocks
streaks
xp_events
ai_threads
ai_messages
```

Şimdilik çıkarılan tablolar:

```txt
ai_memories
ai_suggestions
integrations
calendar_events_cache
audit_logs
```

RLS kararları:

- Kullanıcıya ait tablolarda temel kural `auth.uid() = user_id` mantığıdır.
- `profiles` için temel kural `auth.uid() = id` mantığıdır.
- `profiles_delete_own`, `user_settings_delete_own`, `streaks_delete_own` policy'leri açık değildir.
- `xp_events` client tarafında sadece okunabilir; insert/update/delete backend/RPC tarafında kalmalıdır.
- `ai_messages` client tarafında sadece okunabilir; mesaj yazma ileride Next.js API route veya server tarafından yapılmalıdır.
- Policy dosyası tekrar çalıştırılabilir olacak şekilde `drop policy if exists` kullanır.

Seed ve bootstrap:

- `003_seed_ranks.sql`, Rank 1-20 verisini `/assets/rank/rank-1.svg` ... `/assets/rank/rank-20.svg` ikon yollarıyla ekler.
- `004_bootstrap_user.sql`, authenticated kullanıcı için `bootstrap_user()` RPC'sini ekler.
- `bootstrap_user()` ilk girişte profile, user_settings, default Rank 1 ve temel streak kayıtlarını oluşturmak için tasarlanmıştır.

Ignore kararı:

- `.gitignore`, Supabase local state klasörlerini ve lokal env dosyalarını dışarıda bırakır.
- Migration dosyaları Git'e dahil edilmelidir.

---

## 24. Mobil Floating Nav

2026-05-28 durum notu:

- Figma `liOYlXvgTN2qORvUSkpZJZ` dosyasındaki `51:62` kapalı pill ve `51:61` açık bubble frame'leri dashboard mobil navigasyonuna uyarlandı.
- Uygulama tarafında `components/layout/Sidebar.tsx` içinde `MobileFloatingNav` eklendi.
- Floating nav yalnızca mobil/tablet genişliklerinde görünür; `lg` ve üzeri desktop genişliklerde `lg:hidden` ile gizlenir.
- Mobil üst header marka, rank ve çıkış aksiyonlarını korur; eski yatay mobil sayfa menüsü kaldırıldı.
- Figma'daki geçici asset URL'leri production koduna alınmadı; mevcut `lucide-react` ikonlarıyla aynı görsel dil kuruldu.
- `components/layout/DashboardShell.tsx` mobilde floating nav içeriği kapatmasın diye `pb-28` / `sm:pb-32` alt boşluk kullanır.
- 2026-05-28 kontrolünde `npm.cmd run lint` ve `npm.cmd run build` başarılı çalıştı.
- Local `next start -p 3000` üzerinde desktop viewport kontrolünde floating nav DOM'da vardı fakat `display:none` ile gizliydi; mobil viewport screenshot doğrulaması bu ortamda Playwright paketi olmadığı için tamamlanmadı.
- 2026-05-28 ek düzeltme: aktif route `Bugün` dışında olduğunda Today bubble pozisyonsuz kaldığı için floating menü dağılabiliyordu; tüm item'lara sabit key bazlı bubble pozisyonu verildi ve nav bir kademe büyütüldü. `npm.cmd run lint` ve `npm.cmd run build` tekrar başarılı çalıştı.
- 2026-05-28 ikinci düzeltme: key bazlı pozisyon da aktif sayfa değiştikçe görsel yayı bozduğu için bubble konumları item key'inden ayrıldı; aktif olmayan 4 item artık her zaman aynı 4 Figma slot'una sırayla yerleşir. `npm.cmd run lint` ve `npm.cmd run build` tekrar başarılı çalıştı.
- 2026-05-28 üçüncü düzeltme: 4'lü yay görsel olarak fazla ayrık kaldığı için floating nav slot container'ı `max-w-[304px]` ve `h-[178px]` olacak şekilde daraltıldı; alt slotlar `left/right-6`, üst slotlar `20%` offset kullanır.
- 2026-05-28 dördüncü düzeltme: bubble opacity tam yapıldı (`bg-[#111111]`, label `bg-black`, `text-white`), yay koordinatları sıkı yarım yay olacak şekilde `left/right 18px`, iç slotlar `82px`, üst `12px`, dış `76px` olarak yeniden ayarlandı. Açılış/kapanış animasyonu scale + blur + stagger ile yumuşatıldı.
- 2026-05-28 beşinci düzeltme: butonlar 292px container içinde birbirine girdiği için floating nav yeniden sayfa enine yayıldı (`w-[calc(100vw-16px)]`, `max-w-[360px]`); slotlar `left/right 0`, iç slotlar `23%`, dış slotlar `top-[82px]`, iç slotlar `top-[8px]` olarak çakışmayacak şekilde ayarlandı.
- 2026-05-28 altıncı düzeltme: floating nav hardcoded siyah yüzeylerden çıkarıldı; `app/globals.css` içinde `floating-nav-icon`, `floating-nav-label`, `floating-nav-active` class'ları eklendi. Aydınlık modda beyaz/lila yüzey + koyu yazı, karanlık modda eski siyah kontrast korunur. `npm.cmd run lint` ve `npm.cmd run build` başarılı çalıştı.
- 2026-05-29 geri alma: son denenen gösterişli keyframe/ripple animasyon katmanı iptal edildi; floating nav önceki sade scale + blur + stagger animasyonuna döndürüldü. Light/dark yüzey stilleri ve sayfa enine yayılan slot düzeni korunur.
