# Görev Takip — Codex Proje Bağlamı

## 2026-05-22 Guncel Teknik Durum

- Dashboard auth akisi korunuyor; login/signup/callback tarafina bu fazda dokunulmadi.
- Gorev, plan, rapor, streak, rank ve oneriler demo/mock veri yerine Supabase verisinden beslenir.
- Gorev CRUD akisi `tasks`, kategori/renk akisi `task_labels` ve `task_label_links` tablolarina baglidir.
- Gorev ekleme/duzenleme/tamamlama/silme islemleri artik tarayicida cok adimli yazilmaz; `create_task_with_label`, `update_task_with_label`, `set_task_completion` ve `delete_task_with_progress` RPC'leri ile atomik calisir.
- Gorev tamamlama, tamamlanmis gorevi duzenleme ve silme RPC'leri `tasks`, `xp_events`, `profiles.total_xp/current_rank_id` ve `streaks` alanlarini birlikte gunceller.
- Today/Plan checkbox tamamlama UI'i optimistic calisir; gorev aninda isaretlenir, DB hatasinda eski state'e doner ve liste tekrar loading ekranina dusmez.
- Ayarlar ekranindaki uygulama ici "Animasyonlari azalt" secenegi kaldirildi; bu uygulamada OS/browser `prefers-reduced-motion` da metrik animasyonlarini kapatmaz.
- Dashboard Topbar artik absolute overlay degil normal akis icinde durur; bu, bazi genisliklerde "Gorev ekle" gibi header aksiyonlarinin ustune binmesini engeller.
- `lib/mock-data.ts`, `createInitialTasks`, `taskStorageKey`, sabit Ahmed/Pro Plan/4.250 XP gibi demo kalintilari uygulama kodundan kaldirildi.
- Yeni kullanici icin sahte gorev olusturulmaz; `bootstrap_user()` sadece profil, settings, streak ve varsayilan gorev etiketlerini hazirlar.
- Supabase Data API icin `authenticated` role tablo grantleri `006_grant_authenticated_data_api_access.sql` ile verildi; RLS policyleri satir guvenligini korur.
- `007_task_atomic_rpc_and_progress.sql` canli Supabase projesine uygulandi; RPC execute yetkileri ve `xp_events_task_completed_unique_idx` index'i Supabase MCP ile dogrulandi.
- Ayarlar ekrani bilerek DB semasina tasinmadi; ayarlar netlesene kadar local tercih olarak kalir.
- Supabase auth local config `site_url` artik `https://lumimateai.com`; redirect allow-list `lumimateai.com`, `www.lumimateai.com`, localhost:3000 ve localhost:3001 callback adreslerini icerir.
- AI chat gercek entegrasyonu bu fazda yapilmadi; Today icindeki kisa yonlendirme UI-only calisir.
- Degisikliklerden sonra `npm.cmd run lint` ve `npm.cmd run build` basarili calisti.

Bu dosya, Codex’in Görev Takip uygulamasını geliştirirken bilmesi gereken ürün, tasarım ve teknik kararları özetler.

---

## 1. Ürün Tanımı

**Görev Takip**, klasik bir todo uygulaması değildir.

Uygulamanın ana fikri:

> Kullanıcının gününü sadeleştiren, görevlerini planlayan, alışkanlıklarını takip eden, rank/XP sistemiyle devamlılık hissi veren ve ileride AI destekli “kişisel gün arkadaşı”na dönüşecek bir günlük yaşam asistanı.

Hedef kullanıcı:
- Gününü planlamakta zorlanan kişiler
- Çok arkadaşı olmayan, uygulamayla konuşarak gününü geçirebilecek kullanıcılar
- Motivasyon ve yönlendirme isteyen bireyler
- Todo listeden fazlasını isteyen kullanıcılar
- Alışkanlık, hedef, streak ve ilerleme takibi isteyen kişiler

