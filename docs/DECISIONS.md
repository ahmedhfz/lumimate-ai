# Kararlar

Bu dosya kalıcı ürün ve teknik kararları tutar. Güncel durum `CURRENT_STATUS.md`, canlı/env durumu `ENVIRONMENT_STATUS.md`, backlog alanları `FUTURE_PRODUCT_AREAS.md` içindedir.

## Ürün

- Kullanıcıya görünen canonical marka `LumiMate AI`, repository ve hosted project slug'ı `lumimate-ai` olarak kullanılır.
- Mevcut `lumimateai.com` domaini, `@lumimate/*` workspace package scope'u, `lumimate:*` browser storage anahtarları ve `lumimate://` mobile deep-link scheme'i geriye dönük uyumluluk için korunur.
- Today ana günlük akıştır.
- Mevcut app public demo değildir; dashboard auth gerektirir.
- MVP stabilitesi yeni feature sayısından önemlidir.
- Suggestions read-only insight üretir; otomatik değişiklik yapmaz.
- Streak ve Reports ağırlıklı olarak task completion/XP verisinden türetilir.
- Guest root `/` placeholder landing gösterir; geçerli session varsa root `/dashboard/today` akışına gider.
- Onboarding signup/login öncesi başlar; signup öncesi LLM çalışmaz ve preview deterministic üretilir.
- Onboarding sonrası ilk görev otomatik oluşturulmaz; Today ekranında kullanıcı onaylı CTA ile mevcut task create akışı kullanılır.
- Habit, goal, daily planning, finance, health, subscription, partner rewards ve native mobile gelecek alanlarıdır; otomatik scope'a alınmaz. İstisna: beslenme takibi.
- 2026-10-19: AI destekli beslenme (kalori) takibi sahip ve partneri için kapsama alındı (`NUTRITION_PLAN.md`). Bu sağlık verisidir: satırlar yalnız sahibine RLS ile okunur, yazmalar kontrollü RPC'lerle yapılır, başka kullanıcıyla paylaşılmaz. Özellik bu iki hesap dışındaki kullanıcılara açılırsa önce açık rıza ve aydınlatma metni (KVKK özel nitelikli veri) eklenir. Diğer health entegrasyonları (giyilebilir cihaz, sağlık uygulaması senkronu vb.) kapsam dışıdır.

## UX/UI

- Light-first, sakin, premium ve soft lilac/purple yön korunur.
- Desktop sidebar ve mobil floating navigation mevcut karardır.
- Responsive davranış `DESIGN_SYSTEM.md` "Responsive sözleşmesi"ne uyar: `lg` yalnız sidebar/shell'i, `xl` sayfa yan kolonlarını açar; `<640` yoğunluk override sistemi korunur ama etkileşimli öğeleri küçültmez; Today'de `<1280` görev kartları sohbetin önünde durur.
- Tema (`data-appearance`/`data-density`) yalnız dashboard shell'inde uygulanır; public/auth sayfaları light kalır.
- Business logic, AI veya backend işlerinde ilgisiz UI polish yapılmaz.
- Büyük redesign açıkça istenmedikçe başlatılmaz.
- Rank SVG asset seti eksik olsa da mevcut fallback launch blocker değildir.

## Auth

- Supabase Auth kullanılır.
- Email/password ve Google OAuth desteklenir.
- Dashboard protection server-side yapılır.
- Geçerli session varsa root/login tekrar login istemeden `/dashboard/today` akışına gider.
- Ayrı `Beni hatırla` checkbox'ı kullanılmaz; session persistence Supabase Auth/cookie akışına bırakılır.
- Raw provider error mesajları kullanıcıya direkt gösterilmez; güvenli Türkçe mesajlara map edilir.
- SMTP/OAuth ayarları repo kodundan yorumlanmaz; Supabase Dashboard ve canlı smoke ile doğrulanır.
- Leaked password protection public beta'da aktif değildir çünkü bu kod/migration ile çözülecek bir repo ayarı değildir. Mevcut public beta kapsamında accepted external platform limitation olarak bilinçli kabul edildi.
- Mobile M8 auth doğrudan Supabase React Native client ile çalışır; yalnızca `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` kullanılır.
- Mobile M8 session persistence için AsyncStorage kullanılır. Bu public beta / M8 için kabul edilen pratik çözümdür; production öncesi SecureStore / Keychain / Keystore tabanlı daha güvenli storage adapter ayrıca audit edilmelidir.
- Mobile M8 deep link scheme hazırlığı `lumimate` olarak yapılır; production OAuth/reset öncesi universal link / app link değerlendirmesi gerekir.

## Database / Supabase

