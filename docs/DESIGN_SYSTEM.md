# Tasarım Sistemi

Bu dosya mevcut UI guardrail için source of truth'tur. Büyük redesign brief'i değildir.

## Redesign Policy

- Büyük redesign veya visual overhaul açıkça istenmedikçe yapılmaz.
- Business logic, AI veya backend tasklarında ilgisiz UI polish yapılmaz.
- Mevcut design system şu anki uygulamayı koruma guardrail'idir.
- İleride designer-led redesign yapılabilir; bu doküman onu otomatik başlatmaz.
- UI değişikliklerinde mevcut primitive componentler öncelikli kullanılır.

## Marka Hissi

Şu an uygulanan yön:

- Light-first kişisel üretkenlik dashboard'u.
- Soft purple/lilac marka hissi.
- Rounded cards, soft shadows ve sakin yüzeyler.
- Desktop dashboard sidebar.
- Mobil/tablet floating navigation.
- Auth ekranlarında soft lilac, glass-like panel, büyük form kontrolleri ve LumiMate branding.

Hedeflenen his:

- Premium.
- Temiz.
- Sakin.
- Faydalı.
- Kişisel.
- Modern.
- Güvenilir.

Kaçınılacaklar:

- Generic AI gradient.
- Rastgele glassmorphism.
- Kalabalık widget yapısı.
- Çocukça renkler.
- Dark-only hacker görünümü.
- Enterprise admin dashboard yoğunluğu.
- Uygulamayı sadece tek bir demografiye yönelik göstermek.

## Renkler

Renkler `app/globals.css` içindeki CSS variable'lar ve Tailwind alias'ları üzerinden uygulanır:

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

Kurallar:

- Yeni one-off color eklemek yerine theme token'ları ve mevcut CSS variable'ları tercih et.
- Hard-coded renk gerekiyorsa mevcut palette ile uyumlu tut ve zamanla token'a taşı.
- Dark-only veya tek tonlu ağır palette'e kayma.

## Tipografi

- Global font stack: `Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- Sora şu an uygulanmadığı için küçük UX/docs işlerinde rastgele eklenmez.

## Layout Prensipleri

- `.page-shell` max width global CSS ile kontrol edilir.
- Dashboard density mobile, laptop ve wide desktop breakpoint'lerinde uyarlanır.
- Desktop fixed sidebar kullanır.
- Mobil sticky top header ve floating bottom navigation kullanır.
- Kartlar `soft-card`, `soft-panel` ve shared shadow/radius token'ları kullanır.

Kurallar:

- Today ana flow'dur ve kalabalıklaşmamalıdır.
- Daha fazla widget yerine net hierarchy tercih edilir.
- Güçlü UI gerekçesi yoksa nested cards kullanılmaz.
- Bottom nav içerik, toast ve modal action'larını kapatmamalıdır.
- Mobile horizontal overflow kontrol edilir.

## Componentler

Öncelikli shared primitive'ler:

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

Yeni primitive oluşturmadan önce mevcut componentler tekrar kullanılmalı.

## Dashboard UI Kuralları

- Today hero, AI assistant card, summary card ve task card içerir.
- Plan weekly/monthly view ve selected-day agenda içerir.
- Reports Recharts kullanır.
- Streak current streak, recent days, rank progress ve next target gösterir.
- Suggestions read-only insight gösterir.
- AI günü desteklemeli, dashboard'un yerini almamalı.
- Suggestions kullanıcı onayı olmadan veri mutate etmemeli.
- Reports/Streak copy'si task-derived veriyle uyumlu kalmalı.

## Formlar ve Auth UI

- Auth formları büyük rounded field'lar ve soft lilac surfaces kullanır.
- Login/signup password visibility toggle destekler.
- Signup ve verification 6 haneli OTP-style flow kullanır.
- Forgot password staged recovery ve update flow destekler.
- Task modal title, description, date, time, category, priority ve color destekler.

Kurallar:

- Validation mesajları inline ve anlaşılır olmalı.
- Raw provider error gösterilmemeli.
- Auth ekranları LumiMate markasıyla tutarlı kalmalı.

## Gamification UI

- Task completion sonrası XP feedback var.
- Rank ladder/fallback badge UI var.
- Streak page task completion rhythm üzerinden çalışır.
- Rank seed SVG path'leri referanslıyor, ancak rank SVG asset seti eksik.

Kurallar:

- Gamification ödüllendirici olmalı ama çocukça olmamalı.
- Rank progress premium ve kontrollü hissettirmeli.
- Her sayfa oyun yüzeyine dönüşmemeli.

## Gelecek Native UI Yönü

Şu an web/Tailwind uygulanır. Expo/React Native UI henüz yoktur ve bu fazda başlatılmaz.

Uzun vadede native mobile UI ayrı yazılabilir. Bu yüzden:

- Web'e özel className ve Tailwind kullanımı UI layer'da kalmalı.
- Business logic component içine gömülmemeli.
- Web componentleri ileride birebir taşınacak kod değil, davranış ve görsel karar referansı olarak görülmeli.
