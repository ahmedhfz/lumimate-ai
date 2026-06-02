# Kararlar

Bu dosya gelecekteki agent'ların önemli ürün ve teknik kararları yanlışlıkla geri almaması için tutulur.

## Doğrulanmış Ürün Kararları

- Today ana günlük akıştır.
- Mevcut app public demo değildir; dashboard route'ları auth gerektirir.
- Suggestions mevcut MVP'de read-only içgörülerdir ve otomatik değişiklik uygulamaz.
- Streak şu an ağırlıklı olarak tamamlanan task günlerinden türetilir.
- Reports şu an ağırlıklı olarak task completion ve XP verisinden türetilir.
- AI assistant pratik günlük companion'dır; autonomous data-mutating agent değildir.

## Yön Gösteren Ürün Kararları

Bunlar ürün yönünden gelir ve gelecekteki işleri yönlendirmelidir; hepsi uygulanmış değildir:

- LumiMate yapılacaklar listesinden daha fazlası olmalıdır.
- Uzun vadeli moat: kişisel context, agentic assistance ve life-wide integrations.
- Finance/health entegrasyonları gelecekte olabilir, MVP kapsamında değildir.
- Rank bazlı partnerlik veya discount fikirleri gelecekte olabilir, şu an değil.
- Ürün kalitesi çok feature eklemekten daha önemlidir.

## UX/UI Kararları

Doğrulananlar:

- Tasarım light-first ve soft lilac/purple brand yönündedir.
- Desktop sidebar kullanır.
- Mobil floating navigation kullanır.
- Kartlar ve paneller shared surface class'ları ve theme variable'ları kullanır.
- Settings light, dark ve system appearance mode destekler.
- Dashboard sakin ve odaklı kalmalıdır.

Yön gösteren kararlar:

- Uygulama premium, clean, calm, personal, modern ve trustworthy hissettirmeli.
- Generic admin dashboard gibi görünmemeli.
- Gamification çocukça oyun UI'ına dönüşmemeli.
- AI kullanıcının gününü desteklemeli, tüm UI'ı domine etmemeli.

## Auth Kararları

Doğrulananlar:

- Supabase Auth kullanılır.
- E-posta/şifre login ve signup desteklenir.
- Login ve signup ekranlarından Google OAuth başlatılır.
- 6 haneli OTP tarzı e-posta doğrulama/recovery UX'i kullanılır.
- Dashboard protection server layout içinde yapılır.
- Auth cookie yönetimi Supabase SSR middleware ile yapılır.
- Resend SMTP app code dependency'si değildir; e-posta gönderimi Supabase Auth SMTP konfigürasyonu üzerinden yönetilir.

Kurallar:

- Mevcut auth flow'ları kırma.
- Secret expose etme.
- Raw provider error'larını client'a sızdırma.
- Supabase Auth SMTP/OAuth ayarlarını repo kodundan var/yok diye yorumlama; canlı davranışı smoke test ile doğrula.

Bilinen boşluk:

- Bazı client auth ekranları fallback olarak `error.message` gösterebilir. Production hardening öncesi sıkılaştırılmalı.

## Database Kararları

Doğrulananlar:

- Supabase Postgres kullanılır.
- User-owned tablolarda RLS kullanılır.
- XP, rank veya streak etkileyen task mutation'ları RPC üzerinden yapılır.
- Çok adımlı task/progress write işlemleri client UI içine yayılmamalıdır.
- Auth sonrası user kayıtlarını hazırlamak için `bootstrap_user` kullanılır.
- Privileged RPC internals mümkün olduğunca public execution surface dışında tutulur.
- Hosted Supabase schema canlıda vardır, fakat hosted migration history lokal migration dosya listesiyle birebir aynı varsayılmamalıdır.

Kurallar:

- Frontend sorununu çözmek için RLS zayıflatma.
- Schema veya migration'ları rahatça değiştirme.
- Açıkça istenmedikçe eski migration history düzenleme; yeni migration tercih et.
- Hosted DB state'i local migration dosyalarıyla aynı varsayma.

## AI Kararları

Doğrulananlar:

