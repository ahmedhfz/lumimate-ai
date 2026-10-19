# Agent Missions

Bu dosya uzun ve tekrar eden agent promptlarını kısaltmak için reusable mission şablonları tutar. Mission, `AGENTS.md` ve ilgili source-of-truth docs yerine geçmez; sadece görevin güvenli çalışma sınırını ve beklenen doğrulamasını netleştirir.

## Kullanım

- Büyük görevlerde önce `AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/DECISIONS.md`, `docs/DOCS_INDEX.md`, sonra ilgili mission okunur.
- Mission kapsamı açık değilse en yakın mission seçilir ve varsayımlar final raporda yazılır.
- Destructive DB işlemi, production deploy, merge, plan/billing değişikliği ve secret/env değişikliği için açık izin gerekir.
- Routine validation için kullanıcıya dönülmez; blocker yoksa mission tamamlanır.

## release-readiness

### Purpose

Public beta veya release öncesi blocker, risk ve doğrulama durumunu netleştirmek.

### Use when

- Kullanıcı release, public beta, final smoke, go/no-go veya production readiness ister.
- Birden fazla alanın birlikte doğrulanması gerekir.

### Required docs

- `docs/CURRENT_STATUS.md`
- `docs/DECISIONS.md`
- `docs/ENVIRONMENT_STATUS.md`
- `docs/ROADMAP.md`
- İlgili domain docs: AI, Sentry, Supabase veya Playwright.

### Allowed actions

- Read-only repo ve hosted-state analizi.
- İstenen smoke/lint/build komutlarını çalıştırma.
- Küçük docs güncellemesi.
- Kullanıcı açık izin verdiyse commit/push/PR.

### Not allowed

- Yeni feature başlatmak.
- Migration apply, production deploy veya merge yapmak.
- Secret/env değerlerini yazmak.
- Unrelated refactor veya UI polish yapmak.

### Stop conditions

- Critical blocker bulunursa.
- Auth/CLI/MCP bağlantısı yenileme gerektirirse.
- Hosted state ile repo docs çelişiyor ve güvenli karar verilemiyorsa.

### Default validation

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
```

Gerekirse ilgili E2E veya hosted smoke eklenir.

### Final report format

- Blocker var mı?
- Çalıştırılan doğrulamalar.
- Hosted/env durumu.
- Kalan manuel işler.
- Publish/PR durumu.

## supabase-migration

### Purpose

Supabase migration, RLS, RPC, grant ve hosted/local migration history işlerini güvenli yürütmek.

### Use when

- Kullanıcı Supabase migration apply, repair, RLS/grant smoke veya DB schema review ister.

### Required docs

- `docs/ARCHITECTURE.md`
- `docs/ENVIRONMENT_STATUS.md`
- `docs/DECISIONS.md`
- İlgili migration dosyaları.
- Supabase skill/docs gerekiyorsa güncel CLI/MCP dokümanı.

### Allowed actions

- Migration list/dry-run.
- Read-only MCP SQL sorguları.
- Transaction-wrapped smoke ve rollback.
- Kullanıcı açık izin verdiyse tek hedef migration apply veya history repair.

### Not allowed

- İzin verilmeden hosted DB write.
- `supabase db reset`.
- Migration squash veya legacy rewrite.
- RLS zayıflatma.
- Service role/secret paylaşımı.

### Stop conditions

- Target project ref doğrulanamazsa.
- Dry-run beklenmeyen migration gösterirse.
- Migration apply hata verirse.
- Bir legacy migration'ın etkisi kanıtlanamazsa.

### Default validation

```powershell
supabase migration list --linked
supabase db push --linked --dry-run
git diff --check
```

Apply sonrası MCP schema/RLS/grant/RPC smoke çalıştırılır.

### Final report format

- Target project ref.
- Migration list/dry-run sonucu.
- Apply/repair yapıldı mı?
- MCP smoke özeti.
- Test sonuçları.
- Kalan manuel DB işleri.

## backend-security-review

### Purpose

Backend, API, auth, RLS ve data-flow değişikliklerinde production risklerini yakalamak.

### Use when

- Kullanıcı security review, final review, API/RLS kontrolü veya data leak analizi ister.

### Required docs

- `docs/ARCHITECTURE.md`
- `docs/DECISIONS.md`
- `docs/ENVIRONMENT_STATUS.md`
- İlgili API route, data layer, migration ve test dosyaları.

### Allowed actions

- Diff ve code review.
- Minimal bug/security fix.
- Focused tests ekleme veya düzeltme.
- Auth/RLS smoke çalıştırma.

### Not allowed

- Büyük refactor.
- Güvenlik dışı UI polish.
- Client input'a user_id güvenen yeni akış.
- Raw prompt, secret, PII veya user-owned data leak'i kabul etmek.

### Stop conditions

- Yetkisiz erişim, cross-user data leak veya PII leak doğrulanırsa.
- Fix kapsamı büyük refactor gerektirirse.
- Test ortamı gerçekçi doğrulama yapamıyorsa ve risk yüksekse.

### Default validation

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
```

