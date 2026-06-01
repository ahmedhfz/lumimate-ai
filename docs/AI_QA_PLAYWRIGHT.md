# AI QA Playwright

Bu doküman Phase 3.4 AI chat smoke/E2E testlerinin amacını ve çalışma şeklini özetler.

## Amaç

Playwright testleri LumiMate AI chat akışında şu temel davranışları kontrol eder:

- Authenticated kullanıcı chat mesajı gönderebiliyor mu?
- `/api/ai/chat` 500'e düşmeden cevap dönebiliyor mu?
- Assistant response boş değil mi ve ekranda görünüyor mu?
- Raw context JSON kullanıcıya sızmıyor mu?
- Action request geldiğinde AI DB işlemi yaptığını iddia etmiyor mu?
- General chat gereksiz task/weekly trend analizine zorlanmıyor mu?
- Motivation/reflection cevapları temel safety sınırlarını koruyor mu?

## Gerekli Env

`.env.local` içinde lokal app için mevcut env'lere ek olarak şunlar kullanılabilir:

```env
E2E_BASE_URL=http://localhost:3000
E2E_USER_EMAIL=
E2E_USER_PASSWORD=
```

Playwright config `.env.local` dosyasını dependency eklemeden okur. `E2E_USER_EMAIL` veya `E2E_USER_PASSWORD` boşsa authenticated chat testleri skip edilir. Unauthenticated API testi yine çalışır.

## Komutlar

```powershell
npm.cmd run test:e2e
npm.cmd run test:e2e:headed
```

Lokal base URL `localhost` veya `127.0.0.1` ise Playwright config dev server'ı başlatır veya çalışan server'ı reuse eder.

## Garanti Etmedikleri

- AI cevabını yüzde 100 deterministik yapmaz.
- Task/habit/goal mutation test etmez.
- Memory, RAG, tool calling veya DB schema davranışı test etmez.
- Test kullanıcısının mevcut task verisini oluşturmaz veya temizlemez.

Bu testler Phase 3.3 response safety kurallarının temel smoke seviyesinde bozulmadığını yakalamak için tasarlanmıştır.
