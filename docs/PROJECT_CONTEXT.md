# LumiMate Proje Bağlamı

## Ürün Özeti

LumiMate kişisel üretkenlik ve yaşam yönetimi dashboard'udur.

Mevcut MVP, kullanıcının günlük görevlerini yönetebildiği, ilerlemesini görebildiği, hafif bir XP/rank/streak döngüsü kurabildiği ve AI günlük asistanından pratik planlama desteği alabildiği bir deneyime odaklanır.

Uzun vadeli ürün yönü yapılacaklar listesinden daha geniştir. LumiMate, kullanıcının günlük hayatını, planlarını, hedeflerini, alışkanlıklarını, ilerlemesini ve zamanla daha geniş kişisel bağlamını anlayan agentic bir yaşam asistanına dönüşmelidir.

## Hedef Kullanıcılar

Ürün yönünden doğrulanan hedefler:

- Bugün ne yapması gerektiğini netleştirmek isteyen kişiler.
- Görevlerini, rutinlerini, hedeflerini ve ilerlemesini takip etmek isteyen kullanıcılar.
- Kalabalık enterprise aracı yerine sakin ve kişisel bir üretkenlik dashboard'u isteyen kullanıcılar.

Bilinmiyor / mevcut repodan doğrulanmadı:

- İlk spesifik müşteri segmenti.
- İlk go-to-market kanalı.
- İlk odağın öğrenci, profesyonel, founder veya genel kullanıcı olup olmadığı.

## Temel Problem

LumiMate günlük karar yorgunluğunu azaltmalıdır.

Temel problem sadece görev saklamak değildir. Ürün, dağınık iş ve kişisel niyetleri net bir günlük akışa çevirmeli; sonra completion, XP, rank, streak, reports ve AI yönlendirmesiyle ilerlemeyi görünür yapmalıdır.

## Mevcut MVP Kapsamı

Repodan doğrulananlar:

- Supabase-backed authentication.
- Login, signup, verify email, forgot password, reset password ve OAuth callback route'ları.
- Dashboard route protection.
- Task summary, task list, task CRUD ve AI chat içeren Today dashboard.
- Haftalık/aylık task görünümleri ve selected-day agenda içeren Plan ekranı.
- Tamamlanan task günlerinden hesaplanan Streak ekranı.
- Task completion ve XP üzerinden üretilen Reports ekranı.
- Read-only task-derived içgörüler içeren Suggestions ekranı.
- Profile display ve local appearance/density preference içeren Settings ekranı.
- Supabase message persistence kullanan server-side Gemini chat route'u.
- Explicit Memory v1: kullanıcı açıkça isterse memory kaydı oluşturma/unutma akışı.
- AI observability: `ai_logs` ile prompt version, token metadata, latency ve success/error sinyali.
- Sentry runtime exception monitoring: frontend, server/API ve edge hata takibi.
- Hosted Supabase projesi aktif ve ana public tablolar RLS açık şekilde mevcut.
- Vercel production domain'i `lumimateai.com` canlı ve uygulamanın auth-first davranışına uygun şekilde `/login` sayfasına yönleniyor.
- Vercel production env içinde Supabase, Gemini ve Sentry kayıtları doğrulanmış durumda.
- Mevcut preview branch `feature/mobile-ready-refactor` için Supabase, Gemini ve Sentry env kayıtları branch-scoped doğrulanmış durumda.

Kısmen mevcut:

- Habits, goals, daily check-ins, daily plans ve daily plan blocks database schema içinde var.
- Bu alanlar için görünür habit, goal, check-in veya AI daily plan akışları mevcut app route'larından doğrulanmadı.
- Resend SMTP Supabase Auth tarafında ele alınır; public beta öncesi gerçek e-posta teslimi ayrıca test edilmelidir.

## Uzun Vadeli Yön

Yön gösteren ürün fikirleri, mevcut implementation değildir:

- Expo/React Native tabanlı native mobile app.
- Gerekirse web + mobile + shared logic için monorepo.
- Agentic günlük planlama.
- Habit ve goal desteğiyle daha derin personalization.
- Proactive assistant davranışı.
- Finansal veri entegrasyonu.
- Sağlık verisi entegrasyonu.
- Kurum veya marka partnerlikleri.
- Rank bazlı indirim kodları veya ödüller.
- Daha geniş yaşam yönetimi otomasyonu.

Bunlar gelecek ihtimalleridir. Açıkça istenmedikçe şu an inşa edilmemelidir.

## Mobile / Monorepo Hazırlığı

Mevcut fazda Next.js web app korunur; Expo, React Native, Capacitor veya monorepo kurulmaz.

Ancak uzun vadede LumiMate'in native mobile app ve muhtemel monorepo yapısına taşınması isteniyor. Bu nedenle bugünden itibaren ürün ve kod kararları şu varsayımla alınmalı:

```txt
UI değişebilir, business logic taşınabilir kalmalı.
```

Pratik anlamı:

- Task, date, AI context, profile, reports, streak ve suggestion logic'i UI component içine gömülmemeli.
- Web UI ve ilerideki native UI ayrı implementation'lar olabilir.
- Ortak kalması gereken kısım data model, mapper, selector, calculation, validation ve service katmanıdır.
- Browser-only API'ler, Tailwind class'ları ve Next.js router kullanımı shared logic'e taşınmamalıdır.

## Şimdilik Kapsam Dışı

- Native mobile app kurulumu.
- Expo, React Native, Capacitor veya monorepo kurulumu.
- Finance ve health entegrasyonları.
- Marketplace, discount veya partner reward sistemleri.
- Payment veya subscription sistemi.
- Ağır automation veya autonomous AI actions.
- Büyük dashboard redesign.
- İstenen işle ilgisiz geniş refactor'lar.

## Ürün Prensipleri

LumiMate şu hissi vermeli:

- Premium.
- Temiz.
- Sakin.
- Faydalı.
- Kişisel.
- Modern.
- Güvenilir.

Şu hislerden kaçınmalı:

- Generic todo app.
- Rastgele AI wrapper.
- Kalabalık dashboard.
- AI slop.
- Çocukça gamification app.
- Dark-only hacker interface.

## AI Agent'lar İçin Önemli Notlar

- Today ana günlük akıştır.
- AI assistant kullanıcının gününü desteklemeli, ürünü domine etmemelidir.
- Memory ve observability kullanıcı güveniyle uyumlu kalmalıdır; raw prompt, raw context, kullanıcı mesajı, raw memory content ve secret değerleri log/monitoring sistemlerine gönderilmemelidir.
- MVP stabilitesi yeni feature sayısından daha önemlidir.
- Gelecekte Expo/native + monorepo hedefi olduğu için yeni logic mümkün olduğunca framework bağımsız yazılmalıdır.
- Repoda görünmeyen feature'ları uygulanmış gibi yazma.
- Ürün yönü ve repo durumu çelişirse çelişkiyi açıkça yaz.
- Kullanıcı açıkça istemedikçe gelecek agentic life-assistant fikirleri roadmap/doküman seviyesinde kalmalı.