Ürün hissi:
- Sakin
- Destekleyici
- Yormayan
- Modern
- Premium
- Hafif oyunlaştırılmış
- AI companion hissi veren ama çocukça olmayan bir deneyim

---

## 2. Ana Ürün Vizyonu

Görev Takip’in konumlandırması:

> Todo list değil, AI destekli kişisel gün arkadaşı.

Kullanıcı uygulamaya girdiğinde şu sorulara hızlı cevap almalı:

- Bugün nasıl hissediyorum?
- Bugün ne yapmam gerekiyor?
- Sıradaki en mantıklı adım ne?
- Günüm çok mu yoğun?
- Bugünü nasıl daha hafif yönetebilirim?
- Streak/rank durumum nasıl?
- Küçük ama sürdürülebilir ilerleme sağlayabilir miyim?

Ana ekran bir “daily command center” gibi çalışmalı.

---

## 3. Tasarım Dili

Genel estetik referansı:

- Apple benzeri sade premium arayüz
- Açık tema öncelikli
- Soft white / pastel lila / mor renk paleti
- Büyük boşluklar
- Rounded kartlar
- Hafif shadow
- Temiz typography
- Fazla yoğun olmayan dashboard
- Modern SaaS + kişisel yaşam asistanı karışımı

Tasarım **enterprise dashboard** gibi sert ve yoğun görünmemeli.

Tasarım **arcade oyun** gibi fazla renkli/çocukça da görünmemeli.

Doğru his:

> Premium, sakin, güven veren, hafif motive edici, kişisel ve sıcak.

---

## 4. Renk Paleti

Kullanılabilecek temel renkler:

```txt
Background:        #FBFAFF / #F8F5FF
Card Background:   #FFFFFF
Soft Lavender:     #F3EDFF
Border:            #E9E3F5

Primary Purple:    #6D4AFF
Purple Hover:      #5B3DE6
Dark Text:         #17133A / #1B1744
Body Text:         #4F4A68
Secondary Text:    #77718E

Success Green:     #37C978
Warning Orange:    #F6A23A
Blue Accent:       #4E8DF7
Pink Accent:       #F06AA6
```

Mor renk ana marka rengidir ama her yerde aşırı kullanılmamalı.

Kullanım mantığı:
- Ana aksiyonlar: mor
- Başarı/tamamlandı: yeşil
- Uyarı/yoğunluk: turuncu
- Bilgi/denge: mavi
- Duygusal/soft vurgu: pembe/lila

---

## 5. Typography Kuralları

Şu anki tasarımda bazı alanlar fazla kalın görünebilir. Bu düzeltilmeli.

Genel kural:

- Her şey bold olmamalı.
- Premium UI’da font ağırlığı daha kontrollü kullanılmalı.

Önerilen yapı:

```txt
Page title:
text-4xl veya text-[40px]
font-semibold veya font-bold

Section title:
text-xl veya text-2xl
font-semibold

Card title:
text-base veya text-lg
font-semibold

Body:
text-sm veya text-base
font-normal

Secondary:
text-sm
font-normal veya font-medium

Button:
font-medium veya font-semibold
```

Kaçınılması gerekenler:
- `font-black`
- Gereksiz `font-extrabold`
- Çok büyük `text-6xl`, `text-7xl`
- Her karta bold metin vermek

---

## 6. Layout Problemi ve Çözüm Mantığı

Mevcut problem:

Sayfa browser zoom **%65** civarında düzgün görünüyor ama **%100 zoom** seviyesinde fazla büyük, sıkışık ve viewport’a sığmıyor.

Bu probleme şunlar denir:

```txt
Responsive layout problem
Viewport scaling issue
Fixed-size layout overflow
Content clipping
Layout density problem
Typography hierarchy problem
```

Codex bu problemi şu şekilde çözmeli:

### Hedef

