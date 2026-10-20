# Tasarım Sistemi

Bu dosya mevcut UI guardrail'ini özetler. Büyük redesign brief'i değildir.

## Redesign Policy

- Büyük redesign veya visual overhaul açıkça istenmedikçe yapılmaz.
- Business logic, AI veya backend işlerinde ilgisiz UI polish yapılmaz.
- Mevcut primitive componentler öncelikli kullanılır.
- İleride designer-led redesign yapılabilir; bu dosya onu başlatmaz.

## Marka Hissi

Yön:

- Light-first.
- Soft lilac/purple.
- Sakin, premium, kişisel.
- Rounded card/panel yüzeyleri.
- Desktop sidebar.
- Mobile floating navigation.

Kaçınılacaklar:

- Generic AI gradient.
- Rastgele glassmorphism.
- Kalabalık widget düzeni.
- Çocukça gamification.
- Dark-only hacker görünümü.
- Enterprise admin yoğunluğu.

## Renk ve Tipografi

- Renkler `apps/web/app/globals.css` CSS variable'ları ve Tailwind alias'ları üzerinden yönetilir.
- Yeni one-off color yerine mevcut theme token'ları tercih edilir.
- Tema (`html[data-appearance]`, `[data-density]`) yalnız dashboard shell'inde `SettingsApplier` ile uygulanır ve shell'den çıkınca kaldırılır; public/auth sayfaları light kalır.
- `button`, `a`, `input`, `select`, `textarea` global `:focus-visible` halkası 2px `--color-primary` outline'dır (iki temada ≥3:1); yerel stil bu halkayı kaldırmaz.
- Metin seçilebilir kalır; `select-none` yalnız gerekli kontrollerde (ör. floating nav) kullanılır.
- Global font stack Inter/system stack'tir.
- Sora veya yeni font açık gerekçe olmadan eklenmez.

## Layout

- `.page-shell` max width global CSS ile kontrol edilir.
- Dashboard desktop sidebar kullanır.
- Mobilde sticky top header ve floating bottom navigation vardır.
- Kart/panel yüzeylerinde shared radius/shadow/token yapısı korunur.
- Bottom nav içerik, toast ve modal action'larını kapatmamalıdır.
- Mobile horizontal overflow kontrol edilmelidir.

### Responsive sözleşmesi

