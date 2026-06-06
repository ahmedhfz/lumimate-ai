# Environment Status

Son güncelleme: 2026-06-06

Bu dosya canlı doğrulama, env, deployment ve hosted servis durumları için tutulur. Secret değerleri hiçbir zaman yazılmaz.

## Son Canlı Doğrulamalar

| Alan | Son doğrulama | Durum |
| --- | --- | --- |
| `https://lumimateai.com` | 2026-06-04, `curl.exe -I -L --max-time 20 https://lumimateai.com` | Vercel cevap veriyor; `/` route'u `307` ile `/login` sayfasına gidiyor, `/login` `200 OK` dönüyor |
| Production auth smoke | 2026-06-06, Playwright ile `https://lumimateai.com` + manuel kullanıcı onayı | Root `/login` redirect, E2E kullanıcıyla login -> `/dashboard/today`, forgot-password recovery request, signup -> verify email mailbox teslimi ve Google OAuth callback tamamlanması doğrulandı |
| Task CRUD/progress smoke | 2026-06-06, lokal branch + hosted Supabase E2E kullanıcı | Today/Plan UI üzerinden create, edit, complete, completion undo, Plan görünürlüğü, delete undo ve final delete cleanup doğrulandı |
| AI QA smoke | 2026-06-06, `npm.cmd run test:e2e` | 13/13 geçti; unauthenticated guard, authenticated chat, explicit memory ve `ai_logs` smoke kapsamı doğrulandı |
| Supabase hosted project status | 2026-06-06, Supabase MCP `get_project` | Project `Görev Takip` / `rvxruspxuqgcdtsqfigh` `ACTIVE_HEALTHY`; region `eu-west-2`; Postgres 17.6.1 |
| Vercel env kayıtları | 2026-06-06, `npx vercel@latest env ls` | Production gerekli Supabase/Gemini/Sentry key adlarını içeriyor; `feature/mobile-ready-refactor` Preview env key'leri branch-scoped mevcut |
| Supabase Auth SMTP/OAuth | 2026-06-06 production smoke + manuel kullanıcı onayı | Login, recovery request, signup verify email mailbox teslimi ve Google OAuth callback tamamlanması doğrulandı |
| Migration drift | 2026-06-06, Supabase MCP `list_migrations` + lokal dosya karşılaştırması | Hosted timestamp'li migration listesi son 9 lokal timestamp'li migration ile hizalı; hosted'da `20260522161655_task_atomic_rpc_and_progress` var, lokalde karşılığı legacy `007_task_atomic_rpc_and_progress.sql`; 001-008 legacy lokal baseline dosyaları hosted migration history'de birebir görünmüyor |
| Supabase advisors | 2026-06-06, Supabase MCP `get_advisors` | Security: leaked password protection disabled WARN. Performance: kullanılmamış index INFO uyarıları; beta öncesi silinmemeli, trafik sonrası tekrar değerlendirilmeli |

## Vercel / Deployment

Repo checkout bilgisi:

- `.vercel/repo.json` içinde project adı `gorev-takip`.
- Local checkout Vercel project id'si ve org id'siyle linkli görünüyor.
- Public domain `lumimateai.com` Vercel üzerinden cevap veriyor.
- Root route auth-first davranışla `/login` sayfasına yönleniyor.

Önceki doğrulanmış notlar:

- Production env içinde Supabase, Gemini ve Sentry key kayıtlarının bulunduğu belirtilmişti.
- Preview env içinde `feature/mobile-ready-refactor` branch'i için Supabase, Gemini ve Sentry kayıtlarının branch-scoped olduğu belirtilmişti.

2026-06-06 doğrulaması:

- Vercel CLI `54.9.1`, `npx` ile read-only kullanıldı.
- Vercel hesabı `ahmedhfz` olarak authenticated.
- Production env içinde şu key adları var: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`.
- Preview env içinde aynı key adları `feature/mobile-ready-refactor` branch scope'u ile mevcut.
- Latest PR preview deployment Ready; PR Vercel check'i başarılı.

Risk:

- Yeni preview branch açılırsa env scope'u otomatik doğru varsayılmamalı.
- Env key varlığı secret değerinin doğru veya güncel olduğu anlamına gelmez; canlı akışla doğrulanmalı.

## Supabase Hosted Durumu

2026-06-06 Supabase MCP ile yeniden doğrulanan bilgiler:

- Project adı: `Görev Takip`.
- Project ref: `rvxruspxuqgcdtsqfigh`.
- Region: `eu-west-2`.
- Status: `ACTIVE_HEALTHY`.
- Database: Postgres 17.6.1, engine 17, GA release channel.
- Supabase Edge Function bulunmuyor; AI akışı Next.js API route üzerinden ilerliyor.

Hosted migration history:

- `20260522161655_task_atomic_rpc_and_progress`
- `20260525184220_harden_ai_message_thread_ownership`
- `20260525184509_restrict_ai_table_grants`
- `20260525184542_restrict_public_helper_function_execute`
- `20260525185240_private_security_definer_rpc_wrappers`
- `20260525185248_add_missing_foreign_key_indexes`
- `20260601204357_create_user_memories`
- `20260602080404_create_ai_logs`
- `20260602081134_add_ai_logs_foreign_key_indexes`
- `20260604211117_lock_down_task_profile_writes`

Migration drift notu:

- Lokalde 20260525184220 sonrası timestamp'li migration dosyaları hosted history ile hizalı.
- Lokalde ayrıca `001`-`008` legacy migration dosyaları var.
- Hosted history'de `20260522161655_task_atomic_rpc_and_progress` olarak görünen kayıt lokalde legacy `007_task_atomic_rpc_and_progress.sql` dosyasına karşılık geliyor.
- Bu şu an smoke testlerde runtime hatası üretmedi; ancak yeni ortam bootstrap/migration replay yapılmadan önce migration history hygiene ayrı bir cleanup task'ı olarak ele alınmalı.

Advisor notları:

- Security advisor tek WARN döndürdü: leaked password protection disabled.
- Performance advisor sadece unused index INFO uyarıları döndürdü. Bu indexler düşük trafik/erken beta koşullarında yanlış pozitif olabilir; veri ve trafik oluşmadan silinmemeli.

## Env Key Yüzeyi

`.env.local.example` içinde belgelenen key'ler:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
SENTRY_ORG=
SENTRY_PROJECT=
E2E_BASE_URL=http://localhost:3000
E2E_USER_EMAIL=
E2E_USER_PASSWORD=
```

Kurallar:

- `NEXT_PUBLIC_*` değerleri browser'a gider; secret yazma.
- `GEMINI_API_KEY`, `SENTRY_AUTH_TOKEN`, service role key ve private token değerleri dokümana yazılmaz.
- Env doğrulaması yapılırken sadece key adı, scope ve var/yok durumu raporlanır.

## Canlı Doğrulama Gerektiren Konular

- Supabase leaked password protection ayarı public beta öncesi dashboard üzerinden açılmalı veya bilinçli risk olarak kabul edilmeli.
- Hosted migration history ile lokal legacy migration dosyaları arasındaki `001`-`008` baseline farkı yeni ortam bootstrap öncesi ayrıca temizlenmeli/netleştirilmeli.
- Supabase performance advisor unused-index INFO uyarıları gerçek beta trafiği sonrası tekrar değerlendirilmeli.
