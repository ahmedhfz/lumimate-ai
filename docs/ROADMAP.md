# Roadmap

## Mevcut Durum

Repodan doğrulananlar:

- MVP web app Next.js üzerinde mevcut.
- Supabase Auth uygulamaya bağlı.
- Supabase schema, RLS ve migration dosyaları var.
- Task CRUD uygulanmış.
- Task completion progress'i RPC üzerinden güncelliyor.
- Today, Plan, Streak, Reports, Suggestions ve Settings route'ları var.
- Server-side Gemini AI chat var.
- AI chat mesajları persist ediliyor.
- Explicit Memory v1 var; sadece açık "hatırla/unut" komutlarıyla çalışıyor.
- Settings içinde AI kişiselleştirme ve aktif bellek kayıtlarını yönetme yüzeyi var.
- `ai_logs` ile AI observability MVP var.
- Sentry runtime exception monitoring kurulmuş durumda.
- Responsive dashboard layout var.
- Supabase MCP üzerinde hosted proje `ACTIVE_HEALTHY` durumda.
- Hosted public schema'da beklenen ana tablolar RLS açık şekilde mevcut.
- `lumimateai.com` Vercel üzerinden canlı ve `/login` sayfasına yönleniyor.

Mevcut boşluklar:

- Habits ve goals schema içinde var, ancak doğrulanmış user-facing flow yok.
- Settings kısmen localStorage-backed; AI/bellek yönetimi Supabase `user_memories` tablosuna bağlı.
- Rank SVG asset'leri eksik, seed data bunları referanslıyor.
- AI daily plan generation görünür flow olarak uygulanmamış.
- Resend SMTP Supabase Auth tarafında ele alınır; repo içinde Resend package/env beklenmez.
- E-posta teslimi ve Google OAuth public beta öncesi canlı smoke test gerektirir.
- Yeni preview branch'lerde Vercel env scope'u ayrıca yönetilmeli; mevcut branch için env'ler doğrulanmıştır.
- Supabase hosted migration history ile lokal migration dosya listesi birebir aynı görünmüyor; schema mevcut olsa da migration drift riski ayrıca yönetilmeli.
- Supabase security advisor, leaked password protection'ın kapalı olduğunu bildiriyor.

## Hemen Öncelikler

1. MVP flow'larını stabilize et:
   - Auth.
   - Dashboard route protection.
   - Task CRUD.
   - Task completion/progress.
   - AI chat persistence.
   - Memory explicit command flow.
   - AI observability ve Sentry monitoring.
   - Responsive Today ve Plan ekranları.

2. Core UX'i iyileştir:
   - Today empty/loading/error state'leri.
   - Task modal ergonomisi.
   - Plan selected-day clarity.
   - Mobile floating nav safety.

3. Teknik belirsizliği azalt:
   - UI-heavy dosyalardan kalan domain logic'i ayır.
   - Settings persistence kararını netleştir.
   - Rank asset stratejisini çöz.

## Phase 1: MVP Stabilization

Amaç:

> Kullanıcının günlük kullanabileceği güvenilir küçük ürünü çıkar.

İşler:

- Login, signup, verify email, forgot/reset password ve Google OAuth'u doğrula.
- Dashboard redirect'lerinin doğru çalıştığını doğrula.
- Task create/edit/delete/complete/undo flow'larını doğrula.
- Completion sonrası XP/rank/streak update'lerini doğrula.
- Authenticated user ile `/api/ai/chat` GET/POST doğrula.
- AI error'larını client'ta generic tut.
- Production env variable, Supabase Auth SMTP/OAuth ayarları ve e-posta teslimini doğrula.
- Supabase leaked password protection ayarını public beta öncesi açmayı değerlendir.
- `npm.cmd run lint` ve `npm.cmd run build` geçmeye devam etmeli.

## Phase 2: Product Polish

Amaç:

> Mevcut MVP'nin net, premium ve faydalı hissetmesini sağla.

İşler:

- Today hierarchy'yi kalabalıklaştırmadan iyileştir.
- Task modal validation ve mobile behavior'ı iyileştir.
- Plan weekly/monthly clarity'yi güçlendir.
- Reports/Streak/Suggestions copy'sini task-derived veriyle uyumlu hale getir.
- Empty state'leri actionable yap.
- Amaç buysa kalan localStorage-backed settings persistence'ını Supabase'e taşı.
- Rank badge/SVG görsel yönünü çöz.