- Breakpoint'ler: `lg` (1024) yalnız desktop sidebar'ı ve shell'i açar; sayfa yan kolonları `xl` (1280) ile açılır.
- Topbar `<1280` akışta ayrı bir satırdır (`sm+` arama ve tarih tek satır); `≥1280` `.page-shell`'in sağ üstünde overlay'dir. `xl+` sayfalar sağ üst ~64px'e kontrol koymaz, gerekiyorsa üstte `xl:pt-16` padding bırakır (margin collapse eder).
- Shell `overflow-x-clip` kullanır; taşma kaynağında düzeltilir: sayfa grid'lerinde `grid-cols-1`/`minmax(0,1fr)`, kaydırılabilir veya kullanıcı içerikli öğelerde `min-w-0`, kullanıcı metninde `[overflow-wrap:anywhere]`.
- `<640` yoğunluk kuralı (`globals.css`) button, a ve form alanlarının yüksekliğini küçültmez; diğer öğelerde sabit ölçü gerekiyorsa yoğunluğun hedeflemediği `size-*`, `min-h-*` veya arbitrary değer (`h-[44px]`) kullanılır.
- Touch'ta (`<1024` veya `pointer: coarse`) dashboard ve dialog form alanları global kuralla 16px'tir; sayfalar yerel `text-[16px]` eklemez.
- Dokunma hedefi: birincil aksiyon ≥44px, ikincil ≥40px ve aralık ≥8px. Görsel küçük kalacaksa 44px gerçek kutu içinde küçük görsel öğe ve negatif margin kullanılır.
- Sabit katmanlar: mobil toast'lar `bottom-28` ile floating nav'ın üstünde ortalanır, `lg+` sağ altta durur. Modal'lar body'ye portal edilir, `role="dialog"` + `aria-modal` taşır; açılınca odağı alır ve Tab'ı içinde tutar, kapanınca odağı açan öğeye döndürür, Escape ile kapanır ve sayfa scroll'unu `body` üzerinden kilitler (`html` kilidi sticky header'ı kaydırır). z sırası: mobil header 40 < nav scrim 45 < nav ve modal 50 < toast 70.
- Viewport yüksekliğinden türeyen ölçülerde `dvh`/`svh` kullanılır; kısa yatay ekranlar `[@media(max-height:500px)]` ile ayarlanır.
- Mobil header: marka, Ayarlar/profil avatarı ve çıkış; kısa yatay ekranda sticky değil static'tir. Floating nav listesinde olmayan route'ta (Ayarlar) tetikleyici Bugün'e giden bir linktir.
- Desktop sidebar: içeriğin sığmadığı kısa yükseklikte (`<762px`) yalnız navigasyon + rank bölümü kayar; Ayarlar, profil ve Çıkış her zaman görünür kalır. Sığdığı yükseklikte düzen değişmez.
- Doğrulama: `tests/e2e/responsive.spec.ts` 15 route × 11 viewport (320–1920) için sayfa yatay taşmasını ve viewport dışında kırpılan metin/kontrolleri assert eder. Varsayılan `test:e2e` koşusunda skip edilir; `RESPONSIVE_E2E=1` ile açılır (dashboard route'ları `E2E_USER_*` ister). İsteğe bağlı: `RESPONSIVE_ROUTES` / `RESPONSIVE_VIEWPORTS` filtreleri, `RESPONSIVE_OUTPUT_DIR` (ekran görüntüsü + ölçüm JSON'u), `RESPONSIVE_AUTH_STATE` (oturum dosyasını yeniden kullanır; repo dışında tutulur).

## Componentler

Öncelikli primitive'ler:

- `apps/web/components/ui/Button.tsx`
- `apps/web/components/ui/Card.tsx`
- `apps/web/components/ui/Progress.tsx`
- `apps/web/components/ui/AuthToast.tsx`
- `apps/web/components/ui/AssetImage.tsx`

Feature componentleri mümkün olduğunca mevcut klasörlerinde kalmalı:

- `apps/web/components/dashboard/*`
- `apps/web/components/tasks/*`
- `apps/web/components/layout/*`
- `apps/web/components/rank/*`
- `apps/web/components/reports/*`

Yeni primitive oluşturmadan önce mevcut yapı tekrar kullanılmalıdır.

## Dashboard Kuralları

- Today ana flow'dur ve kalabalıklaştırılmamalıdır.
- AI günü desteklemeli, dashboard'un yerini almamalıdır.
- Suggestions read-only insight verir; veri mutate etmez.
- Reports/Streak copy'si task-derived veriyle uyumlu kalmalıdır.
- Rank UI motive etmeli ama çocukça olmamalıdır.
- Eksik rank SVG asset seti launch blocker değildir; fallback kabul edilmiştir.

## Formlar ve Auth UI

- Auth formları LumiMate AI markasıyla tutarlı kalmalı.
- Login/signup password visibility toggle destekler.
- Verify/forgot/reset flow'ları mevcut Supabase Auth akışını bozmayacak şekilde korunur.
- Validation mesajları sade olmalı.
- Raw provider error gösterilmemelidir.

## Native Mobile Yönü

Şu an web/Tailwind uygulanır. Expo/React Native UI bu fazda başlatılmaz.

Uzun vadeli native ihtimali için:

- Business logic component içine gömülmemeli.
- Web'e özel className/Tailwind/DOM kullanımı UI layer'da kalmalı.
- Taşınacak ana değer veri modeli, servisler ve saf domain logic olmalı.