- Supabase görünen proje adı marka ile hizalanabilir; kalıcı project ref, API URL'leri, key'ler ve migration history isim değişikliği için yenilenmez.
- Supabase Postgres ve RLS kullanılır.
- User-owned tablolarda ownership policy gerekir.
- Task/progress etkileyen mutation'lar RPC/service sınırında kalır.
- `tasks` için authenticated direct insert/update/delete açık tutulmaz.
- Web/mobile task create/update/archive/restore/complete/uncomplete akışları direct table mutation değil kontrollü task RPC'leriyle yapılır; kullanıcı silme deneyimi fiziksel delete yerine aynı-ID archive/restore kullanır.
- Profile progress alanları system-owned kabul edilir.
- Privileged RPC internals public execution surface dışında tutulur; public wrapper'lar kontrollü olmalıdır.
- Aynı kullanıcıya ait XP/rank/streak etkileyen bütün task mutation'ları aynı transaction advisory lock'unu alır; progress yalnız `xp_events` ve tamamlanmış task source-of-truth'undan yeniden hesaplanır.
- Task listeleri sınırsız snapshot olarak çekilmez: date-range sorguları en fazla 63 gün, sayfalar en fazla 500 kayıttır; tarihsel gezinme cursor ile yapılır. Reports/Streak client-side global listeden değil bounded aggregate RPC'den beslenir.
- Data read sonucu `ready`, `incomplete` veya `error`; mutation sonucu `ok` veya `error` olarak typed taşınır. DB başarısı gelmeden success toast/close davranışı üretilmez.
- Task category/priority/status/color ve İstanbul tarih kontratı `@lumimate/shared` içindedir. Sadece exact legacy `Is`, canonical `İş` değerine çevrilir; kullanıcı tanımlı diğer kategoriler korunur.
- Mobile auth state'i yalnız Supabase auth event'leriyle uygulanır; aynı kullanıcı bootstrap çağrıları tek promise üzerinde birleştirilir ve session epoch guard stale async sonucu engeller. Bootstrap edilmiş kullanıcının token refresh event'leri signed-in ekranı bootstrapping'e düşürmez.
- Task/analytics RPC'leri için eski şema fallback'i tutulmaz. Geriye uyumlu forward migration'lar app deploy'undan önce hosted ortama uygulanır; böylece yeni kod eksik RPC ile karşılaşmaz. Kullanıcı sayısı küçük olduğu için eski kodun kısa geçiş penceresi, kalıcı ve test edilmeyen fallback yoluna tercih edilir.
- Hosted DB state'i local migration dosyalarıyla aynı varsayılmaz.
- Eski migration history rewrite edilmez; yeni değişiklik için yeni migration tercih edilir.
- Hosted/local legacy baseline farkı yeni ortam bootstrap edilmeden önce ayrıca doğrulanır.
- Onboarding canonical write path `complete_onboarding` RPC'dir; web API route yalnızca authenticated adapter olarak kalır.
- Beslenme tablolarında (`nutrition_profiles`, `foods`, `meal_entries`, `weight_logs`, `water_logs`) authenticated yalnız kendi satırlarını select edebilir; insert/update/delete yalnız `app_private` security definer RPC'leri ve public security invoker wrapper'ları üzerinden yapılır. Onay kartındaki kalemler `add_meal_entries` ile tek transaction'da yazılır; bir kalem geçersizse hiçbiri yazılmaz.
- `user_preferences`, `onboarding_responses` ve `product_events` user-owned RLS ile korunur; anon erişim açılmaz.
- Guest onboarding draft sadece localStorage + TTL ile tutulur; farklı cihaz/browser email verify durumunda draft kaybı accepted limitation'dır.
- `product_events`, `ai_logs` yerine geçmez ve raw answers/prompt/message/PII saklamaz.

## AI

