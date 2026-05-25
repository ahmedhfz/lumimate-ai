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

## 2026-05-24 Güncel Teknik Durum

- Aktif uygulama Next.js App Router, React, TypeScript ve Tailwind CSS ile çalışır.
- Aktif branch bu güncelleme sırasında `feature/gemini-api`.
- Dashboard artık public/demo alan değildir; `app/dashboard/layout.tsx` Supabase server client ile kullanıcıyı kontrol eder.
- Oturum yoksa dashboard `/login` sayfasına yönlendirir.
- Oturum varsa `bootstrap_user()` RPC çağrılır ve dashboard shell render edilir.
- Login, signup, forgot-password, reset-password, verify-email ve auth callback akışları Supabase auth üzerine kuruludur.
- Supabase auth config içinde production domain `https://lumimateai.com` olarak tutulur.
- Redirect allow-list içinde `lumimateai.com`, `www.lumimateai.com`, `localhost:3000` ve `localhost:3001` callback adresleri vardır.
- Dashboard görev verisi artık `localStorage` veya mock data üzerinden çalışmaz.
- `lib/mock-data.ts`, `createInitialTasks` ve `taskStorageKey` kaldırıldı.
- Görev, kategori, renk, profil, rank, rapor, streak ve öneri verisi Supabase kaynaklıdır veya Supabase görev verisinden hesaplanır.
- `lib/dashboard-data.ts` Supabase okuma/yazma, veri dönüştürme, rapor, streak ve öneri hesaplarını toplar.
- `lib/use-dashboard-data.ts` client dashboard sayfaları için görev/profil hook'larını sağlar.
- Görev ekleme, düzenleme, tamamlama ve silme işlemleri client içinde parçalı yazılmaz; atomik RPC'ler üzerinden yapılır.
- `set_task_completion` görev durumunu, XP event'ini, profil XP/rank bilgisini ve streak değerlerini birlikte günceller.
- Today ve Plan ekranlarındaki checkbox tamamlama optimistic çalışır; hata olursa eski state'e döner.
- Reports ve Streak ekranları bu fazda öncelikle `tasks` verisinden hesaplanır; `habit_logs` ve `daily_checkins` henüz ana hesap kaynağı değildir.
- Suggestions ekranı statik mock kartlardan değil, açık/tamamlanan görev durumundan üretilen önerilerden beslenir.
- Settings ekranı profil bilgisini Supabase'den alır; deneyim, bildirim, AI ve gizlilik tercihleri bu fazda localStorage'da kalır.
- Today ekranındaki "Gün Arkadaşım" alanı `/api/ai/chat` üzerinden Gemini REST API'ye bağlanır.
- Today AI persona metni `lib/ai/today-assistant.ts` içindeki `TODAY_ASSISTANT_SYSTEM_INSTRUCTION` sabitinden tek seferde değiştirilebilir.
- Today kullanıcı/görev bağlamı system instruction'a gömülmez; `buildTodayUserContext()` ile ayrı user context mesajı olarak Gemini history'ye eklenir.
- Gemini API anahtarı sadece server-side `GEMINI_API_KEY` env değişkeninden okunur; client'a expose edilmez.
- Varsayılan Gemini model adı `gemini-2.5-flash`; `.env.local.example` içindeki `GEMINI_MODEL` de aynı değeri önerir.
- AI sohbeti kullanıcı başına günlük `ai_threads` kaydı kullanır ve user/assistant mesajlarını `ai_messages` tablosuna yazar.
- `/dashboard/companion` şimdilik `/dashboard/today` ekranına redirect eder.
- Today sohbet alanı sabit 360px yüksekliğinde scrollable transcript olarak çalışır.
- Rank UI aktif rank için `/assets/rank/rank-{n}.svg` arar; asset yoksa fallback badge gösterir.
- Bu güncelleme sırasında çalışma ağacında `public/assets/rank/rank-*.svg` dosyaları silinmiş durumdaydı. Bu görevde geri alınmadı.

---

## Son Değişiklikler

### 2026-05-25