- Uygulama %100 browser zoom’da düzgün görünmeli.
- 1440x900, 1536x864, 1728x1117 ve 1920x1080 desktop ekranlarda rahat çalışmalı.
- Kullanıcı zoom küçültmek zorunda kalmamalı.
- Horizontal overflow olmamalı.
- İlk ekran çok büyük görünmemeli.
- Kartlar, spacing ve fontlar dengeli olmalı.

### Layout Kuralları

```tsx
App root:
min-h-screen bg-[#FBFAFF]

Sidebar:
w-[260px] veya w-[272px]
h-screen
sticky top-0
overflow-y-auto

Main:
flex-1
min-w-0

Main content:
max-w-[1440px]
mx-auto
px-6 veya px-8
py-6 veya py-8
```

Kaçınılması gerekenler:
- `w-screen` ile yanlış genişlik hesapları
- `w-[1400px]` gibi büyük fixed width
- `h-[700px]` gibi büyük fixed height
- `p-16`, `p-20`
- `text-6xl`, `text-7xl`
- Gereksiz `scale-*`
- CSS `zoom`

---

## 7. Sidebar Yapısı

Sidebar tüm dashboard sayfalarında aynı olmalı.

### Menü Sırası

```txt
Bugün
Gün Arkadaşım
Plan
Streak
Raporlar
Öneriler
```

Aktif menü:
- Hafif lila background
- Mor ikon
- Mor/koyu text
- Rounded pill görünümü

### Alt Alan

```txt
Ayarlar

Gercek kullanici adi
Rank bilgisi
```

Profil:
- Mor yuvarlak avatar içinde `A`
- Supabase profilinden gelen kullanici adi
- Supabase rank bilgisinden gelen rank etiketi
- Sağda chevron

---

## 8. Rank Sistemi

Sidebar içinde menüden sonra yer almalı.

Başlık:

```txt
RANK SİSTEMİ
```

Rank sistemi 1’den 20’ye kadar düşünülmeli.

Kompakt görünüm:
- 1
- 2
- 3
- 4
- 5
- 6
- Aktif 7
- 8
- 9
- 10
- dotted continuation
- 20

Aktif rank:

```txt
Rank 7 • %68
```

Aktif rank mor vurgulu olmalı.

Rank 20 en prestijli görünmeli.

Rank assetleri:

```txt
/public/assets/rank/rank-1.svg
/public/assets/rank/rank-2.svg
...
/public/assets/rank/rank-20.svg
```

Assetler hazır değilse geçici placeholder kullanılabilir ama dosya yolları korunmalı.

---

## 9. Asset Kuralları

Bazı görseller CSS ile çizilmeyecek; SVG asset olarak kullanılacak.

Beklenen asset yolları:

```txt
/public/assets/robot.svg
/public/assets/robot-small.svg
/public/assets/streak-flame.svg
/public/assets/calendar-check.svg
/public/assets/reward-focus-master.svg
/public/assets/landscape-purple.svg
/public/assets/leaves-purple.svg

/public/assets/rank/rank-1.svg
...
/public/assets/rank/rank-20.svg
```

Önemli:

- UI üstüne gelen objeler temiz SVG asset olarak gelmeli.
- Checkerboard arka plan gerçek transparan değildir.
- Eğer asset arkasında dama/kareli desen görünüyorsa bu desen görselin parçasıdır.
- Kodla tam çözülemez; asset tarafında background removal gerekir.

Transparan olması gerekenler:
- Robot
- Alev
- Reward badge
- Rank badge
- Calendar check
- Leaves decoration

Transparan olmak zorunda olmayanlar:
- Landscape banner background

---

## 10. Sayfalar

Uygulamada şu sayfalar olmalı:

```txt
/login
/dashboard/today
/dashboard/companion
/dashboard/plan
/dashboard/streak
/dashboard/reports
/dashboard/suggestions
```

Alternatif route isimleri kullanılabilir ama yapı net ve tutarlı olmalı.

---

