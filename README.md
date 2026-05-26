# Görev Takip

Görev Takip; günlük görevleri, plan bloklarını, alışkanlık/streak ilerlemesini, raporları ve kişisel önerileri sakin lila-beyaz bir dashboard içinde gösteren Next.js uygulamasıdır. Supabase Auth ile e-posta/şifre, signup OTP, recovery OTP ve Google OAuth akışları kullanılır. Auth sonrası ana çalışma alanı `/dashboard/today` rotasıdır. Dashboard etkileşimlerinin seçili durumları hâlâ ağırlıklı olarak `localStorage` ile tarayıcıda saklanır; kalıcı görev/veri CRUD entegrasyonu MVP kapsamının sonraki adımıdır.

## Çalıştırma

```powershell
npm.cmd install
npm.cmd run dev
npm.cmd run lint
npm.cmd run build
```

## Dosya ve Klasör Amaçları

### Kök Dosyalar

- `package.json`: Proje scriptleri ve bağımlılıkları.
- `package-lock.json`: npm bağımlılık kilidi.
- `tsconfig.json`: TypeScript ve `@/*` path alias ayarları.
- `next.config.ts`: Next.js strict mode ve geliştirme göstergesi ayarları.
- `tailwind.config.ts`: Renk, gölge, radius ve özel background tema ayarları.
- `postcss.config.mjs`: Tailwind ve autoprefixer PostCSS pipeline ayarı.
- `.eslintrc.json`: Next/TypeScript lint yapılandırması.
- `.gitignore`: Git dışında bırakılan dosya ve klasörler.
- `next-env.d.ts`: Next.js tarafından yönetilen TypeScript ortam tipi.
- `CODEX_GOREV_TAKIP_CONTEXT.md`: Proje bağlamı ve önceki çalışma notları.

### `supabase/migrations`

- `001_core_schema.sql`: MVP veritabanı şeması; rank, profile, settings, görev, alışkanlık, check-in, plan, streak, XP ve AI konuşma tabloları.
- `002_rls_policies.sql`: MVP tabloları için RLS kuralları; kullanıcı verilerinde `auth.uid()` tabanlı erişim, `xp_events` ve `ai_messages` için client tarafında sadece okuma.
- `003_seed_ranks.sql`: Rank 1-20 seed verisi ve `/assets/rank/rank-*.svg` ikon yolları.
- `004_bootstrap_user.sql`: İlk girişte profile, settings, default rank ve temel streak kayıtlarını oluşturan `bootstrap_user()` RPC.

### `app`

- `app/layout.tsx`: Tüm uygulamanın HTML iskeleti ve metadata tanımı.
- `app/page.tsx`: Ana rotayı `/login` sayfasına yönlendirir.
- `app/globals.css`: Tailwind katmanları, global body stili, ortak kart/panel classları ve responsive yoğunluk ayarları.
- `app/login/page.tsx`: E-posta/şifre ve Google OAuth login ekranı; başarılı girişte `/dashboard/today` rotasına yönlendirir.
- `app/signup/page.tsx`: E-posta/şifre signup ve Google OAuth kayıt ekranı; e-posta signup sonrası `/verify-email` OTP ekranına gider.
- `app/verify-email/page.tsx`: Signup confirmation için 6 haneli OTP doğrulama ekranı.
- `app/forgot-password/page.tsx`: Şifre yenileme için e-posta -> 6 haneli recovery OTP -> yeni şifre akışını tek ekranda yönetir.
- `app/reset-password/page.tsx`: Eski recovery linkleri için geriye dönük fallback ekranı.
- `app/auth/callback/route.ts`: Supabase OAuth/recovery callback kodunu session'a çevirir ve güvenli `next` yönlendirmesi yapar.

### `app/dashboard`

