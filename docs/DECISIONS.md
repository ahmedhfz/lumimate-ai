# Kararlar

Bu dosya kalıcı ürün ve teknik kararları tutar. Güncel durum `CURRENT_STATUS.md`, canlı/env durumu `ENVIRONMENT_STATUS.md`, backlog alanları `FUTURE_PRODUCT_AREAS.md` içindedir.

## Ürün

- Kullanıcıya görünen canonical marka `LumiMate AI`, repository ve hosted project slug'ı `lumimate-ai` olarak kullanılır.
- 2026-10-30: Uygulama `app.lumimateai.com` alt alan adında çalışır; kök `lumimateai.com` şimdilik kalıcı `308` ile uygulamaya yönlenir (ileride tanıtım sayfası için ayrılır).
- `@lumimate/*` workspace package scope'u, `lumimate:*` browser storage anahtarları ve `lumimate://` mobile deep-link scheme'i geriye dönük uyumluluk için korunur.
- Today ana günlük akıştır.
- Mevcut app public demo değildir; dashboard auth gerektirir.
- MVP stabilitesi yeni feature sayısından önemlidir.
- Suggestions read-only insight üretir; otomatik değişiklik yapmaz.
- Streak ve Reports ağırlıklı olarak task completion/XP verisinden türetilir.
- 2026-10-22: Root `/` auth-first'tür: session yoksa `/login`, geçerli session varsa `/dashboard/today`. Eski placeholder landing kaldırıldı.
- 2026-10-22: Onboarding kayıttan sonra başlar: tanışma dashboard'da tam ekran katmanda açılır, sayfa tanıtımları her sayfaya ilk girişte gelir. Misafir onboarding'i ve signup öncesi deterministic preview kaldırıldı; `/onboarding` yalnız yönlendirir (oturumlu → `/dashboard/today`, oturumsuz → `/signup`). Onboarding'de LLM çağrısı yoktur.
- İlk görev otomatik oluşturulmaz; Bugün tanıtımındaki ana zorlanma cevabından öneri üretilir ve Bugün ekranında kullanıcı onaylı CTA ile mevcut task create akışı kullanılır.
- Habit, goal, daily planning, finance, health, subscription, partner rewards ve native mobile gelecek alanlarıdır; otomatik scope'a alınmaz. İstisna: beslenme takibi.
- 2026-11-11: Tekrarlayan görevler kapsama alındı ("her sabah yürüyüş", "her pazartesi rapor"). İlk sürümde tekrar türleri: her gün, hafta içi, haftanın seçilen günleri, her ay aynı gün; bitiş tarihi isteğe bağlıdır. Kaçan tekrar birikmez: yapılmayan gün kaçmış sayılır, sıradaki gününde yenisi gelir; geçmiş günler için sonradan örnek üretilmez. Kullanılmayan `habits`/`habit_logs` tabloları bunun için kullanılmadı (analitiği beslemezler).
- 2026-10-19: AI destekli beslenme (kalori) takibi sahip ve partneri için kapsama alındı (`NUTRITION_PLAN.md`). Bu sağlık verisidir: satırlar yalnız sahibine RLS ile okunur, yazmalar kontrollü RPC'lerle yapılır, başka kullanıcıyla paylaşılmaz. 2026-10-30: Proje kişisel kullanımda olduğu için erişim iki hesapla kısıtlanmaz ve KVKK açık rıza/aydınlatma metni şimdilik eklenmez (iki başka hesapta beslenme profili var); ürün dışa açılırsa yeniden ele alınır. Diğer health entegrasyonları (giyilebilir cihaz, sağlık uygulaması senkronu vb.) kapsam dışıdır.

## UX/UI

- Light-first, sakin, premium ve soft lilac/purple yön korunur.
- 2026-10-22: Kullanıcı açıkça tam yeniden tasarım istedi. Web arayüzü Claude Design "Premium Liquid Glass" prototipine göre baştan tasarlandı; tasarım sistemi `DESIGN_SYSTEM.md` içindedir. Supabase şeması, RPC'ler ve API route'ları değişmedi; yeni veri ihtiyacı mevcut yüzeylerle (auth `user_metadata`, `user_preferences`) karşılandı.
- 2026-10-22 bilgi mimarisi: 5 hedef vardır: Bugün, Plan, Asistan, Beslenme, İlerleme.
  - Ayarlar mobilde avatardan, web'de profil satırından açılır. Gün Akışı ayrı hedef değil, Bugün'ün alt görünümüdür.
  - Mobilde (<1024) gooey alt nav, web'de (≥1024) cam kenar çubuğu ve ⌘K komut paleti kullanılır. Bu karar eski desktop sidebar + mobil floating (yay) menü kararının yerine geçti.
- 2026-10-22: AI sohbeti Bugün'den Asistan sekmesine (`/dashboard/companion`) taşındı. `/dashboard/companion` artık yönlendirme değil, sohbet ekranıdır; Bugün sohbet kartı taşımaz.
- 2026-10-22: `/dashboard/progress` yeni İlerleme ekranıdır: seri, rank/XP, son 7 gün, içgörüler ve bellek tek akıştadır. `/dashboard/streak`, `/dashboard/reports` ve `/dashboard/suggestions` buraya yönlenir; eski bağlantılar kırılmasın diye URL'ler korunur.
- 2026-10-22: Tanışma (karşılama → cinsiyet → doğum günü) kayıttan sonra dashboard'da tam ekran açılır.
  - Cinsiyet, doğum günü ve tanıtım durumu Supabase auth `user_metadata`'da (`sex`, `birth_date`, `intro_state`) tutulur; şema değişikliği yapılmadı.
  - Sayfa tanıtımlarının cevapları `user_preferences`'a yazılır.
  - Doğum günü kartı bu tarihten okunur; tanışma kutlamadan bahsetmez.
- 2026-10-22: Bellek için aç/kapa anahtarı yoktur; backend'de böyle bir ayar olmadığı için işlevsiz kontrol konmadı. Lumi yalnız açık "Bunu hatırla" komutuyla kaydeder (Explicit Memory v1).
- 2026-10-22: Öğün ekleme yöntemleri Yaz, Sesle söyle, Etiket fotoğrafı ve Kayıtlı öğünler'dir (2026-10-29'da yerini aşağıdaki karar aldı).
  - Sesle söyle tarayıcının Web Speech API'siyle metne çevirir; tarayıcı desteklemiyorsa gizlenir.
