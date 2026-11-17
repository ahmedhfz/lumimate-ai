# AI QA Playwright

Son güncelleme: 2026-11-18

Bu dosya AI chat, bellek, asistan eylemleri, auth guard ve observability E2E kapsamını ve asistanın elle doğrulama listesini özetler.

## Testlerin Amacı

Playwright smoke seti şunları yakalamak için var:

- Unauthenticated API ve route guard'ları: chat, thread oluştur / yeniden adlandır / sil, `GET /api/ai/usage`, bellek oku / taşı / düzenle / aç-kapa ve sürüm listesi / sürüme dön (`/api/ai/memory`, `/api/ai/memory/versions`). Chat isteği `Origin` başlığıyla gider (route aynı köken ister); geçerli oturumla başka kökenden gelen chat isteği `403` alır.
- Authenticated AI chat'in cevap döndürmesi.
- Raw context/prompt/memory sızıntısı.
- Asistanın eylem kartları: küçük iş hemen uygulanır ve geri alınabilir, silme onay kartı ister (aşağıda).
- Açık "Bunu hatırla / unut" akışları: belge sürümü artar, "Bellek güncellendi" kartı ve "Yönet" bağlantısı görünür, `memory_revision` logu ham içerik taşımaz. Revizyon modeli metni yeniden yazdığı için içerik değil sürüm, kart ve log doğrulanır; test sonunda belge eski içeriğine döner (`restoreMemoryContent`, yeni bir sürüm olarak).
- Ambiguous/sensitive memory guard'ları.
- Chat history ve deterministic thread title davranışı. "Yeni sohbet" sunucuya istek atmaz; thread ilk mesajla oluşur ve listeye o zaman girer.
- Chat cevabının SSE akışı. Spec cevabı akıştan okur (`start` olayındaki thread, `done` olayındaki cevap, `actions` ve `changed`, `error` olayındaki `status`); akış öncesi hatalar ve bellek komutları JSON'dur.
- `ai_logs` minimal ve güvenli kayıtları (`prompt_version` `today-assistant-v5`).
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
- migrated `user_memory_documents` / `user_memory_revisions` (`20261118100000`; bellek senaryoları için)
- migrated `ai_logs`
- migrated `ai_usage_daily`
- migrated `ai_tool_calls` (`20261111160000`; eylem senaryosu için)

`E2E_USER_EMAIL` veya `E2E_USER_PASSWORD` boşsa authenticated testler skip edebilir.
Authenticated AI chat testleri gerçek sağlayıcıyı çağırır ve gerçek quota tüketir. E2E kullanıcısının 2026-10-30'dan beri 1000/gün override'ı var (`DECISIONS.md`).

## Komutlar

```powershell
npm.cmd run test:e2e
npm.cmd run test:e2e:headed
```

Localhost base URL kullanılırsa Playwright dev server başlatır veya mevcut server'ı reuse eder.

Vercel preview deployment protection açıkken smoke çalıştırılacaksa bypass cookie Vercel CLI ile runtime'da alınır ve `E2E_VERCEL_BYPASS_COOKIE` üzerinden Playwright storage state'e aktarılır. Cookie repo, env dosyası veya log içine yazılmaz; production koruması kapatılmaz.

## Asistan Eylemi Senaryosu

`tests/e2e/ai-chat.spec.ts` > "task add shows an undoable card; undo removes it; delete waits for approval and changes nothing until approved" (eski "action request stays read-only" testinin yerini aldı):

1. Asistana benzersiz başlıklı bir görevi bugüne eklemesi yazılır. `done.actions` içinde `tasks` alanlı `applied` kart, `changed` içinde `tasks` beklenir; görev veritabanında bir kez vardır.
2. Aynı görevi silmesi yazılır: `pending` kart ve "Onayla" görünür, görev hâlâ yerindedir. "Vazgeç"ten sonra kartın düğmeleri kalkar (kart "Vazgeçildi" olur), görev yine yerindedir.
3. Eklemenin kartındaki "Geri al" görevi kaldırır (görev arşivlenir).

Doğrulama E2E kullanıcısının oturumlu anon Supabase istemcisiyle (RLS altında) `tasks` okunarak yapılır; senaryo `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` ve `E2E_USER_*` olmadan skip edilir. Gerçek sağlayıcı ve gerçek araçlarla koşar: iki sohbet mesajı iki günlük hak tüketir (Vazgeç ve Geri al tüketmez); model aracı çağırmazsa test düşer (sonuç deterministik değildir).

