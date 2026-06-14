# AI QA Playwright

Bu dosya AI chat, explicit memory, auth guard ve observability E2E kapsamını özetler.

## Testlerin Amacı

Playwright smoke seti şunları yakalamak için var:

- Unauthenticated API ve route guard'ları.
- Authenticated AI chat'in cevap döndürmesi.
- Raw context/prompt/memory sızıntısı.
- AI'ın task/DB action yaptığını iddia etmemesi.
- Explicit remember/forget akışları.
- Duplicate/ambiguous/sensitive memory guard'ları.
- Chat history ve deterministic thread title davranışı.
- `ai_logs` minimal ve güvenli kayıtları.
- Auth session redirect davranışı.
- AI usage limit RPC entegrasyonu.

Bu testler tam ürün QA değildir; smoke/regression korumasıdır.

## Gerekli Env

```env
E2E_BASE_URL=http://localhost:3000
E2E_USER_EMAIL=
E2E_USER_PASSWORD=
```

Ek gereksinimler:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- migrated `user_memories`
- migrated `ai_logs`
- migrated `ai_usage_daily`

`E2E_USER_EMAIL` veya `E2E_USER_PASSWORD` boşsa authenticated testler skip edebilir.
Authenticated AI chat testleri gerçek quota tüketir; E2E kullanıcısı tercihen `tester` veya `admin` limitinde tutulmalıdır.

## Komutlar

```powershell
npm.cmd run test:e2e
npm.cmd run test:e2e:headed
```

Localhost base URL kullanılırsa Playwright dev server başlatır veya mevcut server'ı reuse eder.

## AI Limit 429 Targeted Smoke

429 davranışı ayrı hedefli smoke olarak doğrulanmalı:

- `user` rolünde 5 başarılı cevap sonrası 6. istek `429` dönmeli.
- Limit doluyken Gemini/LLM çağrısı yapılmamalı.
- Explicit memory komutları Gemini'ye gitmediği için AI kotası tüketmemeli.
- Provider/persistence hatasında sayaç refund edilmemeli.
- Frontend role/client state'e güvenilmemeli.

Bu smoke varsayılan E2E paketine eklenmez; ekstra LLM maliyeti doğurur.

## Garanti Etmez

- AI cevabını deterministik yapmaz.
- Tüm UI responsive kaliteyi doğrulamaz.
- Task/habit/goal mutation test etmez.
- Sentry event gönderimini doğrulamaz.
- Tool calling veya future RAG/vector davranışını doğrulamaz.
- Test kullanıcısının tüm verisini temizlemez.