- 2026-10-29: Öğün ekleme tek kutuda yaz, ara, söyle ve tam ekran kamerada tabak fotoğrafı, barkod ve etiket olarak yeniden yazıldı (`NUTRITION_PLAN.md` "Arayüz").
  - Besin değerleri uygulamaya gömülü USDA FoodData Central referansından gramla hesaplanır; AI kalemi ayırır ve gramı tahmin eder. TürKomp API ya da toplu indirme sunmadığı için kullanılmadı.
  - Barkod sunucu üzerinden Open Food Facts'te (ücretsiz, anahtarsız) aranır; bulunamazsa etiket okunur ve ürün barkoduyla kütüphaneye yazılır.
  - "Düzeltmeyi kütüphaneme kaydet" sadeleştirmede kaldırıldı; kütüphaneye yalnız barkodlu ürünler yazılır.
  - Kamera izni `Permissions-Policy: camera=(self)` ile açıldı. Ses için ücretli STT yok; iPhone'da klavye diktesi kullanılır. Ayrıştırma modeli Opus'ta kalır.
- 2026-10-30: Öğün ve tabak ayrıştırması kullanıcının son 90 günlük kayıtlarından kişisel porsiyon alır (tartılmış tabaklarla ölçümde gram hatası ~%21 → ~%15).
- Backend'i olmayan kontrol gösterilmez (hesabı sil, verilerimi indir dahil) ve demo veri üretilmez.
- Responsive davranış `DESIGN_SYSTEM.md` "Responsive sözleşmesi"ne uyar: 1024 kabuğu telefon ve web düzeni arasında değiştirir, 768 sayfa içi tablet düzenlerini açar, dokunma hedefi ≥44 px'tir.
- 2026-10-22: Tema ve erişilebilirlik ayarları (`data-appearance`, `data-density`, şeffaflığı azalt, hareketi azalt) dashboard ve auth sayfalarında uygulanır ve ilk boyamadan önce yazılır. Eski "public/auth sayfaları light kalır" kararının yerine geçti; `/` ve `/onboarding` yalnız yönlendirir. Görünüm ayarları tarayıcıda (`localStorage`) kalır.
- Business logic, AI veya backend işlerinde ilgisiz UI polish yapılmaz.
- Büyük redesign açıkça istenmedikçe başlatılmaz. 2026-10 liquid glass redesign'ı kullanıcı açıkça istediği için yapıldı.
- Rank görsel asset kullanmaz (CSS rozet, "Rank N"); eski rank SVG seti gereksinimi kalktı.
- 2026-10-30: Polish (redesign değil). Kullanıcı daha premium ve sade görünüm istedi:
  - Font Inter kalır; büyük puntoda opsz ekseniyle display kesimi kullanılır (Geist ve serif başlık seçenekleri reddedildi).
  - Tek punto skalası ve 400/500/600 ağırlık geldi.
  - Metin belirgin biçimde sadeleşti. Büyük harfli etiketler kalktı. Masaüstü kenar çubuğundaki "Lumi önerisi" kartı kalktı. Öğün satırlarındaki harf rozetleri kalktı. Yüzde ve boş değer gösterimi sakinleşti.
  - Kurallar `DESIGN_SYSTEM.md` > Token'lar, Tipografi ve İkonlar.
- 2026-11-10: Görsel yenileme ("Sakin Cam"; bilgi mimarisi, davranış ve veri değişmedi). Kullanıcı arayüzün "slop görünmeyen, güzel" bir hâle gelmesini istedi; lila ve cam teması kaldı.
  - Karar: sade cam (yüksek opaklık, ince kenar, küçük gölge) ve "cam kap + sıvı" imza dili: bir değer, cam bir kabın içindeki sıvı seviyesidir. Dil önce Beslenme ekranında gösterilip onaylandı, sonra onboarding dahil bütün ekranlara yayıldı.
  - Geri alınan: zemini sakinleştirmek (çok renkli aurora yerine üç soluk ışık). Kullanıcı eski/yeni karşılaştırmasında zemini "çok sade" buldu ("eskide arkadan renkler geliyor"); renkli aurora lekeleri eski hâline döndü.
  - Kalori halkasının yeşilden maviye geçen sıvısı tek renge (Beslenme yeşili) indirildi: mavi karbonhidratın rengidir; kullanıcı geçişi palete göre anlamsız buldu.
  - Reddedilen ilk yaklaşım: her şeyi sadeleştirmek (düz liste, düz çubuk, her şey beyaz kartta, serif başlık, Bugün küresini düzleştirmek). Kullanıcı sonucu dümdüz ve yaratıcılıktan yoksun buldu; her şeyin kartta durması "slop" görünüyordu.
  - Kalıcı ilkeler: tipografi değişmez; imza görseller (küre, alev, Lumi küresi, Gün Akışı dalgası) korunur; her şey karta konmaz; büyük görsel değişiklik önce tek ekranda onaylanır; tasarım önce telefonda (≈390 px) yapılır ve doğrulanır; zemin soldurulmaz; bir kabın sıvısı tek renk ailesindendir ve renk anlam taşır.
  - Web kabuğunda cam kenar çubuğu, zeminle bütünleşen kenar rayına dönüştü ve "Ara" raya taşındı (2026-10-22 bilgi mimarisi kaydındaki "cam kenar çubuğu"nun yerine geçer).
  - Kurallar `DESIGN_SYSTEM.md` > Redesign Policy ve Cam Kap + Sıvı.
- 2026-11-14: Seri rengi mor (görev rengi). Seri görevlerden hesaplanır; alev zaten mordu, ama kandilin sıvısı, boncuklar, bugünün halkası ve Bugün'deki seri ikonu turuncuydu. Kullanıcı alevi mor bıraktı, serinin geri kalanı da mora çekildi; turuncu yağın (beslenme) rengi olarak kaldı. Seri kırıkken alev CSS ile soldurulmaz, aynı kaidede sönük bir köz görseli gösterilir (`DESIGN_SYSTEM.md` > Raster Görseller).

## Auth