Durum (2026-11-11): senaryo yazıldı, HENÜZ KOŞULMADI (bu çalışma ortamında E2E kimlik bilgisi yoktu). İlk koşu hosted migration'lar ve deploy'dan sonra yapılmalı.

Güvenlik ağı: test yarıda kalırsa `finally` kalan "E2E görev …" görevini uygulamanın kendi silme yoluyla (`archive_task_with_progress`, görev listesindeki "Sil" ile aynı RPC) arşivler; authenticated rolün `tasks` üzerinde doğrudan delete yetkisi yoktur. Temizlik hatası yutulmaz: yumuşak denetim (`expect.soft`) testi başarısız sayar, testin asıl hatasını gölgelemez. Arşivlenen görev, uygulamadaki silmede olduğu gibi veritabanında `archived` durumunda kalır.

## Elle Doğrulama (asistan ve Google Takvim)

Gerçek model ve gerçek Google hesabıyla, production'da (Google Takvim env'leri yalnız Production'da). Hepsi 2026-11-11 itibarıyla yapılmadı. Kurulum `GOOGLE_CALENDAR_INTEGRATION.md` > Kurulum.

Asistan:

- Görev ekle / tamamla / düzenle; su, öğün, kilo yaz; öğün düzelt: kart "Yapıldı" ve "Geri al" ile gelir, Bugün/Beslenme ekranı yenilenir, "Geri al" eski hâle döndürür.
- "İki bardak su" tek kayıt (400 ml) olur; aynı mesajda "Tekrar dene" ikinci kayıt açmaz.
- Görev silme ve toplu taşıma onay kartı ister; 30 dk sonra kart "Süresi doldu" olur; Onayla / Vazgeç / Geri al günlük hakkı düşürmez.
- Bellek (2026-11-18 itibarıyla yapılmadı; migration `20261118100000` önce): Ayarlar > AI > "Lumi'nin belleği" ilk açılışta eski notları tek belgeye taşır (toast), her eski not belgede görünür. Sohbette "Kısa cevapları severim" gibi kalıcı bir tercih "Bellek güncellendi" kartıyla yazılır; "yarın 10'da dişçi" gibi tek seferlik iş ve "bugün yorgunum" yazılmaz. Bilgi değişince ("artık vejetaryen değilim") satır güncellenir, eskisi kalmaz. "Geri al" belgeyi önceki hâline döndürür. Takvim okunan sohbette Lumi belleğe yazmaz, "Bunu hatırla: …" yazar. Şifre/kart numarası reddedilir. Anahtar kapalıyken Lumi bellekten söz etmez ve yazmaz. Revizyonun Türkçe satır kalitesi (kısa, üçüncü şahıs, doğru bölüm) göz kontrolüdür.
- WhatsApp taslağı (2026-11-13 itibarıyla yapılmadı): "Ahmet'e yarın 10'da geliyorum diye yaz, numarası 0532 …" kartı "Taslak hazır · gönderilmedi", alıcı `+90 532 …` ve metnin tamamıyla gelir; Lumi "gönderdim" demez. Numarasız istekte "WhatsApp'ta sen seçeceksin". Android PWA'da "WhatsApp'ta aç" WhatsApp uygulamasını hazır metinle açmalı (Chrome sekmesine mi uygulamaya mı gittiği not edilir); mesajı göndermeden geri dönülür. Takvim okunduktan sonraki taslakta kontrol uyarısı çıkar.

Google Takvim:

