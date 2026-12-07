# Docs Index

Son güncelleme: 2026-11-23

Bu dosya agent'ların tüm docs klasörünü rastgele okumak yerine doğru source-of-truth dosyasını seçmesi için tutulur.

| Dosya | Ne işe yarar | Ne zaman okunur | Ne zaman güncellenir |
| --- | --- | --- | --- |
| `README.md` | Kısa ürün/repo özeti | Yeni geliştirici veya hızlı repo orientasyonu gerektiğinde | Public beta durumu, başlangıç komutları veya ana scope değişince |
| `AGENTS.md` | Agent ana giriş rehberi | Her yeni task başlangıcında | Agent okuma sırası veya çalışma disiplini değişince |
| `docs/AGENT_MISSIONS.md` | Tekrarlayan uzun agent promptları için reusable mission şablonları | Büyük, çok aşamalı veya publish/Supabase/AI/security/docs-only görevlerinde | Yeni mission tipi eklenince veya mission sınırları değişince |
| `docs/CURRENT_STATUS.md` | Güncel ürün/engineering durumu | Her task öncesi | Tamamlanan sistem, blocker, teknik borç veya sonraki task değişince |
| `docs/DECISIONS.md` | Kalıcı ürün ve teknik kararlar | Her task öncesi | Karar değişince veya yeni kalıcı karar alınca |
| `docs/PROJECT_CONTEXT.md` | Ürün problemi, kullanıcı, MVP amacı, vizyon | Ürün scope'u, copy veya roadmap tartışmalarında | Ürün konumu veya kapsam dışı alanlar değişince |
| `docs/ARCHITECTURE.md` | Kalıcı teknik mimari | Backend, frontend, auth, DB, AI route, monitoring işlerinde | Stack, route, data flow veya mimari sınır değişince |
| `docs/ENVIRONMENT_STATUS.md` | Canlı doğrulama/env/deployment durumu | Vercel, Supabase hosted, env, SMTP/OAuth doğrulamalarında | Canlı doğrulama tekrarlandığında veya env scope değişince |
| `docs/DATABASE_BACKUP.md` | Günlük şifreli veritabanı yedeği: tasarım, kurulum, yedeğin içeriği, geri yükleme (yerel prova ve canlı), riskler | Yedek iş akışı, `scripts/backup`, geri yükleme ya da veri kurtarma işlerinde; yeni şema/platform tablosu eklerken | Yedek kapsamı, saklama, şifreleme, sır/rol ya da geri yükleme adımı değişince |
| `docs/ROADMAP.md` | Phase yönü ve mühendislik odağı | Önceliklendirme ve planlama işlerinde | Phase yönü veya aktif odak değişince |
| `docs/ONBOARDING_IMPLEMENTATION_PLAN.md` | Güncel onboarding akışı (tanışma, sayfa tanıtımları) ve tarihsel PR planı | Onboarding, tanıtım, preference contract veya onboarding analytics işlerinde | Onboarding akışı, data contract veya rollout kararı değişince |
| `docs/FUTURE_PRODUCT_AREAS.md` | Şimdi build edilmeyecek ürün alanları | Gelecek fikirleri scope'a sokulmak istendiğinde | Backlog alanı eklenince/çıkarılınca |
| `docs/NUTRITION_PLAN.md` | Beslenme (kalori takibi) özelliğinin kaynak belgesi: kararlar, AI akışı, besin referansı, arayüz ve veri modeli | Beslenme kodu, AI ayrıştırma, besin verisi veya beslenme arayüzü değişirken | Karar, davranış veya veri modeli değişince |
| `docs/PHASE_3_AGENTIC_AI.md` | AI phase amacı ve mevcut AI durumu | AI context, memory, prompt, evaluation işlerinde | AI phase durumu veya uygulama sırası değişince |
| `docs/AI_TOOL_CALLING_PLAN.md` | Asistan araç çağırma: araçlar, yazma politikası, onay/geri al durum makinesi, tavanlar, yeni araç ekleme | Asistan araçları, eylem kartları, `/api/ai/actions` veya `ai_tool_calls` işlerinde | Araç, politika, tavan, durum makinesi veya kart sözleşmesi değişince |
| `docs/GOOGLE_CALENDAR_INTEGRATION.md` | Google Takvim bağlantısı: birden çok Google hesabı ve veri modeli, OAuth akışı, kapsamlar, token şifreleme ve anahtar döndürme, takvim ve Google Görevler araçlarının kuralları, Plan ve Bugün'deki salt-okunur etkinlikler (okuma, takvim seçimi, çift ayıklama, önbellek, gün yerleşimi), GCP/Vercel kurulumu | Takvim bağlantısı, `lib/integrations/google-calendar`, `lib/integrations/google-tasks`, `lib/features/calendar`, takvim ya da Google Görevler araçları işlerinde | Akış, kapsam, hesap kuralı, token saklama, kurulum adımı, takvim ya da Görevler davranışı değişince |
| `docs/WEATHER_INTEGRATION.md` | Hava durumu: Open-Meteo koşulları ve kotaları, şehir ayarı ve `weather_locations`, `get_weather` aracı, kirlilik kararı, önbellek, atıf | Hava aracı, `lib/integrations/weather`, `/api/weather/*` ya da Bağlantılar'daki hava satırı işlerinde | Sağlayıcı, kota/koşul, saklanan konum, araç davranışı veya atıf değişince |
| `docs/PERSONAL_API.md` | Kişisel API (ana ekran kısayolları): `/api/v1/tasks` ve `/api/v1/water` sözleşmesi, anahtar, güvenlik modeli ve tehdit modeli, hız sınırı, HTTP Shortcuts kurulumu | `/api/v1/*`, `lib/personal-api`, kişisel anahtar RPC'leri veya Ayarlar'daki kısayol paneli işlerinde | Uç, sınır, anahtar biçimi, güvenlik modeli veya kurulum adımı değişince |
| `docs/CALENDAR_FEED.md` | Takvim adresi: görevlerin gizli, salt-okunur iCalendar beslemesi (`/api/v1/calendar/<belirteç>.ics`), etkinlik kuralları, belirteç, güvenlik ve tehdit modeli, Google Takvim'e ekleme | `lib/calendar-feed`, takvim adresi RPC'leri veya Ayarlar'daki takvim adresi paneli işlerinde | Besleme içeriği, aralık, belirteç biçimi, güvenlik modeli veya kurulum adımı değişince |
| `docs/AI_READ_ONLY_INSIGHTS_PLAN.md` | AI read-only insight planı | AI öneri/insight davranışı planlanırken | Read-only insight contract, veri kaynağı veya QA planı değişince |
| `docs/AI_OBSERVABILITY.md` | `ai_logs` ürün içi AI observability | AI logging, route_type, token/context sinyali işlerinde | `ai_logs` schema veya log güvenliği değişince |
| `docs/AI_QA_PLAYWRIGHT.md` | Playwright AI smoke/E2E kapsamı | AI davranışı doğrulaması istendiğinde | E2E test kapsamı veya env gereksinimi değişince |
| `docs/SENTRY_MONITORING.md` | Sentry runtime exception monitoring | Sentry config, scrubber, source map işlerinde | Sentry kapsamı veya config değişince |
| `docs/DESIGN_SYSTEM.md` | Liquid glass tasarım sistemi, kabuk ve UI guardrail'leri | UI, responsive, tema, erişilebilirlik ve visual polish işlerinde | Token, primitive, kabuk, responsive sözleşmesi veya redesign policy değişince |
| `docs/GIT_PUBLISH_RULES.md` | Commit, push, PR kuralları | Commit/push/PR istendiğinde | Publish akışı veya commit disiplini değişince |
| `docs/DEPENDENCY_AUDIT_PLAN.md` | Dependency audit cleanup planı | `npm audit`, Expo/RN upgrade veya transitive dependency cleanup planlanırken | Audit snapshot, dependency strategy veya validation gate değişince |
| `docs/MOBILE_BOOTSTRAP_FINAL_SMOKE.md` | M0-M7 mobile bootstrap kapanış ve final smoke özeti | Mobile bootstrap fazının kapanış sonucu veya sonraki mobile phase planlanırken | Final smoke sonucu veya accepted audit risk değişince |
| `docs/M8_MOBILE_AUTH_DATA_FOUNDATION_PLAN.md` | M8 mobile auth/data foundation planı | Mobile auth, session, Today data, deep link hazırlığı veya M8 implementation planlanırken | M8 scope, security decision, data surface veya implementation adımları değişince |
| `docs/M8_MOBILE_SMOKE_REPORT.md` | M8 mobile release gate smoke matrisi, bulgular ve karar | M8 release gate, mobile auth/data smoke veya cihaz/manual doğrulama durumunda | M8 smoke sonucu, blocker veya release gate kararı değişince |