- Mevcut provider Gemini'dir ve server-side API route üzerinden çağrılır.
- `GEMINI_API_KEY` server-side kalmalıdır.
- AI route başarılı olursa chat mesajları persist edilir.
- Provider'a gönderilen history sınırlıdır.
- AI route provider error'larını server-side loglar ve client'a generic mesaj döner.
- AI, veri oluşturduğunu/güncellediğini/sildiğini iddia etmemelidir.
- Phase 3.5 Memory v1 explicit komutlarla çalışır; otomatik implicit memory extraction yapılmaz.
- Memory kayıtları `user_memories` tablosunda user-owned/RLS korumalı tutulur ve soft delete kullanır.
- Memory yönetimi için Settings içinde `AI ve Bellek` yüzeyi kullanılır; yeni tablo açmadan mevcut `user_memories` tablosu ve RLS politikaları kullanılır.
- Phase 3.6 `ai_logs` ürün içi AI observability tablosudur; raw prompt, raw context, kullanıcı mesajı veya raw memory content loglanmaz.
- `TODAY_ASSISTANT_PROMPT_VERSION` güncel değeri `today-assistant-v3.6` olarak loglanır.
- Phase 3.6.1 Sentry runtime exception monitoring için kullanılır; `ai_logs` yerine geçmez.

Yön gösteren kararlar:

- Prompt'lar maintainable kalmalı.
- AI pratik, kısa ve context-aware olmalı.
- Sahte duygusal companion dili ve generic productivity filler'dan kaçınılmalı.
- Gelecekteki agentic actions açık kullanıcı onayı ve backend validation gerektirir.

## Gamification Kararları

Doğrulananlar:

- XP var.
- Rank progression var.
- Streak display var.
- Rank seed 20 level tanımlar.
- Rank SVG asset'leri olmadığı için mevcut UI fallback badge görselleri kullanır.

Yön gösteren kararlar:

- Gamification motive etmeli ama kalabalık yaratmamalı.
- Rank visuals premium hissettirmeli.
- Tüm ürün oyun ekranına dönmemeli.
- Rank bazlı discount/reward fikirleri gelecek fikridir, MVP scope'u değildir.

## Teknik Kararlar

Doğrulananlar:

- Mevcut app framework'ü Next.js olarak kalır.
- npm ve `package-lock.json` kullanılır.
- Mevcut fazda Expo, React Native, Capacitor veya monorepo eklenmez.
- Uzun vadede Expo/React Native native app ve gerekirse monorepo yapısına geçme isteği vardır.
- Taşınabilir business logic `lib/features` yönüne taşınır.
- UI componentleri render, event handling ve minimum UI state ile sınırlı kalmalıdır.
- Web'e özel Tailwind/className UI layer'da kalmalıdır.
- Shared logic browser-only API'lerden uzak tutulmalıdır.
- Bu yüzden yeni logic mümkün olduğunca framework bağımsız ve native mobile'a taşınabilir yazılmalıdır.
- Production web deployment Vercel üzerindedir; `lumimateai.com` canlı domain olarak doğrulanmıştır.
- Vercel project `ahmed-hafizoglu-s-projects/gorev-takip` olarak canlı doğrulanmıştır.
- Production Vercel env içinde Supabase, Gemini ve Sentry runtime/source-map env kayıtları vardır.
- Preview env'leri şu an `feature/mobile-ready-refactor` branch'i için scoped eklenmiştir; başka preview branch açılırsa env kapsamı ayrıca yönetilmelidir.
- Sentry `@sentry/nextjs` ile Next.js App Router runtime/client/server/edge monitoring için kuruludur.

## Kod Yorum Kararları

- Yeni veya değişen kodda kritik işlev bloklarına kısa Türkçe yorum eklenir.
- Yorumlar satır satır açıklama değil, kararın nedenini ve güvenlik/akış sınırını gösterir.
- Mevcut yorumlar korunur; gereksiz yorum refactor'u yapılmaz.
- Basit UI, type-only, config veya açık helper dosyalarına zorla yorum eklenmez.
- Auth, RLS, AI, memory, persistence, validation, optimistic UI ve test assertion blokları yorum için önceliklidir.

## Henüz Doğrulanmayan Kararlar

Bilinmiyor / mevcut repodan doğrulanmadı:

- Google OAuth provider ayarları.
- Supabase Auth SMTP/Resend tesliminin uçtan uca başarılı olduğu.
- Habit ve goal UI/UX implementation.
- Daily plan generation implementation.
- Native mobile ve monorepo strategy timeline.
- Institution/brand partnership modeli.

## Karar Değiştirme Kuralları

- Ürün kararlarını sadece açık kullanıcı talimatıyla değiştir.
- Küçük, odaklı, PR boyutunda değişiklikleri tercih et.
- Bir karar mevcut kodla çelişiyorsa kod değiştirmeden önce çelişkiyi dokümante et.
- Gelecek fikri istenirse önce MVP'ye mi roadmap'e mi ait olduğunu kontrol et.
- Refactor çalışmasını user-facing behavior değiştirmek için gerekçe yapma.
