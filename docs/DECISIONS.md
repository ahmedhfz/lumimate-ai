# Kararlar

Bu dosya gelecekteki agent'ların önemli ürün ve teknik kararları yanlışlıkla geri almaması için tutulur.

Güncel durum `CURRENT_STATUS.md`, canlı/env doğrulamaları `ENVIRONMENT_STATUS.md`, gelecek backlog alanları `FUTURE_PRODUCT_AREAS.md` içinde tutulur.

## Ürün Kararları

- Today ana günlük akıştır.
- Mevcut app public demo değildir; dashboard route'ları auth gerektirir.
- MVP stabilitesi yeni feature sayısından önemlidir.
- Suggestions mevcut MVP'de read-only içgörülerdir ve otomatik değişiklik uygulamaz.
- Streak şu an ağırlıklı olarak tamamlanan task günlerinden türetilir.
- Reports şu an ağırlıklı olarak task completion ve XP verisinden türetilir.
- AI assistant pratik günlük companion'dır; autonomous data-mutating agent değildir.
- LumiMate uzun vadede yapılacaklar listesinden daha fazlası olabilir; bu vizyon immediate implementation anlamına gelmez.
- Finance, health, subscription, partner rewards ve native mobile gelecek alanlarıdır; MVP scope'una otomatik alınmaz.

## UX/UI Kararları

- Tasarım light-first ve soft lilac/purple brand yönündedir.
- Desktop sidebar kullanılır.
- Mobil floating navigation kullanılır.
- Kartlar ve paneller shared surface class'ları ve theme variable'ları kullanır.
- Settings light, dark ve system appearance mode destekler.
- Dashboard sakin ve odaklı kalmalıdır.
- Business logic, AI veya backend tasklarında ilgisiz UI polish yapılmaz.
- Mevcut design system koruma guardrail'idir; ileride designer-led redesign yapılabilir.

## Auth Kararları

- Supabase Auth kullanılır.
- E-posta/şifre login ve signup desteklenir.
- Login ve signup ekranlarından Google OAuth başlatılır.
- 6 haneli OTP tarzı e-posta doğrulama/recovery UX'i kullanılır.
- Dashboard protection server layout içinde yapılır.
- Ana rota ve login sayfası geçerli Supabase session varsa tekrar login istemeden server-side dashboard'a yönlendirir.
- Kullanıcı çıkış yapmadıkça logged-in kalma davranışı default Supabase Auth session/cookie persistence ile yönetilir; login formunda ayrıca `Beni hatırla` checkbox'ı kullanılmaz.
- Auth cookie yönetimi Supabase SSR middleware ile yapılır.
- Resend SMTP app code dependency'si değildir; e-posta gönderimi Supabase Auth SMTP konfigürasyonu üzerinden yönetilir.

Kurallar:

- Mevcut auth flow'ları kırma.
- Secret expose etme.
- Raw provider error'larını client'a sızdırma.
- Supabase Auth SMTP/OAuth ayarlarını repo kodundan var/yok diye yorumlama; canlı davranışı smoke test ile doğrula.

## Database Kararları

- Supabase Postgres kullanılır.
- User-owned tablolarda RLS kullanılır.
- XP, rank veya streak etkileyen task mutation'ları RPC üzerinden yapılır.
- Çok adımlı task/progress write işlemleri client UI içine yayılmamalıdır.
- Authenticated Data API üzerinden `tasks` için direct insert/update/delete açık tutulmaz; task create/edit/complete/delete akışları RPC sınırında kalır.
- `profiles.total_xp`, `profiles.current_rank_id` ve system timestamp alanları kullanıcı tarafından doğrudan güncellenemez; client update sadece güvenli profil alanlarıyla sınırlıdır.
- Auth sonrası user kayıtlarını hazırlamak için `bootstrap_user` kullanılır.
- Privileged RPC internals mümkün olduğunca public execution surface dışında tutulur.
- Hosted DB state'i local migration dosyalarıyla aynı varsayılmaz.

Kurallar:

- Frontend sorununu çözmek için RLS zayıflatma.
- Schema veya migration'ları rahatça değiştirme.
- Açıkça istenmedikçe eski migration history düzenleme; yeni migration tercih et.
- Hosted DB veya advisor bilgisi gerekiyorsa canlı doğrulama yap.

## AI Kararları