## Source Of Truth Dağılımı

- Ürün bağlamı: `PROJECT_CONTEXT.md`
- Kısa repo özeti: `README.md`
- Güncel durum: `CURRENT_STATUS.md`
- Kalıcı mimari: `ARCHITECTURE.md`
- Canlı env/deployment durumu: `ENVIRONMENT_STATUS.md`
- Veritabanı yedeği ve geri yükleme: `DATABASE_BACKUP.md`
- Kararlar: `DECISIONS.md`
- Phase yönü: `ROADMAP.md`
- Onboarding akışı ve planı: `ONBOARDING_IMPLEMENTATION_PLAN.md`
- AI phase: `PHASE_3_AGENTIC_AI.md`
- AI araç çağırma: `AI_TOOL_CALLING_PLAN.md`
- Google Takvim ve Google Görevler entegrasyonu: `GOOGLE_CALENDAR_INTEGRATION.md`
- Hava durumu (Open-Meteo): `WEATHER_INTEGRATION.md`
- Kişisel API (ana ekran kısayolları): `PERSONAL_API.md`
- Takvim adresi (görevlerin iCalendar beslemesi): `CALENDAR_FEED.md`
- AI read-only insights planı: `AI_READ_ONLY_INSIGHTS_PLAN.md`
- AI logs: `AI_OBSERVABILITY.md`
- Runtime monitoring: `SENTRY_MONITORING.md`
- Dependency audit planı: `DEPENDENCY_AUDIT_PLAN.md`
- Tasarım sistemi ve UI guardrails: `DESIGN_SYSTEM.md`
- Agent kuralları: `AGENTS.md`
- Agent mission şablonları: `AGENT_MISSIONS.md`
- Git/PR kuralları: `GIT_PUBLISH_RULES.md`
- Mobile bootstrap kapanış: `MOBILE_BOOTSTRAP_FINAL_SMOKE.md`
- M8 mobile auth/data foundation: `M8_MOBILE_AUTH_DATA_FOUNDATION_PLAN.md`
- M8 mobile smoke report: `M8_MOBILE_SMOKE_REPORT.md`
