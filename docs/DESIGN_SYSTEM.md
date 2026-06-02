# Tasarım Sistemi

## Marka Hissi

Şu an uygulanan yön:

- Light-first kişisel üretkenlik dashboard'u.
- Soft purple/lilac marka hissi.
- Rounded cards, soft shadows ve sakin yüzeyler.
- Desktop dashboard sidebar kullanır.
- Mobil/tablet dashboard floating navigation kullanır.
- Auth ekranları soft lilac, glass-like panel, büyük form kontrolleri ve LumiMate branding kullanır.

Hedeflenen yön:

- Premium.
- Temiz.
- Sakin.
- Faydalı.
- Kişisel.
- Modern.
- Güvenilir.

Kaçınılacaklar:

- Her yerde generic AI gradient.
- Rastgele glassmorphism.
- Kalabalık widget yapısı.
- Çocukça renkler.
- Dark-only hacker görünümü.
- Uygulamayı sadece kızlara yönelik göstermek.
- Enterprise admin dashboard yoğunluğu.

## Renkler

Şu an `app/globals.css` içindeki CSS variable'lar ve Tailwind alias'ları üzerinden uygulanıyor:

- `ink`
- `muted`
- `lilac`
- `canvas`
- `border`
- `primary`
- `success`
- `warning`
- `helper`
- `rose`

Light appearance ana değerleri:

- Primary purple: `rgb(109 74 255)`.
- Light lilac surface: `rgb(243 237 255)`.
- Canvas: `rgb(251 250 255)`.

Dark appearance mevcut ve alternatif CSS variable değerleri kullanır.

Kural:

- Yeni one-off color eklemek yerine theme token'ları ve mevcut CSS variable'ları tercih et.
- Hard-coded renk gerekiyorsa mevcut palette ile uyumlu tut ve zamanla token'a taşı.

## Tipografi

Şu an uygulanan:

- Global font stack: `Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- `next/font` veya Sora implementation bulunmadı.

Ürün yönü:

- Sora tercih edilebilir, ama yalnızca zaten kullanılıyorsa veya desteklemek kolay ve kapsam dahilindeyse.
- Sora şu an uygulanmadığı için küçük UX/dokümantasyon işlerinde rastgele eklenmemeli.

## Layout Prensipleri

Şu an uygulanan:

- `.page-shell` max width global CSS ile kontrol edilir.
- Dashboard density mobile, laptop ve wide desktop breakpoint'lerinde uyarlanır.
- Desktop fixed sidebar kullanır.
- Mobil sticky top header + floating bottom navigation kullanır.
- Kartlar `soft-card`, `soft-panel` ve shared shadow/radius token'ları kullanır.

Kurallar:

- Today odaklı kalmalı ve kalabalıklaşmamalı.
- Daha fazla widget yerine net hierarchy tercih edilmeli.
- Güçlü UI gerekçesi yoksa nested cards kullanma.
- Bottom nav içerik, toast ve modal action'larını kapatmamalı.

## Componentler

Doğrulanan shared primitive'ler:

- `components/ui/Button.tsx`
- `components/ui/Card.tsx`
- `components/ui/Progress.tsx`
- `components/ui/AuthToast.tsx`
- `components/ui/AssetImage.tsx`

Önemli feature componentleri:

- `components/dashboard/today/*`
- `components/dashboard/plan/*`
- `components/tasks/TaskFormModal.tsx`
- `components/tasks/TaskUndoToast.tsx`
- `components/layout/Sidebar.tsx`
- `components/layout/Topbar.tsx`
- `components/rank/RankLadder.tsx`
- `components/reports/ReportsCharts.tsx`

Kural:

- Yeni primitive oluşturmadan önce bunları tekrar kullan.

## Dashboard UI Kuralları

Şu an uygulanan:

- Today hero, AI assistant card, summary card ve task card içerir.
- Plan weekly/monthly view ve selected-day agenda içerir.
- Reports Recharts kullanır.
- Streak current streak, recent days, rank progress ve next target gösterir.
- Suggestions read-only insight gösterir.

Kurallar:

- Today ana flow'dur.
- AI günü desteklemeli, dashboard'un yerini almamalı.
- Suggestions kullanıcı onayı olmadan veri mutate etmemeli.
- Reports/Streak copy'si veri task'tan geliyorsa habit beklentisi yaratmamalı.

## Formlar ve Auth UI

Şu an uygulanan:

- Auth formları büyük rounded field'lar ve soft lilac surfaces kullanır.
- Login/signup password visibility toggle destekler.
- Signup ve verification 6 haneli OTP-style flow kullanır.
- Forgot password staged recovery ve update flow destekler.
- Task modal title, description, date, time, category, priority ve color destekler.

Kurallar:

- Validation mesajları inline ve anlaşılır olmalı.
- Raw provider error gösterilmemeli.
- Auth ekranları LumiMate markasıyla görsel olarak tutarlı kalmalı.

## Gamification UI

Şu an uygulanan:

- Task completion sonrası XP feedback.
- Rank ladder/fallback badge UI.
- Task completion rhythm üzerinden Streak page.
- Rank seed SVG path'leri referanslıyor, ancak rank SVG asset'leri eksik.

Kurallar:

- Gamification ödüllendirici olmalı ama çocukça olmamalı.
- Rank progress premium ve kontrollü hissettirmeli.
- Her sayfa oyun yüzeyine dönüşmemeli.

## Responsive Davranış

Şu an uygulanan:

- Tailwind breakpoint'leri.
- Mobile ve laptop için global density ayarları.
- Desktop sidebar `lg` altında gizlenir.
- Mobile floating nav `lg` altında gösterilir.
- Task modal küçük ekranlarda bottom-sheet hissine yaklaşır.

Kurallar:

- Mobilde horizontal overflow kontrol edilmeli.
- Touch target'lar kullanılabilir olmalı.
- Floating nav primary actions üstünü kapatmamalı.

## Gelecek Native UI Yönü

Şu an tasarım sistemi web/Tailwind üzerinden uygulanır. Expo/React Native UI henüz yoktur ve bu fazda başlatılmamalıdır.

Uzun vadede native mobile UI ayrı yazılabilir. Bu yüzden:

- Web'e özel className ve Tailwind kullanımı UI layer'da kalmalı.
- Tasarım token'ları, renk kararları, spacing mantığı ve component davranışları dokümante edilmeli.
- Business logic component içine gömülmemeli; native UI aynı data model ve selector/calculation/service katmanlarını kullanabilecek şekilde korunmalı.
- Web componentleri ileride birebir taşınacak kod değil, davranış ve görsel karar referansı olarak görülmelidir.

## Light/Dark Mode

Şu an uygulanan:

- `Aydınlık`, `Karanlık` ve `Sistem` appearance mode settings logic içinde temsil edilir.
- CSS variable'lar light/dark appearance'ı yönetir.
- Settings şu an `lumimate:settings` localStorage key'iyle persist edilir.

Bilinen boşluk:

- Settings mevcut repoda tamamen Supabase-backed değildir.

## Kaçınılacaklar

- Küçük feature işlerinde broad redesign.
- Rastgele yeni color system.
- Overloaded dashboard.
- Gereksiz açıklama metni.
- Hard-coded dark-only style.
- Açık onay olmadan yeni component library.
- Uygulanmamış AI/database action'larını varmış gibi gösteren UI.
