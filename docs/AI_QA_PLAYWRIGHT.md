# AI QA Playwright

Bu dosya AI chat, explicit memory, auth guard ve observability E2E kapsamını özetler.

## Testlerin Amacı

Playwright smoke seti şunları yakalamak için var:

- Unauthenticated API ve route guard'ları: chat, thread oluştur / yeniden adlandır / sil, `GET /api/ai/usage`, memory listele / ekle / düzenle / sil.
- Authenticated AI chat'in cevap döndürmesi.
- Raw context/prompt/memory sızıntısı.
- AI'ın task/DB action yaptığını iddia etmemesi.
- Explicit remember/forget akışları.
- Duplicate/ambiguous/sensitive memory guard'ları.
- Chat history ve deterministic thread title davranışı. "Yeni sohbet" sunucuya istek atmaz; thread ilk mesajla oluşur ve listeye o zaman girer.
- Chat cevabının SSE akışı. Spec cevabı akıştan okur (`start` olayındaki thread, `done` olayındaki cevap, `error` olayındaki `status`); akış öncesi hatalar ve bellek komutları JSON'dur.
- `ai_logs` minimal ve güvenli kayıtları.
- Auth session redirect davranışı.
- AI usage limit RPC entegrasyonu.

Bu testler tam ürün QA değildir; smoke/regression korumasıdır.

## Gerekli Env

```env
E2E_BASE_URL=http://localhost:3000
E2E_USER_EMAIL=
E2E_USER_PASSWORD=
# Yalnızca Vercel korumalı preview smoke için process-level cookie.
E2E_VERCEL_BYPASS_COOKIE=
```

Ek gereksinimler:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- migrated `user_memories`
- migrated `ai_logs`
- migrated `ai_usage_daily`

`E2E_USER_EMAIL` veya `E2E_USER_PASSWORD` boşsa authenticated testler skip edebilir.
Authenticated AI chat testleri gerçek quota tüketir. E2E kullanıcısının 2026-10-30'dan beri 1000/gün override'ı var (`DECISIONS.md`).

## Komutlar

```powershell
npm.cmd run test:e2e
npm.cmd run test:e2e:headed
```

Localhost base URL kullanılırsa Playwright dev server başlatır veya mevcut server'ı reuse eder.

Vercel preview deployment protection açıkken smoke çalıştırılacaksa bypass cookie Vercel CLI ile runtime'da alınır ve `E2E_VERCEL_BYPASS_COOKIE` üzerinden Playwright storage state'e aktarılır. Cookie repo, env dosyası veya log içine yazılmaz; production koruması kapatılmaz.

## AI Limit 429 Targeted Smoke

Durum: 2026-06-14 production targeted smoke geçti.

Doğrulanan davranış:

- `user` rolünde bugünkü sayaç 5/5 iken normal `/api/ai/chat` isteği `429` döndü.
- Limit doluyken reply üretilmedi, chat message persist edilmedi ve `ai_usage_daily.request_count` 5'te kaldı.
- İlgili `ai_logs` kaydı `validation_error` + `ai_daily_limit_reached` olarak yazıldı; model/token alanları boş kaldı.
- Limit doluyken explicit memory command `200` + `memory_ambiguous` döndü ve AI kotası tüketmedi.
- Smoke sırasında oluşan geçici memory-command chat mesajları test sonrası temizlendi.

Bu smoke varsayılan E2E paketine eklenmez; ekstra LLM maliyeti doğurur.

## Garanti Etmez

- AI cevabını deterministik yapmaz.
- Tüm UI responsive kaliteyi doğrulamaz.
- Task/habit/goal mutation test etmez.
- Sentry event gönderimini doğrulamaz.
- Tool calling veya future RAG/vector davranışını doğrulamaz.
- Test kullanıcısının tüm verisini temizlemez.
