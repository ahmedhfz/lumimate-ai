# Docs Index

Son güncelleme: 2026-12-22

Agent'ların tüm docs klasörünü okumak yerine doğru source-of-truth dosyasını seçmesi için. Bir belgenin anlattığı davranış, karar, sözleşme, kurulum ya da durum değişince o belge güncellenir.

| Dosya | Neyin kaynağı | Ne zaman okunur |
| --- | --- | --- |
| `README.md` | Kısa ürün/repo özeti, başlangıç komutları | Hızlı repo orientasyonu gerektiğinde |
| `AGENTS.md` | Agent ana giriş rehberi | Her yeni task başlangıcında |
| `docs/AGENT_MISSIONS.md` | Tekrarlayan görevler için reusable mission şablonları | Görev bir mission'ı adıyla isterse |
| `docs/GIT_PUBLISH_RULES.md` | Commit, push, PR kuralları | Commit/push/PR istendiğinde |
| `docs/CURRENT_STATUS.md` | Güncel ürün/engineering durumu: tamamlanan sistemler, blocker, teknik borç, sonraki task | Her task öncesi |
| `docs/DECISIONS.md` | Kalıcı ürün ve teknik kararlar | Her task öncesi |
| `docs/PROJECT_CONTEXT.md` | Ürün problemi, kullanıcı, MVP amacı, vizyon | Ürün scope'u, copy veya roadmap tartışmalarında |
| `docs/ROADMAP.md` | Phase yönü ve mühendislik odağı | Önceliklendirme ve planlamada |
| `docs/FUTURE_PRODUCT_AREAS.md` | Şimdi build edilmeyecek ürün alanları | Gelecek fikirleri scope'a sokulmak istendiğinde |
| `docs/ARCHITECTURE.md` | Kalıcı teknik mimari: route'lar, veri akışı, auth, DB, AI route, monitoring | Backend, frontend, auth, DB, AI route, monitoring işlerinde |
| `docs/ENVIRONMENT_STATUS.md` | Canlı doğrulama/env/deployment durumu; canlı doğrulama tekrarlandığında da güncellenir | Vercel, Supabase hosted, env, SMTP/OAuth doğrulamalarında |
| `docs/DATABASE_BACKUP.md` | Günlük şifreli veritabanı yedeği: tasarım, kurulum, içerik, geri yükleme (yerel prova ve canlı), riskler | Yedek iş akışı, `scripts/backup`, geri yükleme ya da veri kurtarma işlerinde; yeni şema/platform tablosu eklerken |
| `docs/DESIGN_SYSTEM.md` | Liquid glass tasarım sistemi, kabuk ve UI guardrail'leri | UI, responsive, tema, erişilebilirlik ve visual polish işlerinde |
| `docs/ONBOARDING_IMPLEMENTATION_PLAN.md` | Güncel onboarding akışı (tanışma, sayfa tanıtımları) ve tarihsel PR planı | Onboarding, tanıtım, preference contract veya onboarding analytics işlerinde |
| `docs/NUTRITION_PLAN.md` | Beslenme (kalori takibi): kararlar, AI akışı, besin referansı, arayüz ve veri modeli | Beslenme kodu, AI ayrıştırma, besin verisi veya beslenme arayüzü değişirken |
| `docs/PHASE_3_AGENTIC_AI.md` | AI phase amacı ve mevcut AI durumu | AI context, memory, prompt, evaluation işlerinde |
| `docs/AI_TOOL_CALLING_PLAN.md` | Asistan araçları: yazma politikası, onay/geri al durum makinesi, tavanlar, yeni araç ekleme | Asistan araçları, eylem kartları, `/api/ai/actions` veya `ai_tool_calls` işlerinde |
| `docs/AI_READ_ONLY_INSIGHTS_PLAN.md` | AI read-only insight planı (tarihsel, 2026-06) | AI öneri/insight davranışı planlanırken |
| `docs/AI_OBSERVABILITY.md` | `ai_logs` ürün içi AI observability | AI logging, route_type, token/context sinyali işlerinde |
| `docs/AI_QA_PLAYWRIGHT.md` | Playwright AI smoke/E2E kapsamı, canlı oturumla denetim, ajan test hesabı, Android emülatörü | AI davranışı doğrulaması istendiğinde; `test:live`, `session:*`, `test-account:*` komutlarından önce; Android emülatörü işlerinde |
| `docs/GOOGLE_CALENDAR_INTEGRATION.md` | Google Takvim ve Google Görevler: hesaplar, OAuth ve kapsamlar, token şifreleme ve anahtar döndürme, araç kuralları, Plan ve Bugün'deki etkinlikler, GCP/Vercel kurulumu | Takvim bağlantısı, `lib/integrations/google-calendar`, `lib/integrations/google-tasks`, `lib/features/calendar`, takvim ya da Google Görevler araçları işlerinde |
| `docs/WEATHER_INTEGRATION.md` | Hava durumu: Open-Meteo koşulları ve kotaları, şehir ayarı ve `weather_locations`, `get_weather` aracı, önbellek, atıf | Hava aracı, `lib/integrations/weather`, `/api/weather/*` ya da Bağlantılar'daki hava satırı işlerinde |
| `docs/PERSONAL_API.md` | Kişisel API (ana ekran kısayolları): `/api/v1/tasks` ve `/api/v1/water` sözleşmesi, anahtar, güvenlik ve tehdit modeli, hız sınırı, HTTP Shortcuts kurulumu | `/api/v1/*`, `lib/personal-api`, kişisel anahtar RPC'leri veya Ayarlar'daki kısayol paneli işlerinde |
| `docs/CALENDAR_FEED.md` | Takvim adresi: görevlerin gizli, salt-okunur iCalendar beslemesi, etkinlik kuralları, belirteç, güvenlik ve tehdit modeli | `lib/calendar-feed`, takvim adresi RPC'leri veya Ayarlar'daki takvim adresi paneli işlerinde |
| `docs/SENTRY_MONITORING.md` | Sentry runtime exception monitoring | Sentry config, scrubber, source map işlerinde |
| `docs/DEPENDENCY_AUDIT_PLAN.md` | Dependency audit kararları ve cleanup planı | `npm audit`, Expo/RN upgrade veya transitive dependency cleanup planlanırken |
| `docs/MOBILE_BOOTSTRAP_FINAL_SMOKE.md` | M0-M7 mobile bootstrap kapanışı ve final smoke özeti | Sonraki mobile phase planlanırken |
| `docs/M8_MOBILE_AUTH_DATA_FOUNDATION_PLAN.md` | M8 mobile auth/data foundation planı | Mobile auth, session, Today data, deep link hazırlığı veya M8 implementation planlanırken |
| `docs/M8_MOBILE_SMOKE_REPORT.md` | M8 mobile release gate smoke matrisi, bulgular ve karar | M8 release gate, mobile auth/data smoke veya cihaz/manual doğrulama durumunda |