- Mevcut provider Gemini'dir ve server-side API route üzerinden çağrılır.
- `GEMINI_API_KEY` server-side kalmalıdır.
- AI route başarılı olursa chat mesajları persist edilir.
- Provider'a gönderilen history sınırlıdır.
- AI route provider error'larını server-side loglar ve client'a generic mesaj döner.
- AI, veri oluşturduğunu/güncellediğini/sildiğini iddia etmemelidir.
- AI chat konu başlıkları ek provider çağrısı yapmadan ilk kullanıcı mesajından deterministic olarak türetilir.
- Explicit Memory v1 sadece açık komutlarla çalışır; otomatik implicit memory extraction yapılmaz.
- Memory kayıtları `user_memories` tablosunda user-owned/RLS korumalı tutulur ve soft delete kullanır.
- Memory yönetimi için Settings içinde `AI ve Bellek` yüzeyi kullanılır.
- `ai_logs` ürün içi AI observability tablosudur; raw prompt, raw context, kullanıcı mesajı veya raw memory content loglanmaz.
- `TODAY_ASSISTANT_PROMPT_VERSION` güncel değeri `today-assistant-v3.6` olarak loglanır.
- Sentry runtime exception monitoring için kullanılır; `ai_logs` yerine geçmez.

Yön:

- Prompt'lar maintainable kalmalı.
- AI pratik, kısa ve context-aware olmalı.
- Generic productivity filler'dan kaçınılmalı.
- Gelecekteki agentic actions açık kullanıcı onayı, backend validation, RLS ve ownership kontrolü gerektirir.

## Tool Calling Kararı

- Tool calling production-ready değildir.
- `ai_tool_calls` tablosu mevcut implementation değildir.
- User confirmation, backend validation, RLS ve ownership kontrolü olmadan AI data mutation yapılmaz.
- Tool calling detayları `AI_TOOL_CALLING_PLAN.md` içinde tutulur.

## Gamification Kararları

- XP var.
- Rank progression var.
- Streak display var.
- Rank seed 20 level tanımlar.
- Rank SVG asset'leri olmadığı için mevcut UI fallback badge görselleri kullanır.
- Gamification motive etmeli ama çocukça olmamalı.
- Rank bazlı discount/reward fikirleri gelecek fikridir, MVP scope'u değildir.

## Teknik Kararlar

- Mevcut app framework'ü Next.js olarak kalır.
- npm ve `package-lock.json` kullanılır.
- Mevcut fazda Expo, React Native, Capacitor veya monorepo eklenmez.
- Uzun vadede Expo/React Native native app ve gerekirse monorepo yapısına geçme isteği vardır.
- Taşınabilir business logic `lib/features` yönünde korunur.
- UI componentleri render, event handling ve minimum UI state ile sınırlı kalmalıdır.
- Web'e özel Tailwind/className UI layer'da kalmalıdır.
- Shared logic browser-only API'lerden uzak tutulmalıdır.
- Runtime monitoring Sentry ile yapılır.

## Docs Kararları

- `AGENTS.md` agent ana giriş dosyasıdır.
- Her task öncesi `CURRENT_STATUS.md`, `DECISIONS.md` ve `DOCS_INDEX.md` kontrol edilir.
- Davranış, mimari, risk, phase veya karar değişirse ilgili docs güncellenir.
- Commit istenirse commit öncesi docs güncelliği kontrol edilir.
- Documentation-only değişikliklerde doğrulama `git diff --check` ile yapılır.

## Henüz Doğrulanmayanlar

- Google OAuth provider ayarları.
- Supabase Auth SMTP/Resend tesliminin uçtan uca başarılı olduğu.
- Habit ve goal UI/UX implementation.
- Daily plan generation implementation.
- Native mobile ve monorepo strategy timeline.
- Institution/brand partnership modeli.
- Hosted migration drift'in güncel durumu.

## Karar Değiştirme Kuralları

- Ürün kararlarını sadece açık kullanıcı talimatı veya açık repo gerçekliğiyle değiştir.
- Küçük, odaklı, PR boyutunda değişiklikleri tercih et.
- Bir karar mevcut kodla çelişiyorsa kod değişmeden önce çelişkiyi dokümante et.
- Gelecek fikri istenirse önce MVP'ye mi roadmap'e mi ait olduğunu kontrol et.
- Refactor çalışmasını user-facing behavior değiştirmek için gerekçe yapma.
