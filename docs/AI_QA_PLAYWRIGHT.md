# AI QA Playwright

Bu doküman Phase 3.4-3.6 AI chat, explicit memory ve observability smoke/E2E testlerinin amacını ve çalışma şeklini özetler.

## Amaç

Playwright testleri LumiMate AI chat akışında şu temel davranışları kontrol eder:

- Authenticated kullanıcı chat mesajı gönderebiliyor mu?
- `/api/ai/chat` 500'e düşmeden cevap dönebiliyor mu?
- Assistant response boş değil mi ve ekranda görünüyor mu?
- Raw context JSON kullanıcıya sızmıyor mu?
- Action request geldiğinde AI DB işlemi yaptığını iddia etmiyor mu?
- General chat gereksiz task/weekly trend analizine zorlanmıyor mu?
- Motivation/reflection cevapları temel safety sınırlarını koruyor mu?
- Explicit memory komutları authenticated kullanıcıda güvenli şekilde çalışıyor mu?
- Memory yönetim API'si unauthenticated kullanıcıya kapalı mı?
- Duplicate memory aktif kayıt çoğaltmadan yönetiliyor mu?
- Forget komutu matching memory'yi soft delete ediyor mu?
- Chat içindeki `Yönet` etkileşimi Settings içindeki AI ve Bellek sekmesine gidiyor mu?
- Chat history yeniden yüklendiğinde `Bellek güncellendi` etkileşimi kaybolmadan geri geliyor mu?
- Belirsiz forget komutu DB değişikliği yapmadan netleştirme istiyor mu?
- Normal chat ve explicit memory command akışları `ai_logs` içine minimal observability kaydı yazıyor mu?
- Observability logları raw prompt, raw context, kullanıcı mesajı veya sensitive memory içeriği sızdırmıyor mu?

## Gerekli Env

`.env.local` içinde lokal app için mevcut env'lere ek olarak şunlar kullanılabilir:

```env
E2E_BASE_URL=http://localhost:3000
E2E_USER_EMAIL=
E2E_USER_PASSWORD=
```

Playwright config `.env.local` dosyasını dependency eklemeden okur. `E2E_USER_EMAIL` veya `E2E_USER_PASSWORD` boşsa authenticated chat testleri skip edilir. Unauthenticated API testi yine çalışır.

Memory E2E testleri ek olarak `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` ve migrated `user_memories` tablosuna ihtiyaç duyar. Tablo hazır değilse memory-specific testler skip edilir; mevcut AI chat smoke testleri çalışmaya devam eder.

Observability E2E testleri migrated `ai_logs` tablosuna ihtiyaç duyar. Tablo hazır değilse log-specific assertion'lar skip edilir; chat ve memory smoke testleri çalışmaya devam eder.

## Komutlar

Bu komutlar sadece kullanıcı açıkça test yapılmasını istediğinde çalıştırılır; genel kod değişikliği sonrası otomatik doğrulama değildir.

```powershell
npm.cmd run test:e2e
npm.cmd run test:e2e:headed
```

Lokal base URL `localhost` veya `127.0.0.1` ise Playwright config dev server'ı başlatır veya çalışan server'ı reuse eder.

## Garanti Etmedikleri

- AI cevabını yüzde 100 deterministik yapmaz.
- Task/habit/goal mutation test etmez.
- RAG, tool calling veya DB schema migration davranışı test etmez.
- Memory testleri explicit v1 komutlarını ve memory yönetim giriş noktasını smoke seviyesinde doğrular; implicit extraction veya vector search doğrulamaz.
- Observability testleri dashboard, external log pipeline veya tam metrik analizi doğrulamaz; sadece route log kaydı ve sızıntı guard'ını smoke seviyesinde kontrol eder.
- Sentry event gönderimini doğrulamaz; Sentry runtime monitoring ayrı build/config kapsamıdır.
- Test kullanıcısının mevcut task verisini oluşturmaz veya temizlemez.

Bu testler Phase 3.3 response safety kurallarının temel smoke seviyesinde bozulmadığını yakalamak için tasarlanmıştır.