Riskli backend değişiklikte ilgili E2E/API/RLS smoke eklenir.

### Final report format

- Blocker findings.
- Minor findings.
- Düzeltilenler.
- Security/privacy sonucu.
- Test sonuçları.
- Kalan riskler.

## ai-backend-phase

### Purpose

AI backend, memory, prompt, observability ve quota değişikliklerini güvenli ve ölçülebilir yürütmek.

### Use when

- Kullanıcı AI chat, context builder, memory, quota, AI logging veya prompt davranışı ister.

### Required docs

- `docs/PHASE_3_AGENTIC_AI.md`
- `docs/AI_OBSERVABILITY.md`
- `docs/AI_QA_PLAYWRIGHT.md`
- `docs/AI_TOOL_CALLING_PLAN.md` gerekiyorsa.
- `docs/DECISIONS.md`

### Allowed actions

- Prompt/context/data-flow analizi.
- Server-side AI route fixleri.
- AI logs ve quota smoke.
- Playwright AI QA veya focused tests.

### Not allowed

- AI'a kullanıcı onayı olmadan data mutation yetkisi vermek.
- Raw prompt/context/user message/memory content loglamak.
- Client role bilgisine güvenmek.
- AI provider (Anthropic) key veya secret expose etmek.

### Stop conditions

- Quota bypass, prompt/data leak veya auth bypass riski varsa.
- Model davranışı test edilemeden release kararı istenirse.
- Tool calling data mutation'a kayıyorsa ve onay/RLS/backend validation yoksa.

### Default validation

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
```

AI davranışı değiştiyse ilgili Playwright AI QA veya targeted API smoke eklenir.

### Final report format

- AI davranış değişikliği.
- Context/memory/logging güvenliği.
- Quota/cost sonucu.
- Test/smoke sonucu.
- Kalan manuel QA.

## pr-finalization

### Purpose

Bir branch'i commit, push ve PR'a hazır hale getirmek.

### Use when

- Kullanıcı final review, commit, push, PR veya publish ister.

### Required docs

- `docs/GIT_PUBLISH_RULES.md`
- `docs/CURRENT_STATUS.md`
- `docs/DECISIONS.md`
- İlgili domain docs.

### Allowed actions

- `git status`, diff ve staged set kontrolü.
- Scope içi validation.
- Explicit path ile stage.
- Kullanıcı açık izin verdiyse commit, push ve PR.

### Not allowed

- `git add -A`.
- Unrelated değişiklikleri stage etmek.
- Dirty worktree'de scope dışı dosya commit etmek.
- Kullanıcı istemeden merge yapmak.

### Stop conditions

- Çalışma ağacı beklenmedik şekilde dirty ise.
- Validation failure varsa.
- Secret/env dosyası diff'e girdiyse.
- Branch/base hedefi belirsizse.

### Default validation

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
```

Docs-only PR için `git diff --check` yeterli olabilir.

### Final report format

- Değişen dosyalar.
- Validation sonuçları.
- Commit hash.
- Branch/upstream.
- PR link.
- Staged/untracked kaldı mı?

## docs-only-update

### Purpose

Application code'a dokunmadan dokümantasyon truth surface'lerini güncellemek.

### Use when

- Kullanıcı docs, AGENTS, roadmap, status, karar veya process dokümanı ister.

### Required docs

- `AGENTS.md`
- `docs/CURRENT_STATUS.md`
- `docs/DECISIONS.md`
- `docs/DOCS_INDEX.md`
- Değiştirilecek ilgili docs dosyaları.

### Allowed actions

- Markdown dosyası ekleme veya küçük güncelleme.
- Docs index/source-of-truth bağlantısı ekleme.
- Terminoloji ve tarih güncellemesi.
- Kullanıcı izin verdiyse docs-only commit/push/PR.

### Not allowed

- Application code, migration, package veya env dosyası değiştirmek.
- Büyük docs rewrite.
- Runtime davranışı değiştirmek.
- Eski truth surface'i silmek veya dağıtmak.

### Stop conditions

- Çalışma ağacı temiz değilse.
- İstenen docs değişikliği runtime/code değişikliği gerektiriyorsa.
- Scope dışı diff varsa.

### Default validation

```powershell
git diff --check
```

### Final report format

- Değişen docs dosyaları.
- Eklenen/güncellenen bölümler.
- Validation sonucu.
- Commit/PR bilgisi.
- Kalan blocker veya manuel iş.
