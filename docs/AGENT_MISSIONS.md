# Agent Missions

Tekrarlayan görevlerin çalışma sınırını ve beklenen doğrulamasını veren şablonlar. Yalnız görev bir mission'ı adıyla isterse uygulanır; `AGENTS.md` ve ilgili source-of-truth docs yerine geçmez.

## Ortak kurallar

- Önce `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/DECISIONS.md`, `docs/DOCS_INDEX.md`, sonra ilgili mission ve orada adı geçen belgeler okunur.
- Kapsam açık değilse varsayımlar final raporda yazılır.
- Destructive DB işlemi, production deploy, merge, plan/billing değişikliği ve secret/env değişikliği için açık izin gerekir. Commit, push ve PR da yalnız kullanıcı açık izin verdiyse yapılır (`docs/GIT_PUBLISH_RULES.md`).
- Secret, service-role ve provider key değerleri paylaşılmaz; rapora, loga ya da repoya yazılmaz.
- Routine validation için kullanıcıya dönülmez; blocker yoksa mission tamamlanır.
- Final rapor: yapılanlar, doğrulama sonuçları, commit/PR durumu, kalan riskler ve manuel işler; mission'a özel ekler aşağıda.

Varsayılan doğrulama (mission başka bir şey yazmıyorsa):

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
```

## release-readiness

Public beta veya release öncesi blocker, risk ve doğrulama durumunu netleştirmek: final smoke, go/no-go, production readiness ya da birden fazla alanın birlikte doğrulanması.

- Belgeler: `docs/ENVIRONMENT_STATUS.md`, `docs/ROADMAP.md`, ilgili domain docs (AI, Sentry, Supabase veya Playwright).
- Yapılabilir: repo ve hosted-state için read-only analiz, istenen smoke/lint/build komutları, küçük docs güncellemesi.
- Yapılmaz: yeni feature, migration apply, production deploy, merge, secret/env değeri yazmak, unrelated refactor veya UI polish.
- Dur: critical blocker bulunursa; auth/CLI/MCP bağlantısı yenileme gerektirirse; hosted state repo docs ile çelişiyor ve güvenli karar verilemiyorsa.
- Doğrulama: varsayılan; gerekirse ilgili E2E veya hosted smoke.
- Raporda ayrıca: blocker var mı, hosted/env durumu.

## supabase-migration

Supabase migration, RLS, RPC, grant ve hosted/local migration history işlerini güvenli yürütmek: apply, repair, RLS/grant smoke, schema review.

- Belgeler: `docs/ARCHITECTURE.md`, `docs/ENVIRONMENT_STATUS.md`, ilgili migration dosyaları; gerekiyorsa güncel Supabase CLI/MCP dokümanı.
- Yapılabilir: migration list/dry-run, read-only MCP SQL sorguları, transaction-wrapped smoke ve rollback; kullanıcı açık izin verdiyse tek hedef migration apply veya history repair.
- Yapılmaz: izinsiz hosted DB write, `supabase db reset`, migration squash veya legacy rewrite, RLS zayıflatma.
- Dur: target project ref doğrulanamazsa; dry-run beklenmeyen migration gösterirse; apply hata verirse; bir legacy migration'ın etkisi kanıtlanamazsa.
- Doğrulama: aşağıdaki komutlar; apply sonrası MCP ile schema/RLS/grant/RPC smoke.
- Raporda ayrıca: target project ref, migration list/dry-run sonucu, apply/repair yapıldı mı, MCP smoke özeti.

```powershell
supabase migration list --linked
supabase db push --linked --dry-run
git diff --check
```

## backend-security-review

Backend, API, auth, RLS ve data-flow değişikliklerinde production risklerini yakalamak: security review, final review, API/RLS kontrolü, data leak analizi.

- Belgeler: `docs/ARCHITECTURE.md`, `docs/ENVIRONMENT_STATUS.md`, ilgili API route, data layer, migration ve test dosyaları.
- Yapılabilir: diff ve code review, minimal bug/security fix, focused test ekleme veya düzeltme, auth/RLS smoke.
- Yapılmaz: büyük refactor; güvenlik dışı UI polish; client input'taki user_id'ye güvenen yeni akış; raw prompt, secret, PII veya user-owned data leak'ini kabul etmek.
- Dur: yetkisiz erişim, cross-user data leak veya PII leak doğrulanırsa; fix büyük refactor gerektirirse; test ortamı gerçekçi doğrulama yapamıyorsa ve risk yüksekse.
- Doğrulama: varsayılan; riskli backend değişiklikte ilgili E2E/API/RLS smoke.
- Raporda ayrıca: blocker ve minor findings, düzeltilenler, security/privacy sonucu.

## ai-backend-phase

AI chat, context builder, memory, prompt, observability/logging ve quota değişikliklerini güvenli ve ölçülebilir yürütmek.

- Belgeler: `docs/PHASE_3_AGENTIC_AI.md`, `docs/AI_OBSERVABILITY.md`, `docs/AI_QA_PLAYWRIGHT.md`; gerekiyorsa `docs/AI_TOOL_CALLING_PLAN.md`.
- Yapılabilir: prompt/context/data-flow analizi, server-side AI route fix'leri, AI logs ve quota smoke, Playwright AI QA veya focused tests.
- Yapılmaz: AI'a kullanıcı onayı olmadan data mutation yetkisi vermek; raw prompt/context/user message/memory content loglamak; client role bilgisine güvenmek; AI provider (Anthropic) key veya secret expose etmek.
- Dur: quota bypass, prompt/data leak veya auth bypass riski varsa; model davranışı test edilemeden release kararı istenirse; tool calling data mutation'a kayıyor ve onay/RLS/backend validation yoksa.
- Doğrulama: varsayılan; AI davranışı değiştiyse ilgili Playwright AI QA veya targeted API smoke.
- Raporda ayrıca: AI davranış değişikliği, context/memory/logging güvenliği, quota/cost sonucu, kalan manuel QA.

## pr-finalization

Bir branch'i commit, push ve PR'a hazır hale getirmek (final review, publish).

- Belgeler: `docs/GIT_PUBLISH_RULES.md`, ilgili domain docs.
- Yapılabilir: `git status`, diff ve staged set kontrolü, scope içi validation, explicit path ile stage; kullanıcı açık izin verdiyse commit, push ve PR.
- Yapılmaz: `git add -A`, unrelated değişiklikleri stage etmek, dirty worktree'de scope dışı dosya commit etmek, kullanıcı istemeden merge.
- Dur: çalışma ağacı beklenmedik şekilde dirty ise; validation failure varsa; secret/env dosyası diff'e girdiyse; branch/base hedefi belirsizse.
- Doğrulama: varsayılan; docs-only PR için `git diff --check` yeterli olabilir.
- Raporda ayrıca: değişen dosyalar, commit hash, branch/upstream, PR linki, staged/untracked kalan var mı.

## docs-only-update

Application code'a dokunmadan docs, AGENTS, roadmap, status, karar veya process dokümanlarını güncellemek.

- Belgeler: değiştirilecek docs dosyaları.
- Yapılabilir: Markdown dosyası ekleme veya küçük güncelleme, docs index/source-of-truth bağlantısı, terminoloji ve tarih güncellemesi.
- Yapılmaz: application code, migration, package veya env dosyası değiştirmek; runtime davranışı değiştirmek; büyük docs rewrite; eski truth surface'i silmek veya dağıtmak.
- Dur: çalışma ağacı temiz değilse; istenen değişiklik runtime/code değişikliği gerektiriyorsa; scope dışı diff varsa.
- Doğrulama: yalnız `git diff --check`.
- Raporda ayrıca: değişen docs dosyaları ve bölümler.