## 11. Login Sayfası

Login sayfası dashboard layout kullanmaz; split layout olmalı.

### Sol Alan

İçerik:

```txt
Görev Takip
Gününü sadeleştir.

Görevlerini planla, alışkanlıklarını takip et,
hedeflerine odaklan ve gününün akışını tek bir yerde yönet.
```

Feature maddeleri:
- Planla
- Takip Et
- Hedeflerine Ulaş

Ayrıca küçük dashboard preview card olabilir.

### Sağ Alan

Login kartı:

```txt
Tekrar hoş geldin 👋
Devam etmek için hesabına giriş yap.

E-posta adresin
Şifren

Beni hatırla
Şifremi unuttum?

Giriş Yap

veya

Google ile devam et

Hesabın yok mu? Hesap oluştur
```

Tasarım:
- Beyaz kart
- Büyük radius
- Hafif shadow
- Mor primary button
- Ferah spacing

---

## 12. Bugün Sayfası

Ana dashboard sayfası.

Header:

```txt
Günaydın {kullanıcı adı}
Bugünü birlikte sadeleştirelim.
```

Hero card:

```txt
Bugün nasıl hissediyorsun?
```

Mood chips:
- İyiyim
- Yorgunum
- Plansızım
- Motivasyonsuzum

Destek metni:

```txt
Bugün seni yormadan ilerletecek sade bir plan hazırlayabilirim.
```

Butonlar:
- Bugünü planla
- Beni motive et
- Sadece 1 görev seç

Alt kartlar:

### Sıradaki En Mantıklı Adım

```txt
Odak Zamanı
08:00 – 10:00
Derin çalışma ve proje ilerletme.

Başla
Ertele
```

### Bugünkü Görevler

```txt
E-posta yanıtla — 10:00–10:30
Proje çalışması — 10:30–12:30
Kısa mola — 15:30–15:45

Tüm görevleri görüntüle
```

### AI Yorumu

```txt
Planın biraz yoğun görünüyor.
Önce kısa bir görevle başlaman seni daha rahat akışa sokabilir.
```

### Günlük Akışın

Haftalık küçük progress strip:
- Pzt
- Sal
- Çar
- Per aktif
- Cum
- Cmt
- Paz

Mesaj:

```txt
Harika gidiyorsun! İstikrar devam ediyor.
```

Bottom banner:

```txt
Kendine iyi bakmayı unutma
Kısa bir nefes, gününü hafifletir.
3 dk nefes molası
```

---

## 13. Gün Arkadaşım Sayfası

Bu sayfa ileride AI sohbet merkezi olacak. Şimdilik mock UI.

Header:

```txt
Gün Arkadaşım
Konuş, planla, rahatla.
```

Hero:

```txt
Bugün nasıl gidiyor?
Ben buradayım, dinliyorum. 😊
```

Quick action:
- Bugün bana yol göster
- Birlikte plan yap
- Motive et
- Sadece konuşmak istiyorum

Chat card:

User:

```txt
Bugün biraz dağınığım.
```

AI:

```txt
Olabilir, hepimizin böyle günleri olur.
Küçük adımlarla toparlayabiliriz. 💜
İşte bugün için sana iyi gelecek 3 basit adım:
```

Mini plan:
1. E-postaları 10 dk kontrol et
2. Proje dosyasını aç
3. Kısa yürüyüş yap

Input placeholder:

```txt
Bir şey yaz...
```

Sağ kolon:

### Bugünkü Ruh Hali
- Harika
- İyi
- Orta
- Zor

### AI’den Hızlı Yardım
- Günü sadeleştir
- 1 görev seç
- Nefes molası
- Akşam değerlendirmesi

### Bugün için mini plan
- E-postaları 10 dk kontrol et
- Proje dosyasını aç
- Kısa yürüyüş yap

---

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
- Toplam XP — Supabase profil/gorev verisinden hesaplanan XP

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