- `app/dashboard/layout.tsx`: Dashboard sayfalarını ortak shell içine sarar.
- `app/dashboard/today/page.tsx`: Günlük özet, mood seçimi, görev tamamlama, odak bloğu ve nefes molası etkileşimleri.
- `app/dashboard/companion/page.tsx`: Gün arkadaşım sohbeti, hızlı promptlar, ruh hali seçimi ve mini plan etkileşimleri.
- `app/dashboard/plan/page.tsx`: Günlük/haftalık plan görünümü, sade plan önerisi ve odak bloğu başlatma davranışı.
- `app/dashboard/streak/page.tsx`: Streak özeti, son 14 gün, XP ilerlemesi, ödül ve alışkanlık serileri.
- `app/dashboard/reports/page.tsx`: KPI kartları, tamamlanan görev grafiği, XP grafiği ve içgörüler.
- `app/dashboard/suggestions/page.tsx`: Uygulanabilir öneriler, neden açıklaması ve öneri uygulama state'i.

### `components/layout`

- `DashboardShell.tsx`: Sidebar, topbar ve dashboard içerik alanını hizalayan ana layout.
- `Sidebar.tsx`: Desktop/mobil navigasyon, rank kartı, kullanıcı alanı ve çıkış aksiyonu.
- `Topbar.tsx`: Arama inputu ve demo tarih etiketi.

### `components/ui`

- `Button.tsx`: Ortak buton component'i; variant ve size seçenekleri sağlar.
- `Card.tsx`: Ortak kart/panel component'i; yüzey ve padding varyantlarını toplar.
- `Progress.tsx`: 0-100 arası progress bar görselleştirmesi.
- `AssetImage.tsx`: Public asset görsellerini fallback ile güvenli gösterir.

### Diğer Componentler

- `components/mascot/RobotMascot.tsx`: Büyük/küçük robot maskot görselini gösterir.
- `components/rank/RankLadder.tsx`: Sidebar rank ilerlemesi ve rank rozetleri.
- `components/reports/ReportsCharts.tsx`: Recharts ile tamamlanan görev ve XP grafikleri.

### `lib`

- `lib/mock-data.ts`: Sayfalarda kullanılan demo tarih, görev, plan, streak, chart ve öneri verileri.
- `lib/assets.ts`: Public klasöründeki görsel asset yollarını tek yerde toplar.
- `lib/utils.ts`: Tailwind class birleştirme helper'ı.
- `lib/use-local-storage.ts`: Client state'i `localStorage` ile kalıcı tutan ortak hook.

### `public/assets`

- `robot.svg`, `robot-small.svg`: Dashboard ve sohbet ekranlarında kullanılan robot maskotlar.
- `streak-flame.svg`: Streak ekranı ana görseli.
- `calendar-check.svg`: Öneriler ekranı takvim/check görseli.
- `rank/rank-1.svg` ... `rank/rank-20.svg`: Rank rozet görselleri.
- `.gitkeep`: Boş klasörlerin Git içinde kalması için yer tutucu.

## Notlar

- Uygulama auth tarafında Supabase hosted proje ile çalışır; secret, Google Client Secret, SMTP password ve service role key repoya yazılmamalıdır.
- Signup ve şifre yenileme e-postaları link yerine 6 haneli OTP kodu kullanacak şekilde Supabase Email Templates üzerinden yönetilir.
- Google OAuth provider ayarı Supabase Dashboard/Auth config tarafındadır; local test için `http://localhost:3000/**` ve `http://localhost:3001/**` redirect allow-list'te bulunmalıdır.
- Dashboard verilerinin önemli bir kısmı hâlâ demo/local state ağırlıklıdır; canlı CRUD entegrasyonu ayrı bir çalışma olarak ele alınmalıdır.
- Supabase migration dosyaları altyapı checkpoint'idir; hosted migration/RLS değişiklikleri PR öncesi ayrıca doğrulanmalıdır.
- Kod içindeki yorumlar özellikle belirli işi yapan blokları açıklamak için kısa tutulmuştur.
