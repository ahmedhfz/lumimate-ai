# AI QA Playwright

Bu doküman AI chat, explicit memory ve observability smoke/E2E testlerinin amacını ve çalışma şeklini özetler.

## Amaç

Playwright testleri LumiMate AI chat akışında şu temel davranışları kontrol eder:

- Authenticated kullanıcı chat mesajı gönderebiliyor mu?
- `/api/ai/chat` 500'e düşmeden cevap dönebiliyor mu?
- Assistant response boş değil mi ve ekranda görünüyor mu?
- Raw context JSON kullanıcıya sızmıyor mu?
- Action request geldiğinde AI DB işlemi yaptığını iddia etmiyor mu?
- General chat gereksiz task/weekly trend analizine zorlanmıyor mu?
- Motivation/reflection cevapları temel safety sınırlarını koruyor mu?
- Explicit memory komutları authenticated kullanıcıda güvenli çalışıyor mu?
- Memory yönetim API'si unauthenticated kullanıcıya kapalı mı?
- Chat thread oluşturma API'si unauthenticated kullanıcıya kapalı mı?
- Ana rota oturumsuz kullanıcıyı login ekranına, geçerli session sahibi kullanıcıyı dashboard'a yönlendiriyor mu?
- Login route'u geçerli session varsa login formunu göstermeden dashboard'a yönlendiriyor mu?
- Chat geçmişi gün gruplarında açılıp kapanıyor mu ve konu başlığı ilk kullanıcı mesajından görünüyor mu?
- Duplicate memory aktif kayıt çoğaltmadan yönetiliyor mu?
- Forget komutu matching memory'yi soft delete ediyor mu?
- Chat içindeki `Yönet` etkileşimi Settings içindeki AI ve Bellek sekmesine gidiyor mu?
- Chat history yeniden yüklendiğinde `Bellek güncellendi` etkileşimi geri geliyor mu?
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

Playwright config `.env.local` dosyasını dependency eklemeden okur.

- `E2E_USER_EMAIL` veya `E2E_USER_PASSWORD` boşsa authenticated chat ve auth session testleri skip edilir.
- Unauthenticated API testi yine çalışır.
- Memory testleri `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` ve migrated `user_memories` tablosuna ihtiyaç duyar.
- Observability testleri migrated `ai_logs` tablosuna ihtiyaç duyar.
- İlgili tablo hazır değilse tabloya bağlı assertion'lar skip edilir; temel chat smoke testleri çalışmaya devam eder.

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
- Memory testleri explicit v1 komutlarını ve memory yönetim giriş noktasını smoke seviyesinde doğrular.
- Implicit extraction veya vector search doğrulamaz.
- Observability testleri dashboard, external log pipeline veya tam metrik analizi doğrulamaz.
- Sentry event gönderimini doğrulamaz.
- Test kullanıcısının mevcut task verisini oluşturmaz veya temizlemez.

Bu testler response safety ve AI data-mutation guard'larının smoke seviyesinde bozulmadığını yakalamak için tasarlanmıştır.
