# AI Read-Only Insights Plan

> Tarihsel plan (2026-06); asistan artık araçlarla veri değiştirir. Güncel durum için `AI_TOOL_CALLING_PLAN.md` ve `PHASE_3_AGENTIC_AI.md`.

Son guncelleme: 2026-06-26

Bu dokuman AI read-only insights fazi icin plan cikarir. Bu branch docs-only'dir; AI route, prompt, database, migration veya UI kodu degistirmez.

## Karar

Ilk read-only insights adimi autonomous agent veya tool calling degildir.

En basit dogru cozum:

1. Mevcut server-side context builder sinyallerini kullan.
2. Insight'lari typed ve read-only kartlar olarak uret.
3. Gorev, plan veya profil mutation'i yapma.
4. LLM'i ilk MVP'de zorunlu tutma; deterministik insight yeterliyse model cagrisi yapma.

Neden:

- `apps/web/lib/ai/context-builder.ts` bugun zaten today, weekly trend, preference, gamification ve behavioral signal uretiyor.
- `apps/web/lib/dashboard-data.ts` deterministic Suggestions/Reports verisi uretiyor.
- `today-assistant-v3.6` prompt'u read-only sinir koyuyor.
- Playwright AI QA, action request'lerin DB action claim'e donmemesini test ediyor.

## Hedef Davranis

Read-only insight su anlama gelir:

- Kullaniciya durum yorumu, risk sinyali ve onerilen siradaki odagi verir.
- DB'de gorev olusturmaz, tamamlamaz, silmez, ertelemez veya plan kaydetmez.
- "Yaptim", "ekledim", "tamamladim" gibi completion claim uretmez.
- Context yoksa kesin analiz yapmaz; veri azligini belirtir.
- Raw prompt, raw context, raw memory veya raw user message loglamaz.

## MVP Insight Contract

Ilk typed cikti:

```ts
type ReadOnlyInsight = {
  id: string;
  kind: "focus" | "workload" | "momentum" | "recovery";
  severity: "info" | "medium" | "high";
  title: string;
  summary: string;
  evidence: string[];
  suggestedNextStep: string;
};
```

Kurallar:

- `evidence` sadece guvenli, kisa ve kullaniciya ait ozet sinyal tasir.
- Internal id, auth metadata, raw row, prompt veya memory content yok.
- `suggestedNextStep` sadece oneridir; action degildir.

## Veri Kaynaklari

Kullanilabilir:

- `buildUserAIContext` output'u.
- Today task count, completion rate, pending/critical task title ozetleri.
- Weekly trend summary.
- `user_preferences` compact label context.
- Dashboard deterministic reports/suggestions sinyalleri.

Kullanilmaz:

- Raw DB dump.
- Raw onboarding answers.
- Raw AI message history.
- Full memory row/id/timestamp.
- Service role veya private key gerektiren path.

## Onerilen Fazlar

### Faz 1: Deterministik Insight Builder

- Server-side pure function olarak typed insight uret.
- Model cagrisi yapma.
- Existing Suggestions UI ile cakisacaksa once sadece backend/lib seviyesinde planla.
- Unit test ile bos gun, yogun gun, dusuk completion, improving/declining trend senaryolarini kapsa.

### Faz 2: UI Surface Karari

Tek hedef sec:

- `dashboard/suggestions`: Insight kartlari icin dogal yuzey.
- `dashboard/companion`: Chat ile baglantili ama mutation beklentisi yaratabilir.

Oneri: Ilk MVP icin `dashboard/suggestions`.

Neden: Mevcut sayfa zaten read-only insight dilinde; kullanici burada action beklemekten cok yorum bekler.

### Faz 3: Opsiyonel LLM Rewrite

Sadece deterministik insight'lar yeterli olmazsa:

- LLM'e sadece bounded insight payload verilir.
- Model yeni veri uyduramaz.
- Gunluk AI quota kullanir.
- `route_type` olarak yeni bir read-only insight log tipi dusunulur.
- Raw insight input veya kullanici mesajlari loglanmaz.

### Faz 4: QA ve Observability

Testler:

- Auth guard.
- Raw context leak guard.
- Action claim guard.
- Empty context fallback.
- High workload insight.
- Declining weekly trend insight.
- LLM kullaniliyorsa quota ve provider-error fallback.

Observability:

- Baslangicta Sentry runtime exception yeterli olabilir.
- `ai_logs` genisletilecekse migration ayri PR'da yapilir.
- Log alanlari sadece route type, success, latency, context availability ve token metadata gibi ozet sinyaller tasir.

## Not Allowed

- Tool calling baslatmak.
- Kullanici onayi olmadan task mutation.
- Client role bilgisine guvenmek.
- Raw prompt/context/user message/memory loglamak.
- AI provider (Anthropic) key veya secret'i client/mobile tarafina cikarmak.
- Insight bahanesiyle habit/goal feature'i build etmek.

## Validation Gate

Ilk implementation PR'i icin:

```powershell
git diff --check
npm.cmd run lint
npm.cmd run build
npm.cmd run test:e2e
```

AI davranisi veya LLM cagrisi eklenirse:

- `tests/e2e/ai-chat.spec.ts` icinde read-only/action-claim guard genisletilir.
- Provider 429 veya quota dolu senaryo fallback olarak dogrulanir.
- `ai_logs` yaziliyorsa raw leak assertion'i eklenir.

## Exit Kriteri

Bu faz tamam sayilir:

- Kullanici en az 3 guvenli read-only insight alabiliyorsa.
- Insight'lar mevcut task/report/preference sinyaline dayaniyorsa.
- AI hicbir yerde mutation yaptigini iddia etmiyorsa.
- Log ve Sentry yuzeyi raw prompt/context/message sizdirmiyorsa.
- Lint/build/E2E geciyorsa.