## Phase 3: AI Assistant Improvements

Amaç:

> Assistant'ı generic chatbot değil, pratik günlük companion haline getirmek.

İşler:

- Boş gün, yoğun gün ve tüm görevler bitmiş gün senaryolarını test et.
- Prompt davranışını sıkılaştır.
- Cevapları kısa ve aksiyon odaklı tut.
- Hallucinated task veya database mutation iddiasından kaçın.
- Explicit memory davranışını sadece kullanıcı komutlarıyla sınırlı tut.
- `ai_logs` ve Sentry sinyallerini regression/debug için kullan.
- Sadece backend validation varsa ve kullanıcı onaylıysa action flow ekle.
- Structured daily plan generation'ı yalnızca MVP task/AI loop stabil olduktan sonra düşün.

## Phase 4: Uzun Vadeli Agentic Life Assistant

Amaç:

> LumiMate'i üretkenlik dashboard'undan daha derin bir yaşam yönetimi asistanına evriltmek.

Gelecek fikirleri:

- Expo/React Native native mobile app.
- Web + mobile + shared logic için gerekirse monorepo.
- AI daily plan generation.
- Habit ve goal intelligence.
- Daily check-ins ve reflection.
- Proactive assistant behavior.
- Daha derin personalization.
- Finans verisi entegrasyonu.
- Sağlık verisi entegrasyonu.
- Kurum/marka partnerlikleri.
- Rank bazlı discount veya reward.
- Daha geniş automation.

Bunlar immediate MVP task değildir.

## Gelecek Mobile / Monorepo Hazırlığı

Bu hedef şu an implementation işi değildir, ancak mimari kararları etkilemelidir.

Hazırlık kuralları:

- UI ve business logic ayrı tutulmalı.
- `lib/features` altındaki type, mapper, selector, calculation, validation ve service yapısı genişletilmeli.
- Page/component dosyaları domain logic ile şişirilmemeli.
- Web-only Tailwind/DOM/Next.js bağımlılıkları shared logic'e taşınmamalı.
- Native app başladığında yeniden yazılması beklenen katman UI olmalı; korunacak katman iş mantığı ve veri modeli olmalı.

## Şimdi Değil

Açıkça istenmedikçe şu an yapma:

- Native mobile app kurulumu.
- Expo/React Native/Capacitor kurulumu.
- Monorepo kurulumu.
- Finance integration.
- Health integration.
- Marketplace.
- Discount/reward sistemi.
- Payment/subscription.
- Complex automation.
- Kullanıcı onayı olmadan data mutate eden AI action.
- Büyük visual redesign.

## Teknik Borç

- `lib/dashboard-data.ts` hâlâ birden fazla domain builder içeriyor.
- Reports/streak/suggestions logic'i ileride dedicated feature module'lerine taşınmalı.
- Settings tamamen Supabase-backed değil; AI/bellek bölümü Supabase-backed, görünüm/yoğunluk hâlâ localStorage-backed.
- Bazı auth error fallback'leri provider message gösterebilir.
- Rank asset path'leri ile gerçek dosyalar tutarsız.
- Habit/goal schema görünür UI'dan önce gelmiş durumda.
- Hosted migration history ile lokal migration dosyaları birebir hizalı görünmüyor.
- Supabase leaked password protection kapalı.
- Yeni preview branch'lerde Vercel env scope'u eksik kalabilir.
- Sentry bundle boyutu First Load JS'i artırır; performans etkisi takip edilmeli.
- `npm audit` Playwright ve Next/PostCSS için uyarı veriyor; dependency upgrade ayrı risk azaltma işi olarak ele alınmalı.

## Önerilen Sonraki Adımlar

1. Mevcut Phase 3.5/3.6/3.6.1 değişikliklerini küçük ve anlamlı commitlerle toparla.
2. Public beta öncesi production Auth/SMTP/OAuth ve e-posta teslimini canlı smoke test ile doğrula.
3. Today ve Plan ekranlarını ilk UX polish hedefi olarak tut.
4. Dependency audit uyarılarını ayrı ve kontrollü upgrade task'ı olarak ele al.
5. AI daily plan generation'ı yalnızca MVP loop stabil olduktan sonra tasarla.
