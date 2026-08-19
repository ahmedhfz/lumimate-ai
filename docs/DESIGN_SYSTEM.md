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
- Global font stack Inter/system stack'tir.
- Sora veya yeni font açık gerekçe olmadan eklenmez.

## Layout

- `.page-shell` max width global CSS ile kontrol edilir.
- Dashboard desktop sidebar kullanır.
- Mobilde sticky top header ve floating bottom navigation vardır.
- Kart/panel yüzeylerinde shared radius/shadow/token yapısı korunur.
- Bottom nav içerik, toast ve modal action'larını kapatmamalıdır.
- Mobile horizontal overflow kontrol edilmelidir.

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
