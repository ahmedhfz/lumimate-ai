# LumiMate

LumiMate kişisel üretkenlik ve yaşam yönetimi için geliştirilen bir dashboard uygulamasıdır.

Mevcut MVP; kullanıcının günlük görevlerini yönetmesine, ilerlemesini görmesine, hafif bir XP/rank/streak döngüsü kurmasına ve server-side AI günlük asistanından pratik planlama desteği almasına odaklanır.

Uzun vadeli yön sadece yapılacaklar listesi değildir: LumiMate, kullanıcının günlük planlarını, hedeflerini, alışkanlıklarını, ilerlemesini ve zamanla daha geniş kişisel bağlamını anlayan agentic bir yaşam asistanına evrilecek şekilde tasarlanmalıdır. Ancak şu an öncelik gelecek entegrasyonları abartmak değil, stabil ve kaliteli bir MVP çıkarmaktır.

## Mevcut Ürün

Mevcut repodan doğrulananlar:

- Next.js App Router uygulaması.
- Supabase Auth ve Supabase Postgres veri katmanı.
- Supabase MCP üzerinden `Görev Takip` hosted projesi aktif ve sağlıklı görünüyor.
- Login, signup, e-posta doğrulama, şifre unuttum, şifre sıfırlama ve OAuth callback ekranları.
- Today, Plan, Streak, Reports, Suggestions ve Settings dashboard route'ları.
- Görev ekleme, düzenleme, silme, tamamlama ve silmeyi geri alma akışları.
- Progress tutarlılığı için Supabase RPC tabanlı task mutation akışı.
- XP, rank, streak, reports ve suggestions verilerinin ağırlıklı olarak task verisinden türetilmesi.
- `/api/ai/chat` üzerinden çalışan server-side Gemini chat route'u.
- Supabase tabloları üzerinden AI thread/message kalıcılığı.
- Explicit Memory v1: kullanıcı açıkça isterse memory kaydı oluşturma/unutma akışı.
- `ai_logs` ile AI observability MVP.
- Sentry ile runtime/frontend/API exception monitoring.
- Desktop sidebar ve mobil floating navigation kullanan responsive dashboard layout'u.
- `lumimateai.com` Vercel üzerinden canlıdır ve kök route `/login` sayfasına yönlenir.
- Production Vercel env tarafında Supabase, Gemini ve Sentry kayıtları doğrulanmıştır.

Mevcut boşluklar:

- Habit ve goal tabloları var, ancak görünür kullanıcı akışı doğrulanmadı.
- Resend SMTP uygulama kodu bağımlılığı değildir; Supabase Auth SMTP konfigürasyonu olarak ele alınır ve public beta öncesi gerçek e-posta teslimiyle smoke test edilmelidir.
- Rank SVG path'leri seed verisinde var, ancak `public/assets/rank` klasöründe sadece `.gitkeep` bulunuyor.
- Preview env'leri şu an `feature/mobile-ready-refactor` branch'i için scoped doğrulanmıştır; yeni preview branch'lerde env kapsamı ayrıca yönetilmelidir.

## Teknoloji Stack'i

- Next.js 15
- React 19
- TypeScript
- Tailwind CSS
- Supabase SSR/client kütüphaneleri
- Supabase Auth
- Supabase Postgres, RLS ve RPC
- Web chart'ları için Recharts
- İkonlar için lucide-react
- AI assistant için Gemini REST API
- Runtime exception monitoring için Sentry

## Başlangıç

Bağımlılıkları kur:

```powershell
npm.cmd install
```

Örnek env dosyasından lokal env oluştur:

```powershell
Copy-Item .env.local.example .env.local
```

Gerekli değişkenler:

```txt
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
SENTRY_ORG=
SENTRY_PROJECT=
```

Development server'ı çalıştır:

```powershell
npm.cmd run dev
```

Lint ve build:

```powershell
npm.cmd run lint
npm.cmd run build
```

## Ana Route'lar

- `/` route'u `/login` sayfasına yönlendirir.
- `/login` e-posta/şifre login ve Google OAuth başlangıcını yönetir.
- `/signup` e-posta/şifre signup ve Google OAuth başlangıcını yönetir.
- `/verify-email` 6 haneli e-posta doğrulama akışıdır.
- `/forgot-password` recovery kodu ve şifre güncelleme akışıdır.
- `/reset-password` callback/session exchange sonrası şifre sıfırlama akışıdır.
- `/auth/callback` Supabase OAuth/code exchange işlemini tamamlar.
- `/dashboard/today` ana günlük akıştır.
- `/dashboard/plan` haftalık/aylık planlama ve görev düzenleme ekranıdır.
- `/dashboard/streak` task-derived streak ve rank progress gösterir.
- `/dashboard/reports` task-derived haftalık raporları gösterir.
- `/dashboard/suggestions` read-only içgörüleri gösterir.
- `/dashboard/settings` profil, görünüm, yoğunluk ve gizlilik temellerini gösterir.

## Dokümantasyon

Proje dokümantasyonu `docs/` altındadır:

- `docs/PROJECT_CONTEXT.md`
- `docs/ARCHITECTURE.md`
- `docs/DECISIONS.md`
- `docs/AI_AGENT_RULES.md`
- `docs/DESIGN_SYSTEM.md`
- `docs/ROADMAP.md`
- `docs/AI_QA_PLAYWRIGHT.md`
- `docs/AI_OBSERVABILITY.md`
- `docs/SENTRY_MONITORING.md`
- `docs/GIT_PUBLISH_RULES.md`

Gelecekteki AI coding agent'ları değişiklik yapmadan önce bu dosyaları okumalıdır.

## Gelecek Mobile / Monorepo Yönü

Şu an uygulama Next.js web app olarak kalmalıdır; Expo, React Native, Capacitor veya monorepo kurulumu bu fazda yapılmaz.

Uzun vadede LumiMate'in Expo/React Native tabanlı native mobile app'e ve gerekirse monorepo yapısına taşınması isteniyor. Bu yüzden bugünden itibaren:

- UI ve business logic ayrı tutulmalı.
- Domain logic `lib/features` gibi taşınabilir katmanlarda kalmalı.
- React componentleri hesaplama, mapping, validation veya Supabase mutation logic'iyle şişirilmemeli.
- Web'e özel Tailwind/className, DOM, browser API ve Next.js router kullanımı UI/web layer'da kalmalı.
- Native mobile tarafında yeniden yazılacak şey UI olmalı; korunacak şey veri modeli, servisler ve saf business logic olmalı.

## Ürün Prensipleri

LumiMate şu hissi vermeli:

- premium
- temiz
- sakin
- faydalı
- kişisel
- modern
- güvenilir

Şu hislerden kaçın:

- generic todo app
- rastgele AI wrapper
- kalabalık dashboard
- AI slop
- çocukça gamification
- sadece dark hacker interface

## Kapsam Disiplini

Açıkça istenmedikçe şunları ekleme:

- Native mobile app kurulumu
- Expo/React Native/Capacitor kurulumu
- Monorepo kurulumu
- Finance/health entegrasyonları
- Marketplace veya discount sistemi
- Payment/subscription
- Karmaşık automation
- Büyük redesign
- Kullanıcı onayı olmadan veri değiştiren otomatik AI aksiyonları

Mevcut öncelik stabil ve faydalı bir MVP'dir.