- Supabase Auth kullanılır.
- Email/password ve Google OAuth desteklenir.
- Dashboard protection server-side yapılır.
- Geçerli session varsa root/login tekrar login istemeden `/dashboard/today` akışına gider (login'de güvenli `next` varsa oraya).
- 2026-11-11: Oturumsuz dashboard isteği girişe istenen adresle gider (`/login?next=`); e-posta/şifre ve Google girişinden sonra oraya dönülür (kısayol ve paylaşım hedefi kaybolmasın). Yalnız aynı origin'deki güvenli yollar kabul edilir (`ARCHITECTURE.md` > Auth). Kayıt ve e-posta doğrulama hedefi taşımaz.
- 2026-11-11: Google Takvim bağlantısı girişteki Google OAuth client'ını ve Supabase `provider_token`'ını kullanmaz; ayrı GCP projesinde ayrı client'tır (AI > Google Takvim kararı). Takvim işi Supabase Auth'un Google provider ayarlarına dokunmaz.
- Ayrı `Beni hatırla` checkbox'ı kullanılmaz; session persistence Supabase Auth/cookie akışına bırakılır.
- Raw provider error mesajları kullanıcıya direkt gösterilmez; güvenli Türkçe mesajlara map edilir.
- SMTP/OAuth ayarları repo kodundan yorumlanmaz; Supabase Dashboard ve canlı smoke ile doğrulanır.
- Leaked password protection public beta'da aktif değildir çünkü bu kod/migration ile çözülecek bir repo ayarı değildir. Mevcut public beta kapsamında accepted external platform limitation olarak bilinçli kabul edildi.
- Mobile M8 auth doğrudan Supabase React Native client ile çalışır; yalnızca `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` kullanılır.
- Mobile M8 session persistence için AsyncStorage kullanılır. Bu public beta / M8 için kabul edilen pratik çözümdür; production öncesi SecureStore / Keychain / Keystore tabanlı daha güvenli storage adapter ayrıca audit edilmelidir.
- Mobile M8 deep link scheme hazırlığı `lumimate` olarak yapılır; production OAuth/reset öncesi universal link / app link değerlendirmesi gerekir.

## Database / Supabase

- Supabase görünen proje adı marka ile hizalanabilir; kalıcı project ref, API URL'leri, key'ler ve migration history isim değişikliği için yenilenmez.
- Supabase Postgres ve RLS kullanılır.
- User-owned tablolarda ownership policy gerekir.
- Task/progress etkileyen mutation'lar RPC/service sınırında kalır.
- `tasks` için authenticated direct insert/update/delete açık tutulmaz.
- Web/mobile task create/update/archive/restore/complete/uncomplete akışları direct table mutation değil kontrollü task RPC'leriyle yapılır; kullanıcı silme deneyimi fiziksel delete yerine aynı-ID archive/restore kullanır.
- Profile progress alanları system-owned kabul edilir.
- Privileged RPC internals public execution surface dışında tutulur; public wrapper'lar kontrollü olmalıdır.
- Aynı kullanıcıya ait XP/rank/streak etkileyen bütün task mutation'ları aynı transaction advisory lock'unu alır; progress yalnız `xp_events` ve tamamlanmış task source-of-truth'undan yeniden hesaplanır.
- Task listeleri sınırsız snapshot olarak çekilmez: date-range sorguları en fazla 63 gün, sayfalar en fazla 500 kayıttır; tarihsel gezinme cursor ile yapılır. Reports/Streak client-side global listeden değil bounded aggregate RPC'den beslenir.
- Data read sonucu `ready`, `incomplete` veya `error`; mutation sonucu `ok` veya `error` olarak typed taşınır. DB başarısı gelmeden success toast/close davranışı üretilmez.
- Task category/priority/status/color ve İstanbul tarih kontratı `@lumimate/shared` içindedir. Sadece exact legacy `Is`, canonical `İş` değerine çevrilir; kullanıcı tanımlı diğer kategoriler korunur.
- Mobile auth state'i yalnız Supabase auth event'leriyle uygulanır; aynı kullanıcı bootstrap çağrıları tek promise üzerinde birleştirilir ve session epoch guard stale async sonucu engeller. Bootstrap edilmiş kullanıcının token refresh event'leri signed-in ekranı bootstrapping'e düşürmez.
- Task/analytics RPC'leri için eski şema fallback'i tutulmaz. Geriye uyumlu forward migration'lar app deploy'undan önce hosted ortama uygulanır; böylece yeni kod eksik RPC ile karşılaşmaz. Kullanıcı sayısı küçük olduğu için eski kodun kısa geçiş penceresi, kalıcı ve test edilmeyen fallback yoluna tercih edilir.
- Hosted DB state'i local migration dosyalarıyla aynı varsayılmaz.
- Eski migration history rewrite edilmez; yeni değişiklik için yeni migration tercih edilir.
- Hosted/local legacy baseline farkı yeni ortam bootstrap edilmeden önce ayrıca doğrulanır.
- Eski misafir onboarding taslağının canonical write path'i `complete_onboarding` RPC'dir; web API route yalnızca authenticated adapter olarak kalır. 2026-10-22'den beri yalnız cihazda kalmış eski taslaklar için çağrılır.
- 2026-10-22: Yeni tanışma ve sayfa tanıtımları AI tercihlerini `update_user_preferences` (PATCH `/api/user-preferences`) ile, kişisel bilgileri ve tanıtım durumunu auth `user_metadata` ile yazar. Beslenme hedefleri `upsert_nutrition_profile` ve `upsert_weight_log` ile yazılır. Profilden cinsiyet/doğum günü düzenlemesi meta veriyi ve varsa beslenme profilini birlikte günceller.
- `user_metadata` kullanıcı tarafından yazılabilir; yalnız arayüz durumu ve tercih içindir, yetki veya güvenlik kararında kullanılmaz.
- Beslenme tablolarında (`nutrition_profiles`, `foods`, `meal_entries`, `weight_logs`, `water_logs`) authenticated yalnız kendi satırlarını select edebilir; insert/update/delete yalnız `app_private` security definer RPC'leri ve public security invoker wrapper'ları üzerinden yapılır. Onay kartındaki kalemler `add_meal_entries` ile tek transaction'da yazılır; bir kalem geçersizse hiçbiri yazılmaz.
- `user_preferences`, `onboarding_responses` ve `product_events` user-owned RLS ile korunur; anon erişim açılmaz.
- Eski misafir onboarding taslağı (`lumimate:onboarding-draft:v1`, localStorage + TTL) artık yazılmaz. Dashboard'da geçerli bir taslak bulunursa geriye uyum için bir kez gönderilir.
- `product_events`, `ai_logs` yerine geçmez ve raw answers/prompt/message/PII saklamaz.
- 2026-11-11 tekrarlayan görev modeli (`20261111120000_add_recurring_tasks`):
  - Kural `task_recurrences`'ta, örnekler gerçek `tasks` satırı olarak önceden üretilir. Seri, XP, analitik, Plan/Gün Akışı, AI bağlamı ve mobil değişmeden çalışır; geri alması kolaydır. Örneği istemcide sanal üretmek (her okumada hesaplamak) analitik ve mobil için ayrı yol gerektirdiğinden seçilmedi.
  - Kural yerel saat + saat dilimi (`timezone`, şimdilik hep `Europe/Istanbul`) olarak saklanır; UTC'ye çevirme örnek üretilirken yapılır.
  - `(recurrence_id, occurrence_date)` tekildir: üretim idempotenttir; arşivlenen (silinen) ya da başka güne ertelenen örnek o gün için yeniden üretilmez.
  - Üretim yalnız bugünden ileriye ve en fazla bugün + 92 güne kadardır. `ensure_recurring_tasks` aralığı en fazla 63 gündür (liste RPC'siyle aynı). Sunucu üreticisi `app_private.generate_recurring_tasks_for_all_users(p_days_ahead)` bildirimler için ileride pg_cron'la bağlanacak; API rolleri çalıştıramaz.
  - Ayda olmayan gün (29–31) o ayın son gününe düşer (31 → 30 Nisan, 28/29 Şubat).
  - "Dokunulmamış" örnek ayrı bir bayrakla tutulmaz; açık (todo), ertelenmemiş ve başlık, açıklama, öncelik, saatler ve etiketi kuralın şablonundan üretilen değerle aynı olan örnektir. Böylece mevcut görev RPC'leri (mobilin de kullandığı imzalar) hiç değişmedi; elle düzenleyip eski hâline döndürülen örnek yeniden dokunulmamış sayılır.
  - Tek örneği düzenlemek, ertelemek, tamamlamak ya da silmek yalnız o satırı etkiler. Kuralı düzenlemek bugünden itibaren dokunulmamış örnekleri yeni şablona çeker; yeni kurala uymayan dokunulmamış örnekleri yarından itibaren kaldırır (bugünün görevi silinmez). Tekrarı durdurmak yarından itibaren dokunulmamış örnekleri kaldırır; geçmiş, bugün, tamamlanan ve elle değiştirilen örnekler kalır. Durmuş kural düzenlenmez.
  - Yeni tekrarlı görevin başlangıcı bugünden önceyse bugüne çekilir; hiç örnek üretmeyen kural (bitiş ilk günden önce) reddedilir.
  - `list_tasks_in_date_range` tekrar özetini döner. Parametreleri aynı kaldı (overload yok); dönüş kolonları sona eklendiği için fonksiyon drop + create ile yeniden oluşturuldu, eski istemciler ek alanları yok sayar.
  - Kaçan tekrar birikmesin diye Bugün'deki toplu "Yarına taşı" ve "Bugünü sadeleştir" önerisi tekrarlayan görevi taşımaz; tek örnek detaydan yine ertelenebilir.
- 2026-11-11 çevrimdışı yazmaların idempotent yolları (`20261111150000_add_idempotent_offline_writes`):
  - Yeni adlı RPC'ler `create_task_with_id` ve `add_water_log_with_id` satırın birincil anahtarını istemcinin ürettiği UUID olarak alır. Aynı kullanıcı aynı kimlikle yeniden çağırırsa hiçbir şey değişmez ve mevcut kayıt döner (cevabı kaybolan istek ikinci kayıt üretmez; arşivlenmiş görev de geri gelmez). Kimlik başka kullanıcının satırındaysa `23505` ile reddedilir, o satır okunmaz ve değişmez.
  - Ayrı bir `client_request_id` kolonu yerine birincil anahtar seçildi: istemci kaydın gerçek kimliğini baştan bilir, kuyruktaki bağlı yazmalar (eklenen görevi tamamlamak) ve ekrandaki liste anahtarı eşleme tutmadan aynı kimliği kullanır; sayfa kapanıp açılınca kaybolacak geçici kimlik eşlemesi yoktur. Bedeli: var olan bir kimliğin başka kullanıcıya ait olduğu çakışma hatasından anlaşılabilir; UUID tahmin edilemediği için kabul edildi.
  - Mevcut `create_task_with_label` ve `add_water_log` imzaları ve gövdeleri değişmedi (mobil ve AI araçları kullanıyor); overload da eklenmedi. Tekrarlı görev oluşturma kuyruğa alınmadı (ilk örneği ve sonrakileri sunucu üretir), çevrimdışıyken internet ister.
- 2026-11-11 asistan eylemleri ve takvim bağlantısı (`20261111160000_create_ai_tool_calls`, `20261111160100_add_google_calendar_connections`):
  - `ai_tool_calls` log değil sohbet verisidir: sohbet ya da kullanıcı mesajı silinince satır da gider. Kullanıcı `ai_messages`'a Data API'den yazabildiği için eylem durumunun doğruluk kaynağı bu tablodur; authenticated yalnız select eder, yazmalar `app_private` RPC'leri ve durum makinesiyle yapılır. Ham `args`/`undo` tembel temizlenir (ayrı zamanlanmış iş yok).
  - Takvim bağlantısı `app_private.google_calendar_connections`'tadır: Data API rollerine kapalı, yalnız oturum sahibinin kendi satırına dokunan security definer RPC'ler (`20261019120000` deseni).
  - Yeni araç migration istemez (`tool_name` enum değil).
- 2026-11-13 hava durumu şehri (`20261113100000_add_weather_locations`): mevcut tercih tabloları uymadığı için (`user_preferences` yalnız tanışma cevapları, `user_settings`'e yazma kapalı) ayrı, kullanıcı başına tek satırlı `public.weather_locations`. authenticated yalnız kendi satırını select eder; yazma `save_weather_location` / `delete_weather_location` RPC'leriyle. Sunucu kaydetmeden önce yeri Open-Meteo'dan kimlikle yeniden çözer.

## AI

- Provider Anthropic Claude API'dir; 2026-10'da Gemini'den taşındı çünkü planlanan kalori takibi de Claude structured output kullanacak ve tek sağlayıcı tercih edildi. Resmi `@anthropic-ai/sdk` ile server-side API route üzerinden çağrılır.
- `ANTHROPIC_API_KEY` yalnız server-side kalır. Chat modeli `ANTHROPIC_MODEL` env'inden okunur. 2026-10-19 kararı: kısa sohbet için Opus gereksiz, varsayılan `claude-sonnet-5-5`. 2026-11-11: varsayılan `claude-haiku-5-5` oldu (env ile değiştirilebilir). Öğün, tabak fotoğrafı ve etiket ayrıştırma ayrı route'ta (`/api/nutrition/parse`) doğruluk için `ANTHROPIC_NUTRITION_MODEL` env'ini, boşsa `claude-opus-5-5` modelini kullanır. Model değişikliği kod değişikliği gerektirmez.
- Sohbet isteği thinking `adaptive` (açıkça yazılır), `output_config.effort: "low"` ve 16000 `max_tokens` ile çalışır; sampling parametreleri gönderilmez, cevap uzunluğunu system prompt sınırlar. Thinking ve effort tur içinde sabittir (araç döngüsünde önbellek ve düşünme blokları korunsun). SDK isteği serverless süre sınırına sığması için 60 sn timeout ve 1 retry ile sınırlanır.
- `ANTHROPIC_MODEL`, `output_config.effort` destekleyen güncel nesil bir model olmalıdır (varsayılan Haiku 5.5; Sonnet 5.5 ve Opus 5.5 de uyumludur). Effort desteklemeyen eski modeller (ör. Haiku 4.5) her istekte 400 döner.
- Safety classifier reddi için server-side fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`) destekleyen modellerde açıktır. Haiku ailesine bu alanlar hiç gönderilmez: Haiku 5.5'te fallback yoktur (`"default"` etkisiz, liste biçimi 400). Nihai `refusal` ve `max_tokens` cevapları kullanıcıya güvenli Türkçe hata olarak döner ve `provider_error` loglanır.
- AI chat auth gerektirir.
- AI task/plan mutate etmez ve mutate ettiğini iddia etmez (2026-11-11'de yerini aşağıdaki araç çağırma kararları aldı; yapmadığı işi yaptım demez kuralı sürer).
- Explicit Memory v1 yalnızca açık hatırla/unut komutlarıyla çalışır.
- Onboarding cevapları memory değil preference olarak ele alınır; `user_memories` onboarding için kullanılmaz.
- AI context `user_preferences` alanını compact label context olarak okuyabilir; raw onboarding answers, preview veya draft id AI prompt'una gitmez.
- Memory user-owned/RLS korumalıdır ve soft delete kullanır.
- `ai_logs` raw prompt, raw context, raw user message veya raw memory content tutmaz.
- AI endpoint limitsiz bırakılmaz:
  - `user`: 5/gün
  - `tester`: 20/gün
  - `admin`: 100/gün
- Sahip hesaplar (sahip ve partneri) ve E2E test hesabı (2026-10-30, AI uçtan uca testleri için) kullanıcı bazlı override ile 1000/gün alır. Override rol limitinin yerine geçer ve `app_private.ai_usage_overrides` içinde yalnız admin SQL ile yönetilir; kullanıcı ID'leri migration'a veya repoya yazılmaz. Kullanıcı override okuyamaz, yazamaz ve kendi limitini yükseltemez.
- Günlük limit server-side RPC ile uygulanır; frontend role bilgisine güvenilmez.
- Explicit memory komutları AI sağlayıcısına gitmediği için günlük AI kotası tüketmez.
- Normal chat için günlük limit provider çağrısından önce uygulanır; consume sonrası provider veya persistence hatasında kullanım sayacı geri alınmaz. Public beta için basit ve güvenli karar budur.
- `refund_ai_daily_usage` authenticated kullanıcıya açık değildir; kullanıcı tarafından direkt RPC ile quota düşürülemez.
- AI chat history tabloları user-owned RLS ile korunur. `ai_messages.role` DB tarafında `user` ve `assistant` ile sınırlıdır. Mevcut SSR route authenticated Supabase client ile yazdığı için DB direct insert ile route insert'i aynı rolde görünür; bu nedenle `assistant` metadata sahteleme riski cost doğurmaz ama history/observability kirliliği olarak accepted limitation kabul edilir.
- Explicit memory aktif kayıt limiti kullanıcı başına 50'dir; soft-delete edilmiş kayıtlar limite dahil değildir.
- Tool calling production-ready değildir; kullanıcı onayı, backend validation, RLS ve ownership kontrolü olmadan data mutation yapılmaz (2026-11-11'de yerini aşağıdaki kararlar aldı; backend validation, RLS ve ownership kuralı sürer).
- 2026-11-11 asistan araç çağırma (kullanıcı kararları; işleyiş `AI_TOOL_CALLING_PLAN.md`):
  - Asistan araçlarla görev, beslenme ve Google Takvim verisini okur ve değiştirir. Küçük işler (görev ekle/tamamla/düzenle; su, öğün, kilo kaydı; öğün düzeltme) doğrudan uygulanır ve geri alınabilir. Silme, toplu taşıma ve takvime her yazma onay kartı ister. Onay kartı 30 dakika geçerli, geri al 24 saat açıktır.
  - Onaydan sonra çalışan şey kartta gösterilenin aynısıdır (saklanan args); model araya girmez. Onay, ret ve geri al günlük AI hakkı harcamaz ve sohbet modelini çağırmaz.
  - Öğün değerlerini sohbet modeli tahmin etmez: asistan aracı mevcut öğün hesaplayıcısını çağırır, ek günlük hak düşülmez.
  - Model gerçek kimlik görmez; kayıtlar tur içi takma adlarla anılır.
  - Takvim metni güvenilmeyen harici içeriktir: temizlenmiş ve işaretli olarak modele gider; okunduğu turda ve okunduğu cevap sohbet geçmişi penceresinde (son 10 mesaj) kaldıkça bütün yazmalar onaya düşer. İşaret zincirlenmez (kalıcı zincir istenmedi): cevap pencereden çıkınca küçük işler yeniden doğrudan yapılır.
  - Kendi araçlarımız yazıldı; hazır entegrasyon katmanı ya da yeni bağımlılık eklenmedi.
  - Hedef ve alışkanlık araçları yok (yazma RPC'leri yok). Tekrar kuralı kuran araç ve Notion/Todoist sonraki adımdır (WhatsApp taslağı 2026-11-13'te eklendi, aşağıda). Yürütücü zamanlanmış kaynaktan çağrılmaya hazırdır (o kaynakta her yazma onaya düşer) ama bağlanmadı.
- 2026-11-13 WhatsApp taslağı (işleyiş `AI_TOOL_CALLING_PLAN.md` > WhatsApp taslağı):
  - Gerçek WhatsApp API'si kullanılmaz (ücretli, kişisel numarayla olmaz). Lumi metni hazırlar; kart metnin tamamını ve alıcıyı gösterir, "WhatsApp'ta aç" `wa.me` bağlantısını açar. Gönderen her zaman kullanıcıdır; Lumi "gönderdim" demez.
  - Taslak onay kartına düşmez (kirli turda da): sunucuda yan etkisi yok, bağlantıyı açıp WhatsApp'ta göndermek zaten onaydır. Kirli turda kart "metni ve alıcıyı kontrol et" uyarısı taşır.
  - Numara yalnız kullanıcının bu turda modele giden kendi mesajlarından alınabilir (normalleştirilmiş eşleşme); aksi halde düşer ve WhatsApp kişi seçicisi açılır. Kişi rehberi ve numara saklama yok.
  - URL tarayıcıda kurulur; sunucuda yönlendirme yok. Metin ve numara kartın kendi kaydında (`ai_tool_calls`, RLS'li) durur; log ve Sentry'ye girmez.
- 2026-11-11 Google Takvim (ayrıntı `GOOGLE_CALENDAR_INTEGRATION.md`):
  - Kullanıcının Google'da görünen bütün takvimleri okunur; yazma her zaman onaylıdır. Davetli eklenmez, yazmalar `sendUpdates=none` ile gider. Kullanıcının düzenleyebildiği katılımcılı etkinlik onayla değiştirilebilir ve silinebilir. Basit tekrar oluşturulabilir. Silme, tekrarlı oluşturma ve not değişikliği geri alınamaz. Eşitleme/webhook yoktur: takvim istenince okunur.
  - Bağlantı ayrı bir GCP projesindeki ayrı OAuth client'ıyla kurulur; giriş client'ına ve Supabase `provider_token` yoluna dokunulmaz. Neden: Google'ın iptal uç noktası projedeki bütün izinleri düşürür; aynı projede takvimi kesmek girişi de bozabilirdi.
  - Kişisel kullanım (100 kullanıcıdan az) olduğu için Google doğrulaması yapılmaz; yayın durumu "In production" olmalıdır ("Testing"de refresh token 7 günde düşer).
  - Refresh token uygulamada AES-256-GCM ile şifrelenir (kullanıcıya bağlı AAD) ve `app_private` tablosunda tutulur; service-role ve Supabase Vault kullanılmaz; access token saklanmaz.
- 2026-11-13 hava durumu (ayrıntı `WEATHER_INTEGRATION.md`):
  - Kaynak Open-Meteo'nun ücretsiz, ticari olmayan API'sidir (anahtarsız, kişisel ve reklamsız kullanım). Uygulama ücretli ya da reklamlı olursa ticari plan gerekir.
  - Cihaz konumu alınmaz: şehir Ayarlar'da seçilir ve şehir düzeyinde (2 ondalık koordinat) `weather_locations`'ta tutulur; model başka bir yer söylerse o an aranır.
  - `get_weather` turu kirletmez: sonuç yalnız sayılar, bizim Türkçe metinlerimiz ve sıkı temizlenmiş kısa yer adından kurulur; hava okuması sonrası küçük yazmalar doğrudan kalır. Kalan risk (kurala uyan kısa bir yer adının talimat gibi okunması) kabul edildi.

## Teknik

- Framework Next.js olarak kalır.
- Production ve CI runtime Node.js 24 LTS hattında kalır; repo `.nvmrc` ile exact patch, `engines.node` ile major sürümü pinler.
- npm ve `package-lock.json` kullanılır.
- npm `11.12.1` package-manager pini korunur.
- Repo npm workspaces + Turborepo monorepo yapısını kullanır.
- Web TypeScript `strict: true` çalışır; root ve TypeScript workspace'leri açık `typecheck` script'i sunar.
- PR CI production credential gerektirmez ve gerçek LLM/hosted data write çalıştırmaz. Authenticated/LLM smoke ayrı manual/scheduled release workflow'unda çalışır; credential eksikliği skip değil açık failure'dır.
- E2E Turbo cache kapalıdır; release kanıtı cache replay'e dayanmaz.
- CSP preview ve development deploylarında report-only doğrulanır. Production deployunda enforce edilir; Supabase, Sentry ve gerekli asset origin'leri explicit allowlist'tedir.
- Mevcut web app `apps/web` altında kalır.
- Mobile app Expo React Native olarak `apps/mobile` altında bootstrap edilir.
- Mobile bootstrap auth, gerçek API entegrasyonu, Supabase değişikliği veya UI redesign içermez.
- Uzun vadede native mobile istenebilir; bu yüzden business logic UI'dan ayrı tutulur.
- Web uygulaması PWA olarak kurulabilir: Android'de Chrome (WebAPK), iOS'ta Safari "Ana Ekrana Ekle". Kurulabilirlik yalnız manifest, ikonlar ve iOS meta'larıyla sağlanır.
- Service worker'da sayfa/asset önbelleği başta bilinçli olarak eklenmedi: önbellekleyen service worker auth'lu içeriğin önbelleğe alınması ve deploy sonrası bayat asset riski getirir. 2026-11-11'de bu risklerin önlemleriyle eklendi (aşağıda çevrimdışı kabuk kararı). Veri yine uygulama katmanındadır (IndexedDB okuma önbelleği ve kalıcı yazma kuyruğu; aşağıdaki çevrimdışı veri katmanı kararı).
- 2026-11-11: Hatırlatma bildirimleri için service worker eklendi. Next'in yerleşik derleme yolu kullanılır (`/_next/static/service-worker/sw.js`, `Service-Worker-Allowed: /`). İlk sürümde worker yalnız `push` ve `notificationclick` işliyordu; aynı gün çevrimdışı kabuk ve paylaş menüsü eklendi (aşağıda). Kapatma yolu: `NEXT_PUBLIC_PUSH_DISABLED=1` ile yayın, istemciler açılışta worker kaydını ve önbelleklerini siler.
- 2026-11-11: Bildirimleri mevcut Next.js uygulaması `web-push` ile gönderir; zamanlayıcı veritabanındadır (`pg_cron` dakikada bir tick, gerektiğinde `pg_net` ile `/api/push/dispatch`). Vercel Hobby cron'u günde bir kez çalıştığı için kullanılmaz; ücretli servis yoktur. Service-role anahtarı kullanılmaz: gönderici oturumsuz anon istemciyle yalnız iki dar fonksiyonu (`claim_push_deliveries`, `report_push_deliveries`) çağırır, ikisi de Vault'taki gönderici sırrıyla korunur ve gövdeleri API'ye açık olmayan `app_push` şemasındadır. İş route'a gövdeyle verilmez; route sırrı sabit zamanlı doğrular ve işi kendisi kiralar. Kuyruk (`app_private.push_deliveries`) API rollerine kapalıdır. Bildirim eylemleri (Tamamla, Yarına ertele) kullanıcının çerezli oturumuyla, Origin kontrollü `/api/push/action` route'undan mevcut görev RPC'lerine gider. Bildirimler kilit ekranında görünebileceği için sağlık/kilo/kalori ayrıntısı taşımaz; görev başlığı taşır.
- 2026-11-11: Çevrimdışı veri katmanı eklendi (`apps/web/lib/offline`, mimari `ARCHITECTURE.md` > Çevrimdışı Veri Katmanı). Kullanıcı telefonda PWA kullanıyor ve zayıf bağlantıda ekranlar boş kalıyordu. Kapsam kararı "gör + basit işlemler": son görülen veriler çevrimdışı görünür; görev ekleme, tamamlama/geri açma ve su ekleme/geri alma sıraya alınır ve bağlantı gelince gönderilir; öğün analizi, asistan ve diğer yazmalar internet ister (düğme gizlenmez, devre dışı görünür ve "İnternet gerekli" der).
  - Okumaların çoğu PostgREST RPC'si (POST) olduğu için önbellek service worker'da değil uygulama katmanında, IndexedDB'dedir. Yeni bağımlılık eklenmedi: küçük kendi sarmalayıcı (`idb.ts`).
  - Kuyruğu service worker değil sayfa boşaltır: Supabase JS oturum yenilemesini kendisi yapar, cookie tabanlı oturum service worker'da taşınmaz. Bekleyen görev yazmaları ile bellekteki iyimser kuyruk tek yapıdır (aynı sıra kuyruğu ve değişiklik günlüğü).
  - 401'de kayıt atılmaz; kuyruk donar ve yeniden giriş istenir. Kalıcı hatadaki kayıt "Gönderilemedi" listesinde kullanıcı kararına kalır.
  - Çıkışta okuma önbelleği ve bu kullanıcının kuyruğu cihazdan silinir; önbellek anahtarı kullanıcı kimliğini içerir.
  - Next'in deneysel `experimental.useOffline` ayarı açıldı: kapalıyken çevrimdışı sekme değişimi tam sayfa yüklemeye düşüp uygulamayı tarayıcının hata sayfasına atıyordu. `experimental.staleTimes.dynamic` 4 saat yapıldı: dashboard sayfaları istemci ekranı olduğu için sunucu yükü bayatlamaz, oturumda açılan sekmeler çevrimdışı açılır. İkisi de deneyseldir; Next güncellemelerinde yeniden doğrulanır.
- 2026-11-11: Hızlı giriş manifestle yapılır: üç ana ekran kısayolu (Görev ekle, Öğün ekle, Öğün fotoğrafı) ve paylaşım hedefi (`/share`: paylaşılan metin/bağlantı görev başlığı olur). Kısayol ve paylaşım panelleri adresle açar, panel açılınca parametreler adresten silinir. İlk adımda hedef GET'ti; fotoğraf paylaşımı çevrimdışı kabuk adımında POST hedefle eklendi (aşağıda).
- 2026-11-11: Çevrimdışı kabuk ve fotoğraf paylaşımı (mimari `ARCHITECTURE.md` > Service Worker). Kullanıcı kurulu uygulamayı telefonda kullanıyor; uygulama kapalıyken internetsiz açılamıyordu ve paylaş menüsünden gelen yemek fotoğrafı öğüne dönüşmüyordu.
  - Önbellek kapsamı dar tutuldu: yalnız dashboard sayfalarının HTML kabuğu (200, aynı origin, yönlendirmesiz, sorgusuz adres) ve içerik hash'li statik dosyalar. Giriş/kayıt/kök sayfaları, yönlendirmeler, RSC yükleri, `/api/**`, Supabase ve farklı origin istekleri saklanmaz; veri IndexedDB'de kalır. Serwist gibi hazır kural setleri kullanıcıya özel HTML/RSC ve farklı origin yanıtlarını önbelleğe aldığı için kullanılmadı; yeni bağımlılık yok, worker elle yazıldı (çekirdek bağımlılık enjeksiyonlu ve birim testli).
  - Kabuk ağ önce gelir; kabuk önbellekteyse 3 sn'de cevap yoksa, ağ düşerse ya da 5xx'te önbellekten verilir. Dashboard sayfaları istemci ekranıdır, HTML'de kullanıcıya özel yalnız kullanıcı kimliği vardır.
  - Kimliğe bağlı kabuk önlemleri: kabuk sahibi sayfanın bildirdiği kullanıcıdır; başka kullanıcı bildirilince öncekinin kabukları silinir, sahibi farklı kabuk verilmez; girişten ya da başka siteden (OAuth dönüşü) gelen gezinmede önbellek kullanılmaz; çıkışta kabuklar ve paylaşılan fotoğraf silinir; sayfa tarayıcıdaki oturumun kullanıcısı farklıysa kabukları silip bir kez yenilenir. Çevrimdışı soğuk açılışta sunucu oturum kararı atlanır; veriyi RLS ve IndexedDB'deki kullanıcı anahtarı korur, oturum düşmüşse bağlantı gelince "Oturumun yenilenmeli" akışı çalışır.
  - Sürüm uyumsuzluğu önlemleri: önbellek adları yayın kimliğiyle sürümlüdür; yeni yayın görülünce geçerli ve kabuğu olan bir önceki yayın tutulur (eski kabuk eski parçalarıyla açılır), daha eskiler silinir; kullanılan eski kayıt geçerli önbelleğe kopyalanır. Parça yükleme hatası çevrimiçiyse sayfayı bir kez tazeler.
  - Next'in worker derlemesi env gömmez (`process.env` worker'da derlemeyi düşürür). Yayın kimliği ve önbelleğin açık olup olmadığı sayfadan mesajla bildirilir; bir production sayfası açmadıkça worker hiçbir şey saklamaz. Bu yüzden worker baytları her yayında değişmez; worker yalnız kendi kodu değişince güncellenir.
  - `skipWaiting` + `clients.claim` kullanılır: kurulu uygulama Android'de arka planda açık kaldığı için bekleyen worker neredeyse hiç devreye girmezdi; önbellekler worker sürümüne bağlı olmadığı için güvenlidir.
  - RSC gezinmesi ağsız düşerse worker RSC olmayan 503 döner ve Next tam sayfa yüklemesine geçer: soğuk açılışta sekmeler arası gezinme ancak böyle çalışır (Next'in istemci önbelleği soğuk açılışta boştur). RSC yükü yine önbelleğe alınmaz.
  - Sekmeler bir kez (yayın ve kullanıcı başına) arka planda ısıtılır: uygulama bir kez açılmış olsa da bütün sekmeler çevrimdışı açılır. Bedeli yayın başına yedi sayfa isteğidir (her biri dashboard layout'unun oturum denetimi ve `bootstrap_user` çağrısı).
  - Fotoğraf paylaşımı POST share target ile yapılır; fotoğraf sunucuya gönderilmez (Vercel gövde sınırı 4,5 MB, çevrimdışı çalışmaz), worker cihazdaki önbelleğe yazar ve Beslenme mevcut tabak analizine verir. Çevrimdışıyken fotoğraf ekranda bekler ve bağlantı gelince analiz edilir. Paylaşılan fotoğraf kullanıcı onayı beklemeden analize gider (kameradan galeri seçimiyle aynı); başka bir sitenin bu adrese form göndermesi en çok bir AI hakkı harcatabilir, kayıt yine kullanıcı onayıyla yapılır.
- 2026-11-13: Ana ekran widget'ı yerine kişisel API (`PERSONAL_API.md`): kullanıcı Ayarlar'da iptal edilebilir anahtar üretir, HTTP Shortcuts / Tasker gibi uygulamalar `POST /api/v1/tasks` ve `/api/v1/water` ile tek dokunuşta görev ve su ekler. Yalnız bu iki yakalama işi; öğün metni AI hakkı harcadığı için ayrı karara bırakıldı.
  - Service-role yine yok: route'lar oturumsuz anon istemciyle iki dar fonksiyonu çağırır; anahtar doğrulaması, hız sınırı (kullanıcı başına dakikada 10, günde 200), girdi sınırları ve son kullanım veritabanındadır, gövdeler API'ye açık olmayan `app_api` şemasındadır (bildirim göndericisinin deseni).
  - Anahtar veritabanında üretilir (256 bit) ve yalnız bir kez gösterilir; tabloda SHA-256 özeti durur. RPC anahtarın kendisini alır ve özeti kendisi hesaplar: route özeti gönderseydi saklanan özet kimlik yerine geçerdi (veritabanı okuması API erişimi verirdi). Rastgele 256 bitlik anahtarda pepper/HMAC kazanç sağlamadığı için ek sunucu sırrı (yeni env) eklenmedi.
  - Yazma mevcut çekirdeklerden geçer: `create_task_with_id` / `add_water_log_with_id` gövdeleri kullanıcıyı parametre alan, API rollerine kapalı çekirdeklere taşındı (eski RPC'lerin imza ve davranışı aynı). Definer içinde `auth.uid()` taklit etmek (`request.jwt.claim.sub` yazmak) Supabase'in iç ayrıntısına dayandığı için seçilmedi.
  - İsteğe bağlı `Idempotency-Key` ayrı tablo tutmaz: satır kimliği anahtar özeti + uç + istek kimliğinden türetilir ve çevrimdışı kuyruğun "aynı kimlik tek kayıt" yolu kullanılır.
  - Arayüz Ayarlar > AI > Bağlantılar'dadır (Google Takvim ve hava durumu satırlarından sonra).
- 2026-11-16: Görevler takvim uygulamalarına gizli, salt-okunur bir iCalendar adresiyle düşer (`CALENDAR_FEED.md`): Google Takvim'in widget'ı, kilit ekranı ve saat görünümü PWA'ya widget yerine geçer. OAuth, Google onayı ve env gerektirmez; kişisel API'nin güvenlik deseni (belirteç veritabanında üretilir, yalnız özeti saklanır, `app_api`'de anon'a açık dar fonksiyon, hız sınırı veritabanında) kullanılır.
  - Kullanıcı başına tek adres; "Yeni adres al" eskisini anında geçersiz kılar, "Adresi kapat" siler. Adres yalnız bir kez gösterilir; sunucu sırrıyla (HMAC) türetip yeniden gösterme yeni env ve tek noktadan sızma riski getirdiği için seçilmedi.
  - Varsayılan içerik dardır: başlık, gün, saat ve tamamlandı işareti. Görev açıklaması, etiket ve öncelik takvim sağlayıcısına gitmez (adres bir taşıyıcı sırdır; açıklama kişisel not taşır). İsteğe bağlı "açıklamaları da ekle" ayarı ileride ayrı karar.
  - Aralık son 30 gün + önümüzdeki 365 gün, en çok 2000 görev (en yakın günler). Tamamlanan görev silinmez, "✓ " ile kalır (takvim geçmişte ne yapıldığını gösterir). Bitişsiz saatli görev 30 dakikadır (gün sonunu aşmaz). Tekrarlayan görevlerin örnekleri ayrı etkinliktir; `RRULE` yazılmaz.
  - Zamanlar UTC yazılır (`VTIMEZONE` yok); iCalendar üreticisi küçük ve test edilmiştir, kütüphane eklenmedi.
  - Google'ın aboneliği birkaç saatte (bazen daha geç) yenilediği ve telefondan URL ile abone olunamadığı panelde açıkça yazılır; anlık eşitleme gerekirse yol Google Takvim bağlantısıyla tek yönlü yazmadır.
  - Kapatma yolları iki kademelidir: `NEXT_PUBLIC_PUSH_DISABLED=1` worker'ı ve önbellekleri tamamen kaldırır; `NEXT_PUBLIC_OFFLINE_DISABLED=1` yalnız önbelleği ve paylaşım yakalamayı kapatır, bildirimler sürer.
- 2026-10-22: `theme-color` sistem temasını değil uygulamanın görünüm ayarını izler; ilk boyama betiği geçerli temaya göre ekler ve günceller. Media sorgulu çift yalnız JS'siz yedektir.
- 2026-10-22: iOS `statusBarStyle` `default` kalır. `black-translucent` modunda durum çubuğu ikonları her zaman beyaz çizilir ve açık temada okunmaz.
- 2026-10-22: Viewport `viewport-fit=cover` kullanır; güvenli alan payları katmanlarda `env(safe-area-inset-*)` ile alınır.
- 2026-10-22: Web UI'da animasyon, ikon ve grafik için ek kütüphane kullanılmaz. Animasyonlar CSS keyframe'leridir, ikonlar üretilmiş Solar alt kümesidir, grafikler SVG/CSS'tir. `lucide-react`, `recharts` ve `motion` kaldırıldı.
- Runtime exception monitoring Sentry ile yapılır.
- `ai_logs` Sentry'nin yerine geçmez; Sentry de AI evaluation yerine geçmez.

## Docs / Publish

- Agent giriş noktası `AGENTS.md`.
- Her task öncesi `CURRENT_STATUS.md`, `DECISIONS.md`, `DOCS_INDEX.md` okunur.
- Davranış, mimari, risk, phase veya karar değişirse ilgili docs güncellenir.
- Commit/push/PR açıkça istenmedikçe yapılmaz.
- Karışık worktree'de `git add -A` kullanılmaz; explicit path stage edilir.
- Documentation-only doğrulama için en az `git diff --check` çalıştırılır.