- `/api/ai/chat` route handler eklendi; oturum kontrolü, Today bağlamı, Gemini REST çağrısı ve `ai_threads` / `ai_messages` persistence akışı kuruldu.
- Today "Gün Arkadaşım" UI-only davranıştan gerçek API çağrısına bağlandı; loading, error, disabled send state ve 360px scrollable sohbet alanı eklendi.
- `.env.local.example` içine `GEMINI_API_KEY` ve opsiyonel `GEMINI_MODEL` eklendi.
- `008_ai_messages_write_access.sql` migration'ı ile authenticated kullanıcıların kendi `ai_messages` kayıtlarını insert edebilmesi için RLS policy/grant eklendi.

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

### Plan

- Günlük/haftalık/aylık görünüm görev tarihleri üzerinden üretilir.
- Plan blokları için `daily_plans` ve `daily_plan_blocks` şemada hazırdır ancak ekranın ana veri kaynağı henüz bu tablolar değildir.

### Reports

- Haftalık tamamlanma, ortalama skor, XP grafiği ve üretken günler görevlerden hesaplanır.
- Recharts kullanılır.

### Streak

- Son 10 günlük görünüm tamamlanan görev günlerinden hesaplanır.
- Profil XP/rank bilgisi Supabase profil ve rank verisinden gelir.

### Suggestions

- Öneriler açık görev sayısı, bugünkü tamamlanma ve kategori dağılımına göre üretilir.
- Gerçek AI öneri motoru henüz bağlı değildir.

### Settings

- Profil kartı Supabase profil/auth bilgisinden gelir.
- Appearance, density, notification, AI tone ve privacy ayarları localStorage'da tutulur.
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

Önemli: Migration değişirse hem local hem hosted Supabase tarafında doğrulama yapılmalı. Hosted projeye uygulandı gibi eski notlara kör güvenilmemeli; gerektiğinde canlı state yeniden kontrol edilmeli.

---

## Bilinen Riskler

- Rank SVG asset dosyaları çalışma ağacında silinmiş görünüyor. UI fallback gösterir ama gerçek asset stratejisi netleşmeli.
- Settings tercihleri localStorage'da kaldığı için cihazlar arası senkronize değildir.
- Reports/Streak hesapları şimdilik ağırlıklı olarak `tasks.due_date` ve `status` üzerinden yapılır; production'da `completed_at`, timezone ve habit verisiyle daha netleştirilmeli.
- Gemini entegrasyonu `GEMINI_API_KEY` olmadan çalışmaz; local/dev ortamında env eksikse Today sohbeti hata state'i gösterir.
- AI mesaj persistence için `008_ai_messages_write_access.sql` hosted Supabase'e uygulanmadan kayıt yazma RLS/grant hatası alabilir.
- Browser tabanlı dashboard doğrulaması oturum gerektirir; auth state yoksa `/login` görülmesi beklenen davranıştır.
- `next lint` Next.js 16 öncesi için çalışıyor ama deprecation uyarısı verir; ileride ESLint CLI'ya taşınmalı.

---

## Sonraki Mantıklı Adımlar

1. `task_labels` için `on conflict (user_id, lower(name))` kullanımını migration/index açısından denetle; eksikse yeni migration ekle.
2. Gemini sohbet geçmişini sayfa açılışında son günlük thread'den okuyup Today UI'da geri yükle.
3. AI cevap kalitesini manuel testlerle iyileştir; özellikle yoğun gün, boş gün ve tüm görevler tamamlanmış gün senaryolarını denetle.
4. Rank asset stratejisini netleştir: gerçek SVG'ler geri mi gelecek, yoksa fallback badge kalıcı mı olacak?
5. Settings verisini Supabase `user_settings` tablosuna taşı.

---

## Doğrulama

Son doğrulama:

- 2026-05-25 Today AI sohbet MVP sonrası `npm.cmd run lint` başarılı.
- 2026-05-25 Today AI sohbet MVP sonrası `npm.cmd run build` başarılı; build çıktısında `/api/ai/chat` route'u görünüyor.
- 3000 portundaki eski dev server yeni route'u görmediği için API smoke test güvenilir kabul edilmedi; temiz test için dev server yeniden başlatılmalı.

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
