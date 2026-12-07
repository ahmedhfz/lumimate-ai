# AI QA Playwright

Son güncelleme: 2026-11-23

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
- `ai_logs` minimal ve güvenli kayıtları. `prompt_version` beklentisi sabit metin değil, uygulamanın sabitleridir (`apps/web/lib/ai/today-assistant.ts`): normal sohbet logu hedefin `AI_WEB_SEARCH_ENABLED` bayrağına göre `TODAY_ASSISTANT_PROMPT_VERSION` ya da `TODAY_ASSISTANT_WEB_PROMPT_VERSION` (canlıda bayrak açık: web ekli sürüm), bellek komutu logu her zaman taban sürüm.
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
7. Tek hesabı kaldırma ("Kaldır" → onay paneli): satır "Bağla"ya döner; Google hesap izinlerinde uygulama kalkmış olmalı.
8. Kaldırdıktan sonra çıkış yapıp "Google ile giriş": giriş çalışmalı (giriş client'ına dokunulmadı).
9. Android PWA (kurulu WebAPK, Xiaomi/HyperOS): bağlanma Google'a gidip Ayarlar'a geri dönmeli; dönüşün uygulama penceresine mi Chrome sekmesine mi düştüğü ve oturumun korunduğu kontrol edilir.
10. Plan ve Bugün'de etkinlikler (2026-11-17 itibarıyla yapılmadı; migration `20261117110000` önce): bağlıyken birincil takvimin etkinlikleri Plan ajandasında görevlerle saat sırasıyla, hafta panosunda ve Bugün'ün "Takvimde" bölümünde görünür; görev sayıları ve yüzde değişmez. Tüm gün, çok günlü (ör. 3 günlük izin), gece yarısını geçen, tekrarlayan ve başka saat diliminde oluşturulan birer etkinlikle gün yerleşimi kontrol edilir; reddedilen davet ve iptal edilen tekrar görünmemeli. Ayrıntı panelinde "Google Takvim'de aç" Android'de Takvim uygulamasını mı Chrome'u mu açıyor, not edilir.
11. Ayarlar > Bağlantılar > "Plan ve Bugün" > Takvimler: ikinci bir takvim seçilip kaydedilince Plan'da onun etkinlikleri de görünür; hepsi kaldırılınca etkinlik kalmaz. Asistanla etkinlik ekleyip onaylayınca Plan/Bugün'e dönüşte beklemeden görünür. Google Takvim'de doğrudan eklenen etkinlik en geç 5 dakikada (sekmeye dönüşte) gelir. Uçak modunda son bilinen etkinlikler kalır. Hesabı kaldırınca etkinlikler kalkar; Google hesap izinlerinden erişim kaldırılınca Plan ajandasının altında "bağlantı yenilenmeli" notu çıkar.
12. Birden çok hesap (2026-11-25 itibarıyla yapılmadı; ön koşullar hazır: migration `20261123100000` hosted'da, GCP'de Google Tasks API + `tasks` kapsamı açık): Ayarlar'da "Hesap ekle" ile ikinci bir Google hesabı eklenir; toast hesabın e-postasını söyler, liste iki satır olur, ilk hesap "Varsayılan hesap" kalır. Google'da hesap seçici gelmeli. Üçüncü hesaptan sonra "Hesap ekle" yerini "En fazla 3 Google hesabı bağlanabilir." notuna bırakır. Aynı hesabı yeniden eklemek yeni satır açmaz (seçim ve varsayılanlık korunur).
13. Plan ve Bugün iki hesapla: iki hesabın birincil takvim etkinlikleri birlikte görünür; ayrıntı panelinde takvim adının altında hesabın e-postası; "Google Takvim'de aç" etkinliği doğru hesapta açar (masaüstü ve Android). İki hesabın da gördüğü bir etkinlik (ör. bir hesabın diğerini davet ettiği toplantı ya da paylaşılan takvim) bir kez görünür. Takvim seçimi panelinde takvimler hesap başlıklarıyla gruplu, toplam 10 sınırı iki hesap birlikte sayılır; bir hesaptan diğerine takvim taşıyıp kaydetmek tek seferde geçer.
14. Hesaplardan birinin iznini Google hesap izinlerinden kaldır: Plan ajandasının altındaki not o hesabın e-postasını söyler, diğer hesabın etkinlikleri görünmeye devam eder; Ayarlar'da o satır "Yeniden bağla" gösterir ve yeniden bağlama Google'da o hesabı önerir (`login_hint`).
15. Varsayılan hesap ve asistan: "Yarın 10'da toplantı ekle" kartında "Takvim: … · <varsayılan hesap e-postası>" yazar; Ayarlar'da "Varsayılan yap" ile diğer hesap seçilince yeni kart o hesabı söyler. "İş hesabıma ekle" ya da e-postayla hesap söylemek o hesaba yazar; "Yarın takvimimde ne var?" iki hesabı da okur. Varsayılan hesabı "Kaldır" onay paneli yerine geçecek hesabı söyler; kaldırınca diğer hesap varsayılan olur ve onun Google izni yerinde kalır.
16. Google Görevler: Görevler kutusunu işaretlemeden bağlanan hesapta satırda "Google Görevler'e erişim yok. İzin ver" notu çıkar; "İzin ver" Google'da izni ekler ve not kalkar. "Google Görevler'ime 'fatura öde' ekle" onay kartıyla Google Görevler'e eklenir, "Geri al" siler; "Google görevlerimi listele" açık görevleri getirir, tamamlama kartıyla görev Google'da tamamlanır ve geri alınır. Yalnız "görev ekle" denince LumiMate görevi eklenir (Google Görevler'e değil). Hiçbir hesapta izin yokken Lumi Google görevi istenince izni nasıl vereceğini söyler. Google görevleri Plan ve Bugün'de görünmez.

## AI Limit 429 Targeted Smoke

Durum: 2026-06-14 production targeted smoke geçti.

Doğrulanan davranış:

- `user` rolünde bugünkü sayaç 5/5 iken normal `/api/ai/chat` isteği `429` döndü.
- Limit doluyken reply üretilmedi, chat message persist edilmedi ve `ai_usage_daily.request_count` 5'te kaldı.
- İlgili `ai_logs` kaydı `validation_error` + `ai_daily_limit_reached` olarak yazıldı; model/token alanları boş kaldı.
- Limit doluyken explicit memory command `200` + `memory_ambiguous` döndü ve AI kotası tüketmedi (2026-11-18'den beri komut revizyon modeline gider ama yine günlük AI kotası tüketmez; ayrı günlük revizyon hakkı vardır).
- Smoke sırasında oluşan geçici memory-command chat mesajları test sonrası temizlendi.

Bu smoke varsayılan E2E paketine eklenmez; ekstra LLM maliyeti doğurur.

## Canlı Oturumla UI Denetimi (gerçek veri, yazmasız)

Kod: `apps/web/tests/live/`. Gerçek hesabın verisiyle ekran denetimi için bir kez giriş yapılır, oturum repo dışında
(`~/.lumimate-oturum/`, `LIVE_SESSION_DIR` ile değişir) saklanır; içeriği loglanmaz, commit edilmez.

```powershell
npm.cmd run session:login             # başlıklı Chrome açılır; e-posta ya da Google ile giriş yapınca kaydedip kapanır
npm.cmd run session:login -- --plain  # Google otomasyonlu tarayıcıyı reddederse: otomasyonsuz Chrome, girişten sonra pencereyi kapat
npm.cmd run session:refresh           # taramadan önce, tek süreçte: oturumu geçerli kılar, yeni token'ları geri yazar
npm.cmd run session:smoke             # Bugün giriş ekranına düşmeden açılıyor ve görev okuması token'la geçiyor mu
npm.cmd run test:live                 # apps/web/tests/live/**/*.spec.ts (global setup yenilemeyi kendisi yapar)
```

- Oturum ölürse (ör. çıkış yapıldı, token iptal edildi) yenileme ve smoke "Yeniden giriş gerekli: npm run session:login" der.
- Refresh token yalnız `session.json`'da ve yenileme adımında kullanılır. Tarayıcı context'lerine giden çerezlerde
  refresh token geçersiz bir yer tutucudur ve `**/auth/v1/token` engellenir: paralel context'ler (ya da süresi dolunca
  sunucu proxy'si) oturum ailesini döndüremez, Supabase'in refresh token reuse tespitine takılmaz. Yenileme dosya
  kilidiyle tek yazıcılıdır; her test context'i açılırken access token'ın en az 15 dk (`LIVE_SESSION_MIN_MINUTES`)
  kalması sağlanır, bu yüzden 1 saati aşan taramalar da sürer.
- Spec'ler `test`/`expect`'i `apps/web/tests/live/fixtures.ts`'ten alır: `tests/live/` kökünden `./fixtures.ts`,
  `tests/live/audit/<alan>/` altından `../../fixtures.ts` (diğer modüller de aynı: `../../write-shield.ts`,
  `../../session-store.ts`, `../../paths.ts`).
  Her context'te yazma kalkanı vardır: yazma RPC'leri, tablo yazmaları, auth değişiklikleri (çıkış dahil), uygulamanın
  `/api/**` yazmaları ve model uçları (`/api/ai/**`, `/api/nutrition/**`), Sentry/Vercel analitiği sahte cevapla
  yutulur. Okuma RPC'leri (`get_`/`list_`, `calendar_feed_events`) ve salt-okunur POST'lar (Google Takvim
  etkinlik/takvim listesi) geçer. Sunucunun kendi yazmaları (dashboard açılışındaki idempotent `bootstrap_user`)
  engellenemez.
- Kalkan logu koşu başınadır: `test-results/live/write-shield-<koşu>.jsonl` (koşu kimliği global setup'ta üretilir,
  yolu koşu başında yazdırılır). Log hiç silinmez, paralel koşular birbirini ezmez; eski dosyalar elle temizlenir.
  `WRITE_SHIELD_LOG=<yol>` verilirse o dosyaya eklenir. Global setup'sız kullanımda (responsive matris)
  `test-results/live/write-shield.jsonl`.
- Engellenen yazma RPC'si istemcinin beklediği sahte sonucu alır (bilinmeyen RPC `null`): sil/geri al görev kimliğini
  (`archive_task_with_progress`, `restore_task_with_progress`), görev ekleme yeni kimliği, tekrarlı ekleme ilk örneğin
  satırını, beslenme yazmaları (`upsert_food`, `save_recipe`, `save_saved_meal`, `add_water_log*`, `add_meal_entries`)
  istekten kurulan satırı döner; liste `write-shield.ts` içindeki `DEFAULT_RPC_RESULTS`'tır. Spec kendi sonucunu
  `test.use({ liveShield: { rpcResults } })` ya da `newLiveContext(browser, { shield: { rpcResults } })` ile verir:
  düz değer ya da istek argümanlarıyla çağrılan `(args) => sonuç`.
- Kendi context'ini açan spec: oturumlu için `newLiveContext(browser, opts)`, oturumsuz sayfa (ör. `/login`) için
  `newAnonContext(browser, opts)` (boş storageState, yazma kalkanı yine açık). Bu `test` içinde düz
  `browser.newContext()` canlı oturumu sessizce devralır ve kalkan kurmaz; kullanma.
- Hazırlık sinyali olarak `networkidle` kullanma: bu hedefte hiç oluşmaz (açık kalan bağlantılar), bekleme hep zaman
  aşımına kadar sürer. Somut sinyal bekle: İlerleme'de `main[aria-busy="false"]`, Plan'da yükleme bitince `main`'den
  kalkan `aria-busy`, belirli bir cevap (smoke `page.waitForResponse(…/rpc/list_tasks_in_date_range)` bekler) ya da
  beklenen öğenin görünmesi.
- Zaman aşımları: `actionTimeout` 15 sn, `navigationTimeout` 30 sn (`LIVE_ACTION_TIMEOUT_MS`,
  `LIVE_NAVIGATION_TIMEOUT_MS`; spec `test.use({ actionTimeout })` ile değiştirebilir). `newLiveContext`/`newAnonContext`
  context'leri de bunları alır; bulunamayan seçici testi dakikalarca asmaz.
- Gizli veri: trace varsayılan kapalıdır. `LIVE_TRACE=retain-on-failure` (ya da başka bir Playwright trace modu) yalnız
  hata ayıklarken ve dar bir test için aç: trace istek başlıklarını (access token, apikey) ve sayfa verisini saklar;
  işin bitince `test-results/live/artifacts`'ı sil, paylaşma. `route.fetch()` ağ hatasında Playwright başlıkları hata
  mesajına yazar; kalkan, gördüğü ilk istekten sonra worker'daki tüm `route.fetch` hatalarında başlık/token
  değerlerini gizler (konsol ve `error-context.md` temiz kalır). Açık koruma için `safeRouteFetch(route, opts)`
  (`fixtures.ts`). Korunmayanlar: `page.request`/`context.request` hataları, kalkan henüz hiç istek görmeden yapılan
  ilk `route.fetch`, açılmış trace ve HTML/JSON reporter'ın adım hataları (yapılandırma `list` kullanır).
- Yerel hedef: `LIVE_BASE_URL=http://localhost:3001` (aynı oturum, çerez `localhost` için yeniden kurulur; yerel uygulama
  aynı Supabase projesine bağlı olmalı). Responsive matris: `RESPONSIVE_E2E=1 RESPONSIVE_LIVE_SESSION=1` (hedef
  `E2E_BASE_URL`). Başka araçlar için refresh token'sız storageState: `~/.lumimate-oturum/storage-state.live.json`
  ve `storage-state.local.json` (yenileme adımı günceller).
- `LIVE_ACCOUNT=test` (varsayılan `real`) aynı yazmasız denetimi ajan test hesabının oturumuyla koşar (aşağıda).
  Gerçek yazma için ayrı yapılandırma gerekir; bu değişken onu açmaz.

## Ajan Test Hesabı (canlıda gerçek yazma)

Kod: `apps/web/tests/live/test-account/`, yapılandırma `apps/web/tests/live/playwright.test-account.config.ts`.
Öğün ekleme, geri alma, Google Takvim/Görevler gibi akışların canlıda GERÇEKTEN denenmesi için yalnız ajanlara ait
bir test hesabı. Gerçek kullanıcıların verisine yazma olmaması işin ölçütüdür; her katman şüphede kapalı başarısız
olur. Gerçek hesabın akışı (yukarıdaki bölüm) değişmedi.

Kullanıcının bir kez yapacağı adımlar (ajan şifre kullanmaz, hesap açmaz):

1. Atılabilir bir Gmail hesabı aç (gerçek kişisel hesap DEĞİL).
2. `npm.cmd run session:login:test`: açılan Chrome penceresinde (kendi profili `~/.lumimate-oturum-test/chrome-profile`)
   bu Gmail'le giriş yap. İlk giriş hesabı sabitler (`~/.lumimate-oturum-test/test-account.json`); sonraki girişlerde
   başka hesap kaydedilmez, gerçek hesabın kayıtlı oturumuyla aynı hesap hiç sabitlenmez. Google reddederse
   `npm.cmd run session:login:test -- --plain`.
3. Hosted SQL (Supabase SQL Editor, yalnız admin): migration `20261125100000_add_agent_test_accounts` uygulandıktan
   sonra test hesabını işaretle. Kimlik ya da e-posta repoya yazılmaz; yer tutucuyu SQL Editor'da doldur:
   `insert into app_private.agent_test_accounts (user_id, note) select id, 'ajan test hesabı' from auth.users where email = '<TEST_GMAIL>';`
   Kontrol: `select count(*) from app_private.agent_test_accounts;` tam 1 olmalı. Gerçek kullanıcıların e-postası buraya
   asla yazılmaz.
4. `npm.cmd run test-account:seed` ve `npm.cmd run session:smoke:test`.

```powershell
npm.cmd run session:login:test          # test hesabıyla giriş (ilk girişte sabitler)
npm.cmd run session:refresh:test        # test oturumunu yeniler (önce yerel kimlik denetimi)
npm.cmd run test-account:seed           # örnek veri (tekrar koşmak çoğaltmaz; değişmiş seed görevini tarih, saat, ad, not ve önceliğiyle örneğe döndürür)
npm.cmd run test-account:reset          # yalnız örnek veriyi kaldırır; önce bakmak için: -- --dry-run
npm.cmd run session:smoke:test          # duman: Bugün'de görev ekle → Plan'da görevin gününde gör → sil (gerçek yazma, saatten bağımsız)
npm.cmd run test:live:test-account      # tests/live/test-account/**/*.spec.ts
```

Güvenlik katmanları (hepsi geçmeden yazma yok):

- Ayrı oturum: `~/.lumimate-oturum-test/` (`LIVE_TEST_SESSION_DIR`), ayrı Chrome profili, `session.json`, kilit ve
  storageState dosyaları. Klasör gerçek hesabınkiyle aynıysa ayar hatası.
- Kimlik kapısı (`test-account/identity.ts` > `assertTestAccount`): (a) kayıt test klasöründen okundu, (b) oturumun
  `user.id`'si ve token `sub`'ı sabitlenen hesap, (c) sabit gerçek hesabın kayıtlı oturumundaki kimlik değil (gerçek
  oturum dosyası okunamıyorsa da durur), (d) test oturumunun token'ıyla `public.is_agent_test_account()` tam `true`
  (fonksiyon yoksa, `false`, ağ hatası: durur). (b) ve (c) her yenilemeden ÖNCE de çalışır: test klasörüne yanlışlıkla
  gerçek hesabın oturumu konursa onun refresh token'ı kullanılmaz. Global setup ve her worker kapıdan geçer; geçemeyen
  koşu hiç başlamaz.
- Test modu yalnız bu yapılandırmayla açılır: spec'ler `testAccountTest`'i `../fixtures.ts`'ten alır; fixture başka
  yapılandırmayla hata verir, yazma kalkanının `test-writes` modu `assertTestAccount`'un o süreçte ürettiği kanıt
  olmadan kurulmaz. Ortam değişkeni tek başına açamaz. Gerçek hesabın `test:live` yapılandırması `test-account/**`'ı
  koşmaz.
- İstek başına kimlik denetimi: geçen her yazmada Supabase isteklerinin `Authorization: Bearer` JWT `sub`'ı, uygulama
  isteklerinin `sb-*-auth-token` çerezindeki `user.id` ve token `sub`'ı sabitle karşılaştırılır. Uyuşmazsa ya da
  okunamazsa istek kesilir (abort), loglanır ve test düşer. Yalnız test oturumunun Supabase projesine yazma geçer.
- Örnek veri araçları (`seed`, `reset`, duman testinin temizliği) anon anahtar + test oturumunun token'ıyla yalnız
  mevcut RPC'leri çağırır (RLS/RPC sahiplik sınırları aynen, service-role yok); istemcinin her isteği hedef köken,
  auth ucu ve Bearer `sub` için ayrıca denetlenir.

Test modunda da ASLA geçmeyenler (sahte cevapla yutulur): token yenileme/parola ile giriş (`/auth/v1/token`), çıkış,
gövdesinde `email`/`password`/`phone` olan `PUT /auth/v1/user` ve diğer auth yazmaları, edge function'lar, Sentry,
Vercel analitiği, `/api/product-events` ve `track_product_event`, sayfa POST'ları, test oturumunun Supabase projesi
dışındaki her köken; spec açıkça `test.use({ testAccountOptions: { allowAi: true } })` demedikçe model uçları
(`/api/ai/**`, `/api/nutrition/**`; para harcar) ve `allowCalendarDisconnect: true` demedikçe Google Takvim bağlantısını
koparan `DELETE /api/integrations/google-calendar` (403 döner). Bu modda `allowRpcs`/`allowAppPaths` yok sayılır.
Ajanlar ayrıca: test klasörünü, sabit dosyasını ya da `LIVE_TEST_SESSION_DIR`'i elle değiştirmez; gerçek hesabın
oturumunu test klasörüne kopyalamaz; admin SQL'i kendisi çalıştırmaz.

- Log: `test-results/live/test-writes-<koşu>.jsonl` (`TEST_WRITES_LOG` ile değişir): geçen, yutulan ve kesilen
  yazmalar; gövde ve sorgu dizgisi yazılmaz. Teste `test-writes.json` eki olarak da düşer.
- Varsayılan tek worker (aynı hesapta paralel yazma yok); `LIVE_WORKERS` ile değişir. Hedef, zaman aşımları ve trace
  ayarları gerçek hesabın yapılandırmasından gelir (`LIVE_BASE_URL` dahil).
- Örnek veri (bugüne göre): −6…+7 günde saatli, tamamlanmış, gecikmiş görevler (farklı kategori/öncelik), günlük ve
  haftalık tekrarlayan görev, beslenme profili (yoksa), son 3 günün öğünleri ve suyu, 3 kilo kaydı, bir tarif
  ("Örnek mercimek çorbası"), bir kayıtlı öğün ("Örnek kahvaltı tabağı"), İstanbul hava konumu (yoksa), kısa bellek
  belgesi (boşsa) ve tamamlanmış onboarding. Tekrar koşmak çoğaltmaz; görevlerin tarihleri bugüne göre yeniden ayarlanır.
  Ajanın değiştirdiği kayıtların (profil, başka konum, dolu bellek, o günün başka kilosu) üstüne yazılmaz.
- `reset` yalnız seed kayıtlarını kaldırır (deterministik kimlik, sabit ad/işaret ya da tarihe bağlı değerle tanınır):
  görevler arşivlenir (uygulamadaki "Sil"), tekrar kuralları durdurulup örnekleri arşivlenir, beslenme kayıtları silinir,
  seed bellek metni boşaltılır. Geri alınmayanlar: beslenme profili, onboarding (ve onun yazdığı ürün olayı), görev
  etiketleri.

## Garanti Etmez

- AI cevabını deterministik yapmaz.
- Tüm UI responsive kaliteyi doğrulamaz.
- Görev eklemesi, geri alma ve silme kartı dışındaki task mutation'larını, beslenme araçlarını ve habit/goal'ü test etmez.
- Google Takvim akışını test etmez (gerçek Google hesabı gerekir; elle doğrulanır). Ajan test hesabıyla denenebilir ama
  hazır spec'i yok.
- Sentry event gönderimini doğrulamaz.
- Future RAG/vector davranışını doğrulamaz.
- Test kullanıcısının tüm verisini temizlemez.

## Android Emülatöründe PWA (ajanlar için)

Bu makinede yalnız LumiMate'e ait `lumimate-pwa` AVD'si vardır: Android 15 google_apis, Chrome 124, 393 CSS px genişlik, yazılım klavyesi açık. Başka bir AVD'ye (ör. `solar8-api35`) dokunulmaz; hiçbir şey indirilmez.

- İlk kurulum: `npm run avd -- create`, `npm run avd -- start`, `npm run avd -- prep-chrome`.
- Sonraki her sefer: `npm run avd -- start`, ardından `npm run device:smoke` ya da `npm run device:pwa`, en sonda `npm run avd -- stop`. Her açılış soğuk boot'tur (yaklaşık 1–2 dk).
- `stop` kapanışta emülatörün kendi açtığı kapanış bekçisini de (`emulator -kill <qemu PID> -sleep 20`, qemu çıktıktan sonra 20 sn yaşar) yalnız hedefi bu AVD'nin qemu'su olduğu kanıtlanınca kapatır ve arkada kalanı yazar; `status` bekçiyi sahipliğiyle gösterir ve emülatör kapalıyken adb sunucusunu başlatmaz. `netsimd` emülatörlerin ortak ağ sürecidir, dokunulmaz (son cihaz gidince kendisi kapanır).
- Yardımcılar `apps/web/tests/device/android.ts` içindedir. Chrome'a CDP ile bağlanılır. Klavyeyi açmak için `tapOnDevice` gerekir (CDP dokunuşu klavyeyi açmaz). Klavye açıkken gerçek görünüm için cihaz görüntüsü ya da `visualViewportScreenshot` kullanılır.
- Giriş gereken ekranlar yalnız ajan test hesabıyla açılır; gerçek hesabın oturumu emülatöre taşınmaz. `npm run device:session` test oturumunu kimlik kapısından (`assertTestAccount`) geçirip cihazdaki Chrome'a ekler (refresh token yer tutucu), `/dashboard/today`'i açar ve oturumu cihazda bırakır (`-- --path /dashboard/...`, silmek için `-- --clear`). Cihazdaki oturum access token kadar (≈1 sa) yaşar: süre dolunca yenilenemez ve uygulama /login'e düşer; komutu yeniden koşmak yeter. Test klasöründeki oturum bundan etkilenmez (`device:signed-in -- --expiry-probe` bunu gösterir ve sonra test oturumunu tek yenilemeyle doğrular).
- `npm run device:signed-in` giriş sonrası turu: yedi ana ekran açık/koyu, Asistan/görev/öğün panellerinde gerçek klavye, panel ve toast ölçümleri, görev ekle-sil ve su ekle-geri al (gerçek yazma, aynı adımda geri alınır), kurulu PWA'nın soğuk açılışı; sonunda hesapta artık kontrolü ve cihaz oturumunun silinmesi. Seçenekler dosya başında (`--skip-pwa`, `--skip-writes`, `--expiry-probe` …). Görüntüler ve `oturum-olcumler.json` `.claude/arastirma/emulator-oturum/` altına; e-posta gibi görünen metin görüntüden önce bulanıklaştırılır.
- `npm run device:keyboard` yazılım klavyesi turu (yazmasız; hiçbir form gönderilmez): giriş, Asistan, öğün "Yaz" paneli (sayfa her seferinde taze yüklenip ilk açılış kare kare izlenir: panelin yeri, boyu, yeniden bağlanma, geri iniş), görev ekleme ve düzenleme (düzenleme paneli Plan'ın bugünkü ajandasından, örnek verinin "Su iç ve esne" tekrarlı görevinden açılır: Bugün görevi saatine göre gösterdiği için saatten bağımsız yol budur), Ayarlar profil adı. Klavye açıkken görünür alan kayması, `html[data-keyboard-open]` ve izlenen düğmelerin görünürlüğü ölçülür. Yerel dev sunucusu için `adb -s emulator-5584 reverse tcp:3017 tcp:3017` ve `-- --base http://localhost:3017`; `--experiment resizes-content|overlays-content` mevcut koda viewport anahtarını çalışırken ekler (karşılaştırma). Çıktılar `.claude/arastirma/klavye-duzeltme/`. Masaüstü benzetimi: `keyboard-layout.spec.ts` (test hesabı yapılandırması).
- Yazma kalkanı CDP context'ine "test-writes" modunda kurulur ve yalnız bağlantı sürerken çalışır: kurulu PWA'nın soğuk açılışındaki ilk istekler ve bağlantı kesildikten sonra cihazda yapılanlar kalkansızdır. Kalkan açıkken HTTP önbelleği kapalıdır; yükleme süreleri telefonu temsil etmez.
- Telefondan bilinen farklar: Play Store olmadığı için PWA, WebAPK yerine Chrome rozetli kısayol olarak kurulur (standalone açılır, ama simge ve açılış ekranı telefondakinden farklı olabilir). Chrome 124 edge-to-edge değildir; safe-area alt boşlukları için emülatör sonucu telefonu kanıtlamaz.
- Görüntüler `.claude/arastirma/emulator/` altına yazılır (repoya girmez).