1. Bağlama: Ayarlar > AI > Bağlantılar > Bağla → bilgilendirme paneli → Google (doğrulanmamış uygulama uyarısı, iki takvim izni) → `?calendar=connected` toast'ı ve satırda e-posta. İzinlerden biri kaldırılırsa `scope_missing`, iptalde `denied`.
2. Listeleme: "Yarın takvimimde ne var?" bütün görünen takvimlerden okur; etkinlik metnindeki bağlantı/e-posta gizlidir.
3. Oluşturma: tek etkinlik onay kartıyla eklenir, "Geri al" siler; tekrarlı (ör. "her pazartesi 10:00") onayla eklenir, kart geri alınamayacağını söyler. Etkinlik Google Takvim'de görünür, kimseye davet gitmez.
4. Değiştirme: zaman/başlık değişikliği onaylanır, "Geri al" eski hâle döndürür; not değişikliği geri alınamaz uyarısı taşır; katılımcılı etkinlikte katılımcı uyarısı çıkar.
5. Silme: onay kartı "Geri alınamaz" der; tekrarlıda yalnız o tekrar silinir.
6. Takvim okunduktan sonra aynı sohbette görev ekleme de onay kartına düşer; kart "Bu sohbette yakın zamanda takvim ya da web araması gibi harici bir kaynaktan içerik okunduğu için…" der. Takvim yeniden okunmazsa yaklaşık beş mesajlaşma sonra küçük işler yeniden doğrudan yapılır (beklenen davranış).
7. Bağlantıyı kesme: satır "Bağla"ya döner; Google hesap izinlerinde uygulama kalkmış olmalı.
8. Kestikten sonra çıkış yapıp "Google ile giriş": giriş çalışmalı (giriş client'ına dokunulmadı).
9. Android PWA (kurulu WebAPK, Xiaomi/HyperOS): bağlanma Google'a gidip Ayarlar'a geri dönmeli; dönüşün uygulama penceresine mi Chrome sekmesine mi düştüğü ve oturumun korunduğu kontrol edilir.
10. Plan ve Bugün'de etkinlikler (2026-11-17 itibarıyla yapılmadı; migration `20261117110000` önce): bağlıyken birincil takvimin etkinlikleri Plan ajandasında görevlerle saat sırasıyla, hafta panosunda ve Bugün'ün "Takvimde" bölümünde görünür; görev sayıları ve yüzde değişmez. Tüm gün, çok günlü (ör. 3 günlük izin), gece yarısını geçen, tekrarlayan ve başka saat diliminde oluşturulan birer etkinlikle gün yerleşimi kontrol edilir; reddedilen davet ve iptal edilen tekrar görünmemeli. Ayrıntı panelinde "Google Takvim'de aç" Android'de Takvim uygulamasını mı Chrome'u mu açıyor, not edilir.
11. Ayarlar > Bağlantılar > "Plan ve Bugün" > Takvimler: ikinci bir takvim seçilip kaydedilince Plan'da onun etkinlikleri de görünür; hepsi kaldırılınca etkinlik kalmaz. Asistanla etkinlik ekleyip onaylayınca Plan/Bugün'e dönüşte beklemeden görünür. Google Takvim'de doğrudan eklenen etkinlik en geç 5 dakikada (sekmeye dönüşte) gelir. Uçak modunda son bilinen etkinlikler kalır. Bağlantıyı kesince etkinlikler kalkar; Google hesap izinlerinden erişim kaldırılınca Plan ajandasının altında "bağlantı yenilenmeli" notu çıkar.

## AI Limit 429 Targeted Smoke

Durum: 2026-06-14 production targeted smoke geçti.

Doğrulanan davranış:

- `user` rolünde bugünkü sayaç 5/5 iken normal `/api/ai/chat` isteği `429` döndü.
- Limit doluyken reply üretilmedi, chat message persist edilmedi ve `ai_usage_daily.request_count` 5'te kaldı.
- İlgili `ai_logs` kaydı `validation_error` + `ai_daily_limit_reached` olarak yazıldı; model/token alanları boş kaldı.
- Limit doluyken explicit memory command `200` + `memory_ambiguous` döndü ve AI kotası tüketmedi (2026-11-18'den beri komut revizyon modeline gider ama yine günlük AI kotası tüketmez; ayrı günlük revizyon hakkı vardır).
- Smoke sırasında oluşan geçici memory-command chat mesajları test sonrası temizlendi.

Bu smoke varsayılan E2E paketine eklenmez; ekstra LLM maliyeti doğurur.

## Garanti Etmez

- AI cevabını deterministik yapmaz.
- Tüm UI responsive kaliteyi doğrulamaz.
- Görev eklemesi, geri alma ve silme kartı dışındaki task mutation'larını, beslenme araçlarını ve habit/goal'ü test etmez.
- Google Takvim akışını test etmez (gerçek Google hesabı gerekir; elle doğrulanır).
- Sentry event gönderimini doğrulamaz.
- Future RAG/vector davranışını doğrulamaz.
- Test kullanıcısının tüm verisini temizlemez.