- Provider Anthropic Claude API'dir; 2026-10'da Gemini'den taşındı çünkü planlanan kalori takibi de Claude structured output kullanacak ve tek sağlayıcı tercih edildi. Resmi `@anthropic-ai/sdk` ile server-side API route üzerinden çağrılır.
- `ANTHROPIC_API_KEY` yalnız server-side kalır. Chat modeli `ANTHROPIC_MODEL` env'inden okunur, varsayılan `claude-sonnet-5-5`. 2026-10-19 kararı: kısa sohbet için Opus gereksiz, Sonnet maliyeti yarıya indirir. Kalori/fotoğraf ayrıştırma ayrı route'ta doğruluk için `claude-opus-5-5` kullanacaktır. Model değişikliği kod değişikliği gerektirmez.
- Claude Opus 5.5'te thinking kapatılamaz ve sampling parametreleri kabul edilmez; kısa chat `output_config.effort: "low"` ve 16000 `max_tokens` ile çalışır, cevap uzunluğunu system prompt sınırlar. SDK isteği serverless süre sınırına sığması için 60 sn timeout ve 1 retry ile sınırlanır.
- `ANTHROPIC_MODEL`, `output_config.effort` destekleyen güncel nesil bir model olmalıdır (varsayılan Opus 5.5; Sonnet 5.5 ve Haiku 5.5 de uyumludur). Effort desteklemeyen eski modeller (ör. Haiku 4.5) her istekte 400 döner.
- Safety classifier reddi için server-side fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`) açıktır; fallback desteklemeyen bir modelde istek yalnız seçili modelde çalışır. Nihai `refusal` ve `max_tokens` cevapları kullanıcıya güvenli Türkçe hata olarak döner ve `provider_error` loglanır.
- AI chat auth gerektirir.
- AI task/plan mutate etmez ve mutate ettiğini iddia etmez.
- Explicit Memory v1 yalnızca açık hatırla/unut komutlarıyla çalışır.
- Onboarding cevapları memory değil preference olarak ele alınır; `user_memories` onboarding için kullanılmaz.
- AI context `user_preferences` alanını compact label context olarak okuyabilir; raw onboarding answers, preview veya draft id AI prompt'una gitmez.
- Memory user-owned/RLS korumalıdır ve soft delete kullanır.
- `ai_logs` raw prompt, raw context, raw user message veya raw memory content tutmaz.
- AI endpoint limitsiz bırakılmaz:
  - `user`: 5/gün
  - `tester`: 20/gün
  - `admin`: 100/gün
- Sahip hesaplar (sahip ve partneri) kullanıcı bazlı override ile 1000/gün alır. Override rol limitinin yerine geçer ve `app_private.ai_usage_overrides` içinde yalnız admin SQL ile yönetilir; kullanıcı ID'leri migration'a veya repoya yazılmaz. Kullanıcı override okuyamaz, yazamaz ve kendi limitini yükseltemez.
- Günlük limit server-side RPC ile uygulanır; frontend role bilgisine güvenilmez.
- Explicit memory komutları AI sağlayıcısına gitmediği için günlük AI kotası tüketmez.
- Normal chat için günlük limit provider çağrısından önce uygulanır; consume sonrası provider veya persistence hatasında kullanım sayacı geri alınmaz. Public beta için basit ve güvenli karar budur.
- `refund_ai_daily_usage` authenticated kullanıcıya açık değildir; kullanıcı tarafından direkt RPC ile quota düşürülemez.
- AI chat history tabloları user-owned RLS ile korunur. `ai_messages.role` DB tarafında `user` ve `assistant` ile sınırlıdır. Mevcut SSR route authenticated Supabase client ile yazdığı için DB direct insert ile route insert'i aynı rolde görünür; bu nedenle `assistant` metadata sahteleme riski cost doğurmaz ama history/observability kirliliği olarak accepted limitation kabul edilir.
- Explicit memory aktif kayıt limiti kullanıcı başına 50'dir; soft-delete edilmiş kayıtlar limite dahil değildir.
- Tool calling production-ready değildir; kullanıcı onayı, backend validation, RLS ve ownership kontrolü olmadan data mutation yapılmaz.

## Teknik

- Framework Next.js olarak kalır.
- Production ve CI runtime Node.js 24 LTS hattında kalır; repo `.nvmrc` ile exact patch, `engines.node` ile major sürümü pinler.
- npm ve `package-lock.json` kullanılır.
- npm `11.12.1` package-manager pini korunur.
- Repo npm workspaces + Turborepo monorepo yapısını kullanır.
- Web TypeScript `strict: true` çalışır; root ve TypeScript workspace'leri açık `typecheck` script'i sunar.
- PR CI production credential gerektirmez ve gerçek LLM/hosted data write çalıştırmaz. Authenticated/LLM smoke ayrı manual/scheduled release workflow'unda çalışır; credential eksikliği skip değil açık failure'dır.
- E2E Turbo cache kapalıdır; release kanıtı cache replay'e dayanmaz.
- CSP preview ve development deploylarında report-only doğrulanır. Production deployunda enforce edilir; Supabase, Sentry ve gerekli asset origin'leri explicit allowlist'tedir.
- Mevcut web app `apps/web` altında kalır.
- Mobile app Expo React Native olarak `apps/mobile` altında bootstrap edilir.
- Mobile bootstrap auth, gerçek API entegrasyonu, Supabase değişikliği veya UI redesign içermez.
- Uzun vadede native mobile istenebilir; bu yüzden business logic UI'dan ayrı tutulur.
- Web uygulaması PWA olarak kurulabilir: Android'de Chrome (WebAPK), iOS'ta Safari "Ana Ekrana Ekle". Kurulabilirlik yalnız manifest, ikonlar ve iOS meta'larıyla sağlanır.
- Service worker ve offline önbellek bilinçli olarak eklenmez. AI ve Supabase akışları ağ gerektirdiği için offline değeri düşüktür; service worker ise auth'lu içeriğin önbelleğe alınması ve deploy sonrası bayat asset riski getirir. Offline ihtiyaç doğarsa ayrı kararla eklenir.
- Runtime exception monitoring Sentry ile yapılır.
- `ai_logs` Sentry'nin yerine geçmez; Sentry de AI evaluation yerine geçmez.

## Docs / Publish

- Agent giriş noktası `AGENTS.md`.
- Her task öncesi `CURRENT_STATUS.md`, `DECISIONS.md`, `DOCS_INDEX.md` okunur.
- Davranış, mimari, risk, phase veya karar değişirse ilgili docs güncellenir.
- Commit/push/PR açıkça istenmedikçe yapılmaz.
- Karışık worktree'de `git add -A` kullanılmaz; explicit path stage edilir.
- Documentation-only doğrulama için en az `git diff --check` çalıştırılır.
