# Beslenme (Kalori) Takibi Planı

Son güncelleme: 2026-12-22

Durum: **Faz 3 tamamlandı (2026-10-30): tek kutu + kamera, USDA referansı, barkod, tabak fotoğrafı, kişisel porsiyon.** Faz 1-2 main'de; Faz 3 `feat/besin-referansi` dalında, PR bekliyor.

- Faz 1A veri katmanı (PR #44) ve Faz 1B AI ayrıştırma route'u (PR #45) main'de. `20261020120000_add_nutrition` ve `20261020130000_allow_nutrition_ai_log_routes` hosted ortama uygulandı.
- Faz 2'de Beslenme sayfası, onay kartı ve Bugün kartı eklendi; route bağlamı artık sunucuda okunur.
- 2026-10-22 liquid glass redesign'ında (`DESIGN_SYSTEM.md`) Beslenme arayüzü yeniden yazıldı. "Sesle söyle" ve "Etiket fotoğrafı" yöntemleri arayüze geldi; veri katmanı, RPC'ler ve parse route'u değişmedi.
- 2026-10-29: öğün ayrıştırmasının değerleri besin referansına (USDA FoodData Central) bağlandı ve Türkçe besin araması eklendi (aşağıda "Besin referansı").
- 2026-10-29: "Öğün ekle" yeniden yazıldı (tek kutu: yaz, ara, söyle; kamera: tabak, barkod, etiket). Tabak fotoğrafı ve barkod (Open Food Facts) eklendi (aşağıda "Arayüz").
- 2026-11-02: UX turu düzeltmeleri (aşağıda "Arayüz"). Öğün etiketi tek kaynaktan okunur. Taslak sayfa yenilemesinde korunur ve ana ekranda hap olarak görünür. Aramada pişmiş form öne geçer, hızlı porsiyon çipleri ve "Son öğünler" eklendi. Öğün kaydı ve "Bugüne tekrar ekle" geri alınabilir, su eklemesi iyimser yazılır. Şema ve RPC'ler değişmedi.
- 2026-11-03: Beslenme'ye Gün | Hafta görünümü eklendi: haftalık kalori ve haftalık ortalama kilo (aşağıda "Arayüz"). Şema ve RPC'ler değişmedi.
- 2026-11-16: Ev yemeği tarifi, kayıtlı öğün (favori) ve yağ sorusu eklendi (aşağıda "Ev yemeği, kayıtlı öğün ve yağ sorusu"). Şema `20261116110000_add_home_recipes_and_saved_meals`; öğün ve tabak istemleri `nutrition-meal-v3` ve `nutrition-plate-v2` oldu.
- 2026-12-07: Kilo geçmişi paneli eklendi: kilo kartına dokununca bütün geçmişin grafiği, aralık seçimi, kayıt listesi, düzeltme ve silme (aşağıda "Arayüz"). Şema ve RPC'ler değişmedi; `delete_weight_log` ilk kez arayüzden kullanılıyor.
- 2026-12-22: Öğün, tabak ve etiket ayrıştırma `claude-opus-5-6`'ya geçti. Öğün ve tabak istemleri sayıdan önce adım adım hesap ister (`nutrition-meal-v4`, `nutrition-plate-v3`); şemaya uymayan cevap için `provider_schema_failed` eklendi. Gerçek modelle karşılaştırma henüz yapılmadı; fixture Opus 5.5 çıktısıdır.

## Amaç ve kullanıcılar

- Ücretli kalori uygulamalarının yerine, doğal dilden öğün kaydeden AI destekli, basit bir kalori takibi.
- Kullanıcılar: ürün sahibi ve partneri (iki kişi). Bu alan herkese açılırsa sağlık verisi için açık rıza ve aydınlatma metni gerekir (KVKK özel nitelikli veri).

## Alınan kararlar

| Konu | Karar | Not |
| --- | --- | --- |
| AI sağlayıcı | Claude API; öğün, tabak ve etiket ayrıştırma `claude-opus-5-6` | Genel AI chat varsayılanı 2026-10-19'da `claude-sonnet-5-5`, 2026-11-11'de `claude-haiku-5-5` oldu (`DECISIONS.md`); kalori ayrıştırması doğruluk için Opus'ta kalır |
| AI çıktısı | Structured output (JSON schema) | Serbest metin parse edilmez |
| Besin değerleri kaynağı | USDA FoodData Central (SR Legacy, Foundation, FNDDS), uygulamaya gömülü referans | AI kalemi ayırır ve USDA üslubunda tarif verir; kcal ve makrolar referanstan gramla hesaplanır. Karşılığı yoksa AI tahmini kalır ve işaretlenir. TürKomp (Bakanlığın Türk gıda veritabanı) API ya da toplu indirme sunmuyor ve 2026-10-29'da bu makineden erişilemedi; yemek tarifleri de içermiyor |
| Maliyet | Kişi başı ~$1–3/ay (günde ~6 metin kaydı) | Metin kaydı ~2,6k giriş / ~0,3k çıkış token (2026-10-30 ölçümü); tabak ve etiket fotoğrafı görsel token'ı nedeniyle daha pahalıdır. Prompt caching yok: istekler saatler arayla gelir, cache 5 dakikada düşer. Anthropic Console'da aylık harcama limiti tanımlanır |
| Ses | Ayrı STT servisi yok | "Sesle söyle" tarayıcının Web Speech API'siyle metne çevirir; desteklenmeyen tarayıcıda ya da mikrofon kapalıyken gizlenir. Uygulama sesi almaz ama tanıma tarayıcı üreticisinin sunucularında yapılabilir. Klavye diktesi de kullanılabilir |
| Tabak fotoğrafı | Var (2026-10-29) | Claude tabaktaki kalemleri ayırır (karışık yemekte pilav ve tavuk ayrı) ve gram tahmin eder; değerler besin referansından hesaplanır. Fotoğraftan gelen gram her zaman "tahmini" işaretlidir |
| Barkod | Open Food Facts (ücretsiz), sunucu üzerinden | Önce kişisel kütüphanede barkod aranır. Bulunamaz ya da değeri eksikse paketin besin tablosu fotoğrafını Claude okur (~$0.006/okutma); kayıttan sonra ürün barkoduyla kütüphaneye yazılır, sonraki okutma AI'sız gelir |
| Kayıt akışı | Önce onay kartı, "Ekle" ile kaydet | LumiMate'in "kullanıcı onayı olmadan AI mutasyonu yok" kuralıyla uyumlu |
| Kişisel yemek kütüphanesi | Var | Barkodlu ürünler saklanır; sonraki öğün metni ayrıştırmalarında bağlama eklenir ve aramada önce gelir. AI kalemindeki düzeltmeler 2026-10-29'dan beri kütüphaneye kaydedilmez (sade onay akışı) |
| Hedefler | Profilden Mifflin-St Jeor ile hesaplanır, elle düzenlenebilir | Elle düzenlendiyse profil değişince yeniden hesaplanmaz |
| Ek takip | Kilo, su, haftalık özet | Haftalık özet ayrı tabloda tutulmaz, sorguyla hesaplanır |
| Ürün kapsamı | Sahip ve partneri için kapsamda | Sağlık verisi yalnız sahibine RLS ile açık; başka kullanıcılara açılırsa açık rıza gerekir (`DECISIONS.md`) |
| Ev yemeği tarifi | Var (2026-11-16) | Kişisel kütüphanede `source = 'recipe'` satırı + malzemeleri; porsiyon değerini veritabanı malzemelerden hesaplar. Öğüne kendi birimiyle ("1 kepçe") AI'sız eklenir; aramada ve öğün metni ayrıştırmasının kütüphane bağlamında da görünür |
| Kayıtlı öğün | Var (2026-11-16) | Günlükteki bir öğünün bütün kalemleri adlandırılıp saklanır, tek dokunuşla taslağa eklenir. Önceki "Kayıtlı öğünler" listesi barkod/etiket ürünleriydi; adı "Paketli ürünler" oldu |
| Yağ sorusu | Seçici (2026-11-16) | Yalnız AI'ın değere belirgin pişirme/sos yağı kattığı kalemde (ayrıştırma çıktısındaki `added_fat_g` ≥ 5 g) tek dokunuşluk "az / normal / bol"; ek AI çağrısı yok. Atlanırsa normal kalır; yemek başına son seçim bir dahaki sefere varsayılan olur |
| Platform | Web PWA; native mobilde yok (2026-10-30 kararı) | Manifest ve ikonlar eklendi (`apps/web/app/manifest.ts`; service worker yalnız bildirimler için, önbellek yok). Kurulum adımları ve Xiaomi HyperOS izni: `ENVIRONMENT_STATUS.md` > PWA Kurulumu. Telefonda ana ekrana eklenen web uygulaması kullanılır |

## Arayüz kararları

- Sekme adı "Beslenme", route `/dashboard/nutrition`. Navigasyondaki 5 hedeften biridir.
- Bugün ekranı beslenme özetini ve "kalan kcal" istatistiğini gösterir, ikisi de Beslenme'ye gider. Öğün kaydı yalnız Beslenme'dedir; eski "Ne yedin?" kartı kalktı.
- Hedef kurulumu Beslenme tanıtımıdır (tam ekran onboarding katmanı). Profil yoksa (`get_nutrition_day` → `profile: null`) sayfa boş durum ve "Hedeflerini kuralım" gösterir; yeni hesapta tanıtım ilk girişte kendiliğinden açılır. Hedefler sonradan "Hedefleri düzenle" panelinden değişir.
- XP/streak bağlantısı şimdilik yok.
- Tasarım 2026-10-22 redesign'ındaki sistemi kullanır (`DESIGN_SYSTEM.md`).

Prototipte alınıp LumiMate'te geçersiz kalan kararlar: ayrı Supabase/Vercel projesi, tema ve animasyon tercihleri. LumiMate'in auth'u, RLS/RPC desenleri ve `DESIGN_SYSTEM.md` geçerlidir.

## AI kayıt akışı

```
"öğlen 2 lahmacun 1 ayran"
  → POST /api/nutrition/parse { kind: "meal", text }
      oturum zorunlu, günlük AI kotası tüketir (consume_ai_daily_usage)
      bağlam sunucuda okunur: İstanbul yerel saati, get_nutrition_day kayıtları, foods kütüphanesi (en fazla 50),
      son 90 günün kayıtlarından kişisel porsiyonlar (USER_PORTIONS, en sık 30 yiyecek)
  → parseMealText (lib/ai/nutrition/meal-parser.ts), Claude structured output
      { items: [{ meal, name, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g, confidence, library_food_id, usda_query, added_fat_g }], notes }
  → uygulama validator'ı (sonlu, negatif olmayan sayılar; beslenme şemasındaki meal_entries check'leri ve hassasiyeti; en fazla 30 kalem)
  → besin referansına bağlama (lib/ai/nutrition/grounding.ts): usda_query + Türkçe ad ile eşleşme, gramla kcal/makro
      kalemlere value_source (library | reference | estimate), reference ve en fazla 3 alternatives eklenir
  → onay kartı (kalemler düzenlenebilir)
  → "Ekle" → RPC ile yazılır (route kayıt yapmaz)
```

- Model `ANTHROPIC_NUTRITION_MODEL`, boşsa `claude-opus-5-6`; effort `medium`, server-side fallback açık. `stop_reason` içerikten önce kontrol edilir: refusal `422`, max_tokens/şema hatası/geçersiz çıktı `502`.
- Öğün belirtilmezse yerel saatten tahmin edilir (system prompt kuralı: 05–11 kahvaltı, 11–16 öğle, 16–18 ara öğün, 18–23 akşam, 23–05 ara öğün).
- Kütüphanede ad veya takma adla eşleşen kalemde kütüphane değerleri öncelikli kullanılır ve `library_food_id` döner; bağlamdaki kütüphanede olmayan id'ler `null`'a düşürülür. Kütüphane oturum sahibinin `foods` satırlarından okunur; sahiplik yazma tarafında da (`meal_entries` `(food_id, user_id)` foreign key'i) doğrulanır.
- Barkod fazında paket besin tablosu fotoğrafı `{ kind: "label", image: { media_type, data }, productName? }` ile aynı route'a gelir; `parseNutritionLabel` (`lib/ai/nutrition/label-parser.ts`) 100 g veya 100 ml başına (`per_100` + `per_100_unit: "g" | "ml"`) ve porsiyon başına (`per_serving`) kcal/makro ile porsiyon gramını döner, okunamayan alanlar `null` kalır.
- İstek sınırları: metin en fazla 1000 karakter; görsel base64 en fazla 4.000.000 karakter (~3 MB, Vercel'in 4,5 MB gövde sınırı altında) ve JPEG/PNG/WebP/GIF. Gövde doğrulaması `lib/ai/nutrition/request-body.ts` içindedir.
- Bugünkü kayıtlar ve kütüphane route'ta sunucudan okunur (okuyucular `lib/ai/nutrition/meal-estimate.ts`, dönüşümler `lib/ai/nutrition/context.ts`); gövdedeki eski `todaySummary`/`library` alanları yok sayılır. Okuma hatasında kota tüketilmeden 500 döner.
- 2026-11-11: Asistanın `add_meal` aracı aynı hesaplayıcıyı (aynı bağlam, istem, model, besin referansı) çağırır ve kalemleri onay kartının dönüşümüyle (`fromParsedItem` → `toComposeEntries`) doğrudan yazar; sohbet modeli değer tahmin etmez, ek günlük hak düşülmez, log `route = 'ai-tool/add_meal'`. Asistanın beslenme araçları `AI_TOOL_CALLING_PLAN.md` > Araçlar.
- Kişisel porsiyonlar (`toPortionHistory`): öğün ve tabak ayrıştırmasında kullanıcının son 90 günlük `meal_entries` kayıtlarından (en çok 400 satır) Türkçe katlanmış ada göre en az iki kez yenen en sık 30 yiyeceğin medyan gramı verilir; kayıtların çoğu adetliyse 1 adetin gramı. Model miktar söylenmeyen kalemde bunu kullanır, söylenen miktar her zaman önceliklidir; fotoğrafta görünen miktar belirgin farklıysa ona göre ayarlar. Okunamazsa ayrıştırma boş listeyle sürer. Tartılmış 10 tabakla (Nutrition5k) ölçümde gram hatası ~%21'den ~%15'e, kalori hatası ~%35'ten ~%27'ye indi (2026-10-30).
- Tabak fotoğrafı `{ kind: "plate", image }` ile aynı route'a gelir. `parsePlatePhoto` (`lib/ai/nutrition/plate-parser.ts`) öğün şemasını döner ve aynı bağlamadan geçer. `ai_logs`'a `nutrition_parse` route tipi ve `nutrition-plate-v3` prompt sürümüyle yazılır.
- `added_fat_g` (2026-11-16, `nutrition-meal-v3` / `nutrition-plate-v2`): kalemin değerine katılan pişirme yağı, tereyağı ya da sos yağının gramı (normal kullanımla). İstem yalnız yağın sonucu belirgin değiştirdiği kalemde doldurmasını; yağ ayrı kalem yazıldıysa, kütüphane eşleşmesinde ve 5 g altında null bırakmasını ister. Doğrulayıcı eksik, sayı olmayan ya da sınır dışı değeri null sayar (kalem düşmez) ve kalemin `fat_g`'sine kırpar; besin referansına bağlanan kalemde referansın yağına kırpılır, kütüphane kaleminde null olur (`grounding.ts`). Yağ sorusu bununla seçilir (aşağıda).
- Gerçek çıktı fixture'ı (`apps/web/tests/fixtures/nutrition-ai-outputs.json`, `nutrition-golden.test.mjs`): 2026-11-17'de 16 öğün vakasının 12'si v3 istemiyle gerçek modelden (`claude-opus-5-5`, canlı istek ayarları, boş bağlam, saat 13:00) yeniden alındı. Eski çıktıyla karşılaştırma (27 kalem): referansa bağlanmış değerlerde 21 kalem aynı, öğün toplamı +%2 (çoğu "1 tabak makarna": eski çıktı yağlı makarnayı sade makarna referansına bağlayıp yağı düşürüyordu); `added_fat_g` yağsız ya da doğal yağlı kalemlerde (haşlanmış yumurta, ızgara somon, süt, ayran, peynir, ekmek, simit, ayrı yazılmış zeytinyağı ve salatası) null, sote/pilav/kuru fasulye/menemen/makarnada 5-10 g, hiçbir kalemde yağdan büyük değil. Kalan 4 öğün ve 11 tabak vakası v2/v1 çıktısıdır (tabak fotoğrafları repoda yok); sürüm kontrolü bunlar için "todo" kalır.
- Fixture'ı yeniden alma (ücretli; çağrı başına ~3,7k girdi + ~0,3-1k çıktı token'ı): `apps/web` içinden `node scripts/capture-nutrition-golden.mjs --meals 4,7,11,15 --out <yakalama.json>` seçimi kuru gösterir; `--live --max-calls <n>` ekleyince çağırır (anahtar ortamda yoksa `--env-file` ile verilen `.env.local`'dan yalnız `ANTHROPIC_API_KEY` okunur, hiçbir yere yazılmaz). Tabak vakaları için `--plates <sıra> --plate-dir <klasör>` (dosya adı vaka girdisinin `:` sonrası). Sonra `--apply <yakalama.json>` raw'ı fixture'a koyar ve bütün `expected`'ı yeniden hesaplar.

## Besin referansı

- Kaynak: USDA FoodData Central CSV'leri; SR Legacy (2018-04), Foundation (2026-04-30) ve FNDDS (2024-10-31). Bebek maması, fast food, restoran ve ABD yerli yemekleri kategorileri alınmaz. Değerler 100 g başınadır (içeceklerde ≈100 ml); porsiyonlar USDA'nın gram karşılıklarıdır.
- Dosyalar: `apps/web/lib/nutrition-reference/foods.json` (üretilir, elle düzenlenmez), `search.ts` (arama ve eşleştirme, saf fonksiyonlar), `dataset.ts` (sunucuda tek seferlik indeks), `food-search.ts` (kutu araması). Türkçe adlar ve takma adlar elle derlenen `scripts/food-reference/tr-names.json`'dadır; Türkçe adı olmayan gıda aramada görünmez ama eşleştirmede kullanılır.
- Yeniden üretme: USDA indirme sayfasındaki üç CSV zip'ini açıp `node scripts/food-reference/build.mjs <sr_legacy_dir> <foundation_dir> <fndds_dir>`.
- Eşleştirme (`matchReference`): AI'ın `usda_query`'si ile İngilizce ad belirteçleri karşılaştırılır (kapsama ağırlıklı; baş sözcük tutmalı; sorguda olmayan "no/meatless/nonfat/free" cezalı; "with X" yalnız X gıdada varsa eşleşmiş sayılır); Türkçe ad ya da takma ad tam tutarsa güçlü ek puan. Sorgu "without/no X" diyorsa X'i (sos için yağ ve sirke dahil) içeren gıda Türkçe ad tutsa da elenir: yağ ayrı kalem yazılmışken yağlı salata seçilmez. Eşik `REFERENCE_MATCH_THRESHOLD` altındaysa ya da gram bilinmiyorsa kalem AI tahmini kalır; Türkçe ad tam tutsa da tarifin en az %40'ı gıdada geçmeli. "nonfat" ↔ "fat free/skim" eşdeğerdir; "with X"te X gıdada yoksa ceza alır. Referansın kalorisi AI'ın kendi tahmininin 2 katından fazla ya da yarısından az ise (fark >50 kcal) referans uygulanmaz, seçenek olarak kalır: yanlış referans "tahmini" işaretli tahminden daha zararlıdır. "Bunu mu demek istedin?" seçenekleri yalnız Türkçe adlı gıdalardır. USDA'daki benzeri Türk tarifinden belirgin farklı oranlarda yapılan yemeklerde (ör. menemen: domates ağırlıklı; USDA'daki domatesli yumurta yumurta ağırlıklı) AI `usda_query`'yi null bırakır ve kalem AI tahmini kalır.
- Arama: `GET /api/nutrition/search?q=` (1-60 karakter, auth zorunlu). Önce kişisel kütüphane (`foods`, Türkçe karakter katlamalı sözcük başı eşleşmesi), sonra referans (Türkçe ad ve takma adlar). AI çağırmaz, kota tüketmez.
  - Referans sırası (`searchReference`): sade pişmiş biçimler ("haşlanmış", "pişmiş", "ızgara", "fırında" vb.) hafif öne alınır.
  - Bazı gıdaların çiğ hâli (Türkçe adında ", çiğ" bölümü) pişmiş kardeşlerinin (aynı baş ad) arkasına düşer. Bunlar çiğ yenmeyenler (USDA baş sözcüğü et, tavuk, balık, deniz ürünü, yumurta ya da patates) ve suyla pişenlerdir. Suyla pişen: çiğ hâli en az 250 kcal, bir kardeşi en çok %60'ı kadar (pirinç, bulgur, kuru baklagil, darı).
  - Çiğ hâlin takma adı ("kıyma", "yumurta") pişmiş kardeşlere geçer: "pirinç" → "Pirinç, beyaz, haşlanmış", "kıyma" → pişmiş dana kıyma.
  - Sebze, meyve ve kuruyemiş kural dışıdır (çiğ yenir ya da kavrulmuşu aynı kaloridedir). Sorguda "çiğ" geçerse sıra değişmez.
- Barkod: `GET /api/nutrition/barcode?code=` (8-14 rakam, auth zorunlu). Önce oturum sahibinin `foods` kaydı (barkodla), sonra Open Food Facts v2 (6 sn zaman aşımı, kimlikli User-Agent; `lib/nutrition-reference/open-food-facts.ts`). Cevap `found` + ürün (100 g/ml değerleri, paket ve porsiyon miktarı), `not_found` ya da `incomplete`. Kalori makrolarla (4/4/9) %35'ten fazla tutarsızsa ürün `incomplete` sayılır (yanlış değer kütüphanede kalıcılaşmasın). `incomplete` cevabı OFF'taki ürün adını taşır; etiketten ad okunamazsa bu ad kullanılır. "Listede yok" kartında ürünü Open Food Facts'e ekleme bağlantısı vardır. Kapsam (2026-10-30): OFF'ta ~4,9 milyon ürün, Türkiye'de satılan ~11.600 ürünün yalnız ~%50'sinde kalori dolu; ücretsiz ve Türkiye kapsamı OFF'tan iyi bir kaynak yok (USDA, FatSecret, Edamam, UPCitemdb, GS1 incelendi). Eksik ürünler etiket okunarak kişisel kütüphanede birikir. AI çağırmaz, kota tüketmez.

## Arayüz

2026-10-22 redesign'ı sonrası durum:

- Dosyalar:
  - Sayfa `app/dashboard/nutrition/page.tsx`, ekran `components/nutrition/NutritionScreen.tsx`.
  - İstemci servisleri, saf dönüşümler ve görünüm modeli `lib/features/nutrition/`.
  - Testler: `nutrition-fat-level.test.mjs` (yağ sorusu), `nutrition-recipes.test.mjs` (tarif, porsiyon, çiğ öncelikli arama), `nutrition-saved-meals.test.mjs` (kayıtlı öğün ve tarif servisleri), `apps/web/tests/unit/nutrition-ui.test.mjs`, `nutrition-view.test.mjs`, `nutrition-compose.test.mjs` (öğün taslağı), `nutrition-meal-add.test.mjs` (öğün etiketi, çiğ sırası, hızlı porsiyon, mükerrer kalem, son öğünler, taslak saklama), `nutrition-reference.test.mjs` (referans, arama, barkod), `nutrition-routes.test.mjs` (parse/search/barcode route'ları, ağsız), `nutrition-golden.test.mjs` (gerçek Claude çıktılarıyla bağlama regresyonu ve ad dosyası senkronu), `nutrition-library.test.mjs` (kütüphaneden silme), `nutrition-weekly.test.mjs` (hafta görünümü: hafta sınırları, URL, kalori özeti, haftalık kilo), `nutrition-weight-history.test.mjs` (kilo geçmişi: aralık, değişim, zaman ekseni, kilo ölçeği, kayıt listesi, metinler). E2E: `tests/e2e/nutrition.spec.ts` (oturumsuz 401'ler; sahte ayrıştırma ve yakalanan yazmalarla "Öğün ekle" akışı, Lumi'nin öğünü, mükerrer birleştirme ve yenilemede korunan taslak; sahte haftalık veriyle Gün | Hafta URL'si, hafta gezinmesi ve çubuktan gün). Canlı, ajan test hesabıyla: `tests/live/test-account/weight-history.spec.ts` (kilo geçmişi görüntüleri; geçici kayıtla düzelt, sil, geri al).
- Hedef kurulumu (Beslenme tanıtımı, `components/onboarding`):
  - Adımlar: eksikse cinsiyet ve doğum günü, boy (manken + dikey cetvel), kilo (yatay cetvel), hedef, aktivite.
  - Sonra `calculateNutritionTargets` ile hesaplanan kalori ve makrolar gösterilir; kullanıcı onaylar ya da elle düzenler (`targets_overridden: true`).
  - Kayıt `upsert_nutrition_profile` ve gerekirse `upsert_weight_log` ile yapılır; kayıtlı profilde kilo değişmediyse kilo kaydı yazılmaz.
- Düzen:
  - Gün gezinmesi (`NutritionDayNav`, `use-nutrition-day.ts`): komşu günler önceden okunur (önceki gün; ileri tarih değilse sonraki gün), seçilince hemen gelir. Okunmamış gün yüklenirken önceki günün kartları soluk ve etkisiz kalır. Dokunmatikte başlıkta yatay kaydırma günü değiştirir.
  - `KcalSummaryCard`: kalan kalori halkası (dokununca hedefler paneli) ve üç makro. Açılışta 0'dan dolar; sonraki değişikliklerde (kalem düzenleme, gün değişimi) kısa bir geçişle güncellenir, sayılar sıçramaz.
  - `MealList`: dört öğün satırı. Boş satırdaki "+" o öğüne ekleme panelini açar. Satırdaki öğün saati o gün girilen ilk kaydın saatidir; geçmiş güne sonradan girilen kayıtta saat gösterilmez.
    - Sıra sabittir: kahvaltı, öğle, akşam, ara öğün (`MEAL_DISPLAY_ORDER`); saat sırayı değiştirmez. Bir öğünün kalemleri kayıt saatine göre dizilir (`mealEntriesInOrder`); aynı anda eklenen kalemler girildiği sırada kalır (`add_meal_entries` artan zaman yazar, aynı milisaniyede sunucunun sırası korunur). Öğün detayı ve öğün seçimleri aynı sırayı kullanır.
  - Öğün detayı (`MealDetailSheet`, dolu satırdan): kalemler, kalem düzenle, sil + geri al, "Bu öğüne ekle".
    - Kalem düzenleme sade açılır: gram, canlı makrolar ve öğün. Satırdaki miktar, kalori ve öğün toplamı kaydedilecek değeri gösterir.
    - "Tüm alanlar" ad, miktar, birim, kalori ve makroları açar; gramı olmayan kalemde açık başlar.
    - Gram değişince kcal ve makrolar açılıştaki değerlere oranla güncellenir; adet değişince gram da (birim aynıysa). Elle yazılan alan bir daha kendiliğinden değişmez (`meal-draft.ts` `editMealDraft`).
    - Geçmiş günde "Bugüne tekrar ekle" öğünün kalemlerini bugüne yazar; toast "Geri al"lıdır.
  - `WaterWeightCards`: su (+250 ml, "−" geri alır) ve kilo (son kilo, haftalık fark, 7 gün eğilimi). "Kilo ekle" `WeightSheet`'i açar (0,1 kg adım); kartın kendisine dokununca kilo geçmişi açılır (aşağıda).
    - Su dokunuşları iyimserdir: ekran hemen güncellenir; her dokunuş bir `add_water_log` kaydıdır ve sırayla yazılır.
    - "−" son kaydı geri alır; henüz gönderilmemiş eklemeyi ağa gitmeden düşürür. Hata olursa işlem geri alınır ve "Tekrar dene"li bildirim çıkar.
  - `WeeklyKcalCard`: son 7 gün çubukları (pencere bugüne göre), hedefi aşan gün vurgulu. Seçili gün penceredeyse o gün vurgulanır; geçmiş gün seçiliyken bugün bir noktayla işaretli kalır. Grafik kütüphanesiz.
  - `GoalsSheet`: kayıtlı hedefler sayaçsız görünür; "Öneriyi uygula" ve "Elle düzenle". "Tamam" kaydetmeden kapatır.
  - Mobil üst bardaki "+" bu sayfada "Öğün ekle"dir.
  - Taslak hapı: "Öğün ekle" paneli kaydedilmeden kapanırsa "Öğün ekle" bölümünün altında "Taslak · N kalem · X kcal · Devam et" hapı çıkar; dokununca panel taslakla açılır (`MealAddSheet` `onDraftChange`).
  - Öğün kaydı toast'ı "Geri al"lıdır: `add_meal_entries` yazılan satırları döner, geri alma onları `delete_meal_entry` ile siler.
- Gün | Hafta (`SegmentedControl`, başlığın altında): seçim URL'dedir (`?view=week`; bu haftadan başkaysa `&week=<Pazartesi>`). `replaceState` ile yazılır; yenileme ve geri tuşu korur. Gün görünümü yukarıdaki düzendir; Hafta'ya geçince seçili günün haftası açılır.
- Hafta görünümü (`NutritionWeekView`; saf hesaplar `lib/features/nutrition/weekly.ts`, veri `use-nutrition-week.ts`): Pazartesi–Pazar, İstanbul günü. Başlıkta "Bu hafta" ya da "27 Eki – 2 Kas" ve ‹ ›; ileri tarih yok, en çok 52 hafta geri, dokunmatikte başlıkta kaydırma. Komşu haftalar önceden okunur; okunmamış hafta yüklenirken önceki haftanın kartları soluk kalır.
  - Kalori (`WeekKcalCard`, `get_nutrition_week` haftanın Pazar'ıyla): kayıtlı tamamlanmış günlerin ortalaması, hedefe göre günlük ortalama ve haftalık toplam açık/fazla, "5/7 gün kayıt" (bu haftada payda bugüne kadarki gün). Bu haftada bugün henüz bitmediği için ortalamaya ve farka girmez ("bugün hariç"); çubuğu ve kayıt istikrarındaki yeri kalır, hesaba girecek gün yoksa kutular yerine "Ortalama, bugün bitince başlar." yazar. Kartta ayrıca hedef çizgili 7 gün çubuğu vardır. Gelecek gün kesik kenarlıdır ve hesaba girmez. Fark tonu hedefe göredir: kilo vermede hedefte ya da altı, almada hedefte ya da üstü, korumada hedefin ±%5'i (en az 50 kcal) iyi. Çubuğa dokununca o gün gün görünümünde açılır (30 gün sınırı içindeyse). Kayıt yoksa boş durum; bu haftada "Öğün ekle" (hafta görünümünde üst bardaki "+" da) gün görünümünde bugünü açar.
  - Kilo (`WeekWeightCard`, `weight_logs` doğrudan okunur, RLS): haftalık ortalama ve kaç kayıttan hesaplandığı, önceki haftaya göre fark (`weightDiffTone`) ve son 12 haftanın haftalık ortalama çizgisi. Kayıtsız hafta boş yuva kalır, çizgi orada bölünür (ara değer yok); seçili hafta bantlı ve büyük noktalıdır. Seçili hafta son 12 haftadaysa pencere bu haftada, daha eskiyse seçili haftada biter. Bu hafta kayıt yoksa "Kilo ekle" bugüne yazar. Kayıtlar okunduysa kartın kendisine dokununca kilo geçmişi açılır.
- Kilo geçmişi (`WeightHistorySheet`; saf hesaplar `lib/features/nutrition/weight-history.ts`, veri `use-weight-history.ts`): gün ve hafta görünümündeki kilo kartına dokununca açılan panel. Kartın tamamı (küçük grafik dahil) düğmedir, başlıktaki ok bunu gösterir; "Kilo ekle" kartın üstünde kendi işini yapar.
  - Veri: kullanıcının bütün `weight_logs` kayıtları (RLS; `fetchAllWeightLogs`), panel her açılışta okunur; okunurken eldeki kayıtlar ve cihazdaki son hâl görünür. Okuma yeniden eskiye ve sayfa sayfadır (toplam sayıya ulaşana kadar): Supabase'in istek başına satır sınırı en yeni kayıtları düşüremez; okuma tamamlanamazsa sessizce kesilmez, hata gösterilir.
  - Üstte grafikte seçili kaydın kilosu ve günü ("Bugün · 7 Aralık Pazartesi"; başka yılda yıl da yazar), sağında aynı kaydın aralığın ilk kaydına göre farkı (rengi `weightDiffTone`, `weightReadout`). Son kayıt seçiliyken "−2,9 kg · 4 Ağustos'tan beri", geçmiş bir kayıt seçiliyken "−1,2 kg · 4 Ağustos'a göre"; aralığın ilk kaydı seçiliyken fark yerine "İlk kayıt" ("Son 1 ayın ilk kaydı", "Son 3 ayın ilk kaydı").
  - Grafik: x gerçek tarih (kayıtsız günler sıkışmaz; eksen her aralıkta o aralıktaki ilk kayıttan son kayda uzanır, kayıtsız boş bir kenar kalmaz; tek kayıt ortadadır), y kilo (en az 1 kg aralık, yuvarlak çizgiler). Ardışık kayıtlar çizgiyle bağlanır; arada 14 günden uzun boşluk varsa çizgi kesiklidir. Kayıtlar seyrekse (en çok 40 ve ardışık iki kayıt arası genişliğin en az %2,2'si) her kayıt nokta alır; sık kayıtta yalnız seçili kayıt işaretlidir. Dokununca, yatay sürükleyince ya da fareyle üstünde gezinince en yakın kayıt seçilir (dikey sürükleme paneli kaydırır, seçimi değiştirmez); açılışta son kayıt seçilidir. Klavyede kaydırıcıdır (oklar, Home/End).
  - Aralık (1 ay · 3 ay · Tümü, varsayılan Tümü): bir aralık yalnız geçmiş ondan uzunsa ve aralıkta kayıt varsa sunulur; tek seçenek kalırsa seçim gösterilmez. Aralık grafiği, değişimi ve listeyi birlikte süzer.
  - Kayıtlar: yeniden eskiye; 10'dan çok kayıt birden çok aya yayılıyorsa ay başlıklı; satırda gün, önceki kayda göre fark (aralık dışındaki önceki kayıt dahil) ve kilo. Satıra dokununca kayıt grafikte seçilir ve altında düzenleyici açılır: ± 0,1 kg (basılı tutunca hızlanır), "Sil", "Vazgeç", "Kaydet". Düzeltme `upsert_weight_log` ile aynı güne yazar ("28 Kasım kilosu güncellendi: …"); "Sil" `delete_weight_log` ile hemen siler, toast'taki "Geri al" kaydı aynı değerle yeniden yazar. Kaydın tarihi değiştirilemez; geçmiş güne yeni kayıt yalnız gün görünümünden (30 gün geriye) eklenir. İkisi de internet ister.
  - Hiç kayıt yoksa "Henüz kilo kaydı yok." ve "Kilo ekle" (kilo panelini açar).
- Öğün ekle (`MealAddSheet`, mantık `lib/features/nutrition/meal-compose.ts`):
  - Üstte öğün seçimi, altında tek kutu ("Ne yedin? Yaz ya da ara"). Kısa yazı arar: kütüphane ve genel besinler. Genel besin 100 g ile eklenir; eklenen sonucun altında hızlı miktar çipleri çıkar: Türkçe karşılığı olan USDA porsiyonu ("1 bardak · 158 g", en çok iki) ve 100/150/200 g, kütüphane kaleminde ½, 1 ve 2 porsiyon. Adındaki "çiğ" bölümü rozet olarak gösterilir (aramada, taslakta ve "Bunu mu demek istedin?"de). Sayı, virgül, "ve/ile" ya da 4+ sözcük cümle sayılır ve "Lumi ile ayrıştır" (`kind: "meal"`) önerilir. Mikrofon (Web Speech API varsa) söyleneni kutuda canlı yazar; sessizlik dinlemeyi bitirmez, tarayıcı oturumu kendisi kapatırsa dinleme metin korunarak yeniden başlar. Dinleme büyük mikrofona dokununca biter ve metin doğrudan ayrıştırılır (`kind: "meal"`); en çok 2 dakika sürer, sonra eldeki metinle biter. Hata durumunda mikrofona dokunmak yeniden dinler, "Yazarak ekle" metni kutuya taşır.
  - Lumi metni ayrıştırırken (yazıp gönderince ya da mikrofona dokunup bitirince hemen) kutunun altında kameradaki analiz kartının panel sürümü görünür (`CameraAnalyzing` `AnalyzingCard tone="light"`): dönen Lumi küresi, son adımda duran adımlar ("Lumi düşünüyor…" → "Kaloriler hesaplanıyor…"), belirsiz ilerleme çubuğu ve "Vazgeç". Ayrıştırılan metin kutuda salt okunur ve sönük kalır; taslak boşsa altında satır iskeleti görünür. "Vazgeç" isteği iptal eder, hata olursa mesaj çıkar; iki durumda da metin kutuda düzenlenmeye hazır kalır.
  - Kutu ve taslak boşken örnek cümle, son yenenler, kayıtlı öğünler, tarifler, son öğünler ve paketli ürünler (her biri en çok 50) gösterilir; bunlar AI çağırmaz (kayıtlı öğün ve tarifler aşağıda "Ev yemeği, kayıtlı öğün ve yağ sorusu").
    - "Son öğünler": son 60 kalemden (`services/recent-meals.ts`, "Son yediklerin" ile aynı okuma) gün + öğün grupları. En az iki kalemli en yeni üç öğün gösterilir; seçili günün öğünleri ve aynı yiyeceklerden oluşan tekrarlar atlanır (`pickRecentMeals`). Dokununca bütün kalemler aynı miktarlarla seçili öğüne eklenir.
    - Paketli ürün yoksa "Kayıtlı" kartıyla açılan panel ne birikeceğini söyler ve "Barkod okut" sunar.
    - İstisna: "Kayıtlı" kartıyla açılınca kutudaki yazı temizlenir; kayıtlı öğünler, tarifler ve paketli ürünler taslak doluyken de taslağın altında kalır (birden çok seçilir, "Eklendi, çıkar" ile çıkarılır). Paketli ürünler "Düzenle" ile silinir (`delete_food`, hemen; toast'taki "Geri al" ürünü aynı değerlerle `upsert_food` ile yeniden yazar). Silinen ürün yalnız listeden çıkar, geçmiş kayıtlar kalır. (2026-11-16'ya kadar bu liste "Kayıtlı öğünler" adını taşıyordu.)
  - Kutuya 8-14 haneli barkod numarası yazılınca "Barkodu ara" çıkar (kamerasız masaüstü ya da okunmayan barkod).
  - Eklenenler taslak listesinde (`MealComposeList`) birikir: ad, gram kutusu, kcal, çıkar. Liste 400 px'ten darsa (telefonlar, ≈450 px altı ekran; kamera sonucu dahil) ad tam satırda üstte (yanında çıkar), altında solda porsiyon notu, sağda gram ve kcal durur. Birden çok referans eşleşmesi olan kalemin adı "Bunu mu demek istedin?" seçimini açar. Referansa bağlanamayan değer ve fotoğraftan gelen gram "tahmini" işaretlidir. "Yiyecek ekle" kutuya döner; kaynak adı ya da porsiyon önerisi gösterilmez.
  - Mükerrer kalem (`composeDuplicates`): aynı öğüne aynı referans, aynı kütüphane kalemi ya da aynı ad (Türkçe katlamalı) ikinci kez eklenirse iki satır vurgulanır ve ikincide "Taslakta zaten var" çıkar (aramada taslak çubuğunda).
    - "Birleştir" gramları (gramsız porsiyon kaleminde porsiyonları) ilk kaleme toplar; yalnız 100 g değerleri aynıysa sunulur.
    - "Ayrı kalsın" uyarıyı o kalem için kapatır.
  - "Öğle yemeğine ekle · X kcal" `add_meal_entries` çağırır (source `ai`, `manual`, `library` ya da `barcode`; `raw_input` yazılan metinler; `food_id` kütüphane eşleşmesi). Taslak en çok 30 kalemdir. Bu düğme ve aramadaki "N kalem · X kcal · Gözden geçir" çubuğu panelin altına yapışıktır; kalem eklenince sayaç kısa bir "pop" yapar (hareket azaltmada yok).
  - Öğünün tek kaynağı `itemMeal`dir: öğün çipi, panel ve kamera düğmesinin etiketi (`composeAddLabel`, `composeSlotView`) ve kayıt (`toComposeEntries`) aynı hesabı kullanır.
    - Öğün elle seçilmediyse AI'ın kalem öğünü korunur. Tek öğünlü AI sonucu (yazı, ses ya da kamera) seçili öğünü Lumi'nin seçimine çeker (`slotAfterAdding`); aramadan eklenen öğünsüz kalemler de oraya yazılır. Lumi'nin seçtiği öğün çipte yıldızla işaretlidir ("Öğle, Lumi seçti").
    - Karışık sonuçta ("sabah yumurta, öğlen lahmacun") hiçbir çip seçili görünmez, Lumi'nin öğünleri işaretlidir, satırda öğün adı görünür ve düğme "Öğünlerine ekle" olur.
    - Öğün elle seçilirse bütün kalemler o öğüne yazılır. Panel öğünsüz açılırsa ("+", taslak hapı) korunan taslağın öğün seçimi değişmez; öğün satırındaki "+" her zaman kazanır.
  - Taslak (kalemler, gram yazıları, öğün seçimi, Lumi notu) `sessionStorage`'da kullanıcı ve gün anahtarıyla (`lumimate:meal-draft:<kullanıcı>:<gün>`) tutulur. Yenileme ya da sekme değişiminde kaybolmaz; kayıtta ve taslak boşalınca silinir.
    - Gün değişince taslak bellekte kalır ve yeni günün anahtarına taşınır (kayıt seçili güne yazılır). Bellekte taslak yokken o günün saklanan taslağı geri yüklenir.
    - Aynı sekmede başka hesabın taslakları silinir. Depolama kapalıysa taslak yalnız bellekte kalır.
    - Panel `onDraftChange` ile kalem sayısını ve kcal'ı (boşsa `null`) sayfaya bildirir.
  - Kamera (`MealCamera`, tam ekran, arka kamera): Fotoğraf (tabak, `kind: "plate"`), Barkod (canlı tarama: tarayıcının `BarcodeDetector`'ı, yoksa `@zxing/library`) ve Etiket (`kind: "label"`). Sonuç aynı satırlarla ve öğün çipleriyle gelir: doğrudan kaydedilir (düğme taslakla birlikte gerçekten yazılacak öğünü söyler; çipe dokunmak öğünü elle seçer), taslağa eklenir ya da "Bir tane daha" ile sürer. Öğün çipleri ve düğmeler sonuç kartının altına yapışıktır (çok kalemli tabakta kart kendi içinde kayar). Kamera açılırken "Kamera açılıyor…" ve soluk kadraj görünür. Kamera açılmazsa galeriden fotoğraf seçilir; bu katman analiz ve sonuç sırasında gizlenir. Barkod modunda ve kamera yokken "Numarayı yaz" paneli açar, kutu barkod numarası için sayısal klavyeyle odaklanır. Barkod okununca telefon kısa titrer (`navigator.vibrate`, destekleyen tarayıcıda). Analiz sürerken kare donar (çekilen fotoğraf ya da barkodun okunduğu kare), kadrajdan tarama ışığı geçer ve alttaki kartta adımlar sırayla değişir (`CameraAnalyzing`); kart "Vazgeç" ile isteği iptal eder.
  - Barkodla gelen ürünün varsayılan miktarı porsiyondur; porsiyon yoksa küçük paketin tamamı (en çok 200 g ya da 500 ml), o da yoksa 100 g/ml. Barkod bulunamazsa ya da "Yanlış ürün mü?" denirse etiket okunur ve ürün o barkodla kütüphaneye yazılır (`label_photo`); Open Food Facts ürünü `open_food_facts` kaynağıyla yazılır. Kütüphaneye ilk okutmadaki porsiyonla yazılır (porsiyon, küçük paket ya da 100 g/ml), ikinci okutma aynı miktarla gelir. Kamera aynı barkodu 3 sn içinde yeniden eklemez.
  - Kamera ve mikrofon izni `Permissions-Policy: camera=(self), microphone=(self)` ile yalnız kendi origin'imize açıktır (`lib/security/headers.ts`).
- Navigasyon: mobil gooey alt nav, web kenar çubuğu ve komut paleti. XP/streak bağlantısı yoktur.

## Ev yemeği, kayıtlı öğün ve yağ sorusu (2026-11-16)

Amaç: Türk ev yemeğini kolay ve daha doğru kaydetmek. Fotoğraf ve yazı tahmininde kalori hatasının büyük kısmı tencereye giren, görünmeyen yağdan gelir; aynı yemek haftada birkaç kez yeniden girilir. Hiçbiri ek AI çağrısı yapmaz; tarif ve kayıtlı öğünün eklenmesi AI'sızdır.

- Ev yemeği tarifi (`RecipeSheet`, mantık `lib/features/nutrition/recipes.ts`, servis `services/recipes.ts`):
  - "Öğün ekle"de "Tariflerin" bölümü: satır tarifi kendi birimiyle 1 porsiyon ekler ("1 kepçe"); eklenince altında ½ · 1 · 1½ · 2 çipleri çıkar, taslak satırındaki kutu ondalık porsiyon alır ("1,5"). Yalnız pişmiş ağırlığı verilen tarif 250 g eklenir (150/200/250/300 g çipleri). Tarif yoksa tek satırlık "Ev yemeği tarifi oluştur"; "Düzenle" kipinde satır tarif panelini açar. Aramada da kütüphane sonucu olarak çıkar.
  - Tarif paneli: ad; malzemeler (kutu kısa yazıyı arar, tarif modunda referansın çiğ hâli öne geçer (`?raw=1`); cümle "Lumi ile ayrıştır" ile mevcut öğün ayrıştırmasına gider, metnin başına "Tencere yemeğinin pişmemiş malzemeleri:" eklenir, günlük AI hakkından düşer); yağ ayrı bölümdedir (100 g'ında ≥75 g yağ olan ya da adı "yağ / -yağı / margarin" olan malzeme), tencerenin kalorisindeki payı amber cam tüpte görünür, yağ yoksa zeytinyağı, ayçiçek yağı ya da tereyağı tek dokunuşla 2 yemek kaşığı eklenir (besin referansı değerleri) ya da "Yağ koymadım" denir; verim porsiyon sayısı (0,5-100) ve birim (porsiyon, kepçe, kase, tabak, dilim, adet) ve/veya pişmiş ağırlık (g). "1 kepçe ≈ 332 kcal · 300 g" önizlemesi ve tencerenin toplamı canlıdır.
  - Düzenleme aynı paneldir ("Değişiklik geçmiş kayıtlarını değiştirmez"): kimlik aynı kalır, malzemeler bütünüyle değişir; geçmiş öğün kayıtları kayıt anındaki değerleriyle kalır. Silme `delete_food`'dur (malzemeler de silinir, geçmiş kayıtların bağı kopar); "Geri al" aynı değerlerle yeni tarif yazar.
  - Kayıtta kalem tarifin birimiyle yazılır (`quantity` porsiyon, `unit` "kepçe", porsiyon gramı biliniyorsa `grams`, `food_id` tarif, kaynak `library`).
- Kayıtlı öğün (favori; `saved-meals.ts`, servis `services/saved-meals.ts`):
  - Öğün detayında "Öğünü kaydet": ad kalem adlarından önerilir (60 karakter, sığmayanlar "+N"), öğünün bütün kalemleri aynı miktar ve değerlerle saklanır; toast "Geri al"lıdır. Aynı adlı ikinci kayıt reddedilir.
  - "Öğün ekle"de "Kayıtlı öğünler": satır bütün kalemleri seçili öğüne ekler ("Son öğünler" gibi), ikinci dokunuş çıkarır; "Düzenle" ile silinir ("Geri al" aynı ad ve kalemlerle yeniden yazar).
- Yağ sorusu (`fat-level.ts`, `MealComposeList` `onFatLevel`):
  - Öğün metni ve tabak fotoğrafı ayrıştırmasında `added_fat_g` ≥ 5 g olan kalemin altında "Yağ: Az · Normal · Bol" çıkar (seçili "Normal"; dokunmadan kaydedilebilir). Kütüphane kalemi ile aramadan, barkoddan, etiketten, son yenenlerden ve tariften gelen kalem sorulmaz.
  - Az pişirme yağını yarıya indirir, bol iki katına çıkarır (9 kcal/g; az kalemin yağını eksiye düşürmez). Fark satırın kalorisine, taslağın makrolarına ve kaydet düğmesine hemen yansır, seçimin altında "+15 g yağ · +135 kcal" yazar. Pişirme yağı gramla oranlıdır: gram değişince fark da değişir.
  - Kayda `fat_level` yazılır (sorulan kalemde `less` / `normal` / `more`, diğerlerinde null). Panel açılışında son 200 seçim okunur; aynı ad (Türkçe katlamalı) yeniden ayrıştırılınca soru kullanıcının son seçimiyle açılır ve "son seçimin" yazar (normal hatırlanırsa işaret yok).
  - Asistanın `add_meal` aracı yağ sormaz (değerler normal yağla yazılır, `fat_level` null).

## Bilinçli olarak yok ya da ertelenenler (2026-10-30)

- Native mobil: beslenme yalnız web/PWA'dadır, `apps/mobile`'da yoktur. Parite gerekirse Bearer-token API (route'lar cookie oturumu kullanır), native kamera ve `lib/features/nutrition` mantığının (`meal-compose`, `view-model`, `calculations`) `packages/shared`'e taşınması gerekir.
- Erişim ve KVKK: kişisel proje; erişim iki hesapla kısıtlanmaz, açık rıza metni şimdilik yok (`DECISIONS.md`). Ürün dışa açılırsa yeniden ele alınır.
- XP/streak bağlantısı: kapsam dışı (XP task kaynaklıdır; kaloriyi oyunlaştırmak istenmiyor).
- Bildirim/hatırlatma: beslenmeye özel hatırlatma (ör. akşam öğün) yok. Genel hatırlatma bildirimleri (görev saati, seri, sabah özeti) 2026-11-11'de eklendi; bkz. `ARCHITECTURE.md` > Bildirimler.
- Hedef kilo: ertelendi; `goal` (lose/maintain/gain) ve sabit kalori farkı iki kişi için yeterli.
- Asistan (chat) beslenme verisini her mesajın bağlamında taşımaz (veri minimizasyonu); 2026-11-11'den beri yalnız istendiğinde araçlarla okur (`AI_TOOL_CALLING_PLAN.md`). İlerleme'deki haftalık değerlendirme (2026-11-16) modele yalnız haftanın beslenme toplamlarını verir: kayıtlı gün sayısı, kayıtlı günlerin kalori ve protein ortalaması, hedefe göre konum, hafta içi/sonu farkı, su ve haftalık kilo farkı; öğün adı, kalem ve tarih gitmez (`ARCHITECTURE.md` > AI / LLM).
- Veri dışa aktarma ve hesap silme: backend'i olmadığı için gösterilmez.
- Open Food Facts için önbellek ve kullanıcı başı sınır: ertelendi; okutmalar elle yapılır, 429'da anlaşılır mesaj döner.
- Arama kutusunda Enter, cümle olmasa da Lumi ile ayrıştırır (arama sonuçlarındaki ilk satır "Lumi ile ekle" ile tutarlı); barkod numarasında Enter barkodu arar.
- (2026-11-16) Tarif için defter/tarif fotoğrafı okuma yok; tarif ve kayıtlı öğün asistana araç olarak açılmadı (tarifler yalnız `add_meal`'in kütüphane bağlamında görünür). Tarif başka bir tarifi malzeme olarak bağlayabilir; değerleri kopyalanır.
- Sesle eklemede aynı oturumda art arda söylenen aynı ifade ("bir çay … bir çay") tek yazılır. Android Chrome'un yinelenen sonuçlarını ayıklayan kural (`mergeSegments`) bunu gerçek tekrardan ayıramıyor. Ayrı sonuç sırasından gelen ifadeyi korumak gerçek Android cihazda doğrulanmadan denenmedi: yanlış ayıklama kaloriyi sessizce ikiye katlar. Miktarı söylemek ("iki çay") doğru sonuç verir.

## Veri modeli

Kaynak: `supabase/migrations/20261020120000_add_nutrition.sql`, `20261116110000_add_home_recipes_and_saved_meals.sql` ve `20261124100000_meal_entries_insert_order.sql` (ekleme sırası), testler: `supabase/tests/nutrition.test.sql`, `home_recipes.test.sql` ve `meal_entry_order.test.sql`, tipler ve hedef hesabı: `packages/shared/src/nutrition.ts`.

Bütün tablolar `profiles` üzerinden kullanıcı silinince cascade ile silinir. RLS açıktır; authenticated yalnız kendi satırlarını select eder, insert/update/delete yetkisi yoktur, anon'a hiçbir şey açık değildir. Yazmalar `app_private` security definer RPC'leri ve aynı adlı public security invoker wrapper'larıyla yapılır. Tarihler İstanbul yerel günüdür; yazmalarda gelecek tarih en fazla yarın olabilir.

| Tablo | İçerik |
| --- | --- |
| `nutrition_profiles` | `user_id` pk; `sex` (`female`/`male`), `birth_date` (yaş 13–100), `height_cm`, `activity_level` (`sedentary`, `light`, `moderate`, `active`, `very_active`), `goal` (`lose`, `maintain`, `gain`), `kcal_target` (800–6000), `protein_g_target`, `carbs_g_target`, `fat_g_target`, `targets_overridden`, `water_ml_target` (500–6000, varsayılan 2000) |
| `foods` | kişisel kütüphane: `name`, `aliases` (en fazla 20), `barcode` (8–14 rakam, kullanıcı başına unique), `serving_description`, `serving_grams`, porsiyon başına `kcal` ve makrolar, `source` (`manual`, `ai_correction` (eski kayıtlar; 2026-10-29'dan beri yazılmaz), `open_food_facts`, `label_photo`, `recipe`). Barkodlu ürün ilk okutmadaki porsiyonla saklanır (porsiyon ya da küçük paket; bilinmiyorsa "100 g/ml"). Tarif satırı (2026-11-16): barkodsuz; `recipe_servings` (0–100) + `recipe_unit` ("kepçe") ve/veya `recipe_total_grams` (pişmiş ağırlık); porsiyon değeri "1 kepçe" içindir (porsiyon gramı = ağırlık / porsiyon), yalnız ağırlık verildiyse "100 g" içindir. Aynı adlı iki tarif olmaz (`foods_recipe_name_key`) |
| `recipe_ingredients` | tarif malzemesi (2026-11-16): `recipe_id` (+ `user_id`, foods'a cascade), `position` (0–29), meal_entries kalemi gibi ad/miktar/gram/değerler, `food_id` (kütüphanedeki ürün ya da başka tarif; silinirse null), `estimated` (AI tahmini) |
| `saved_meals`, `saved_meal_items` | kayıtlı öğün (2026-11-16): `name` (1–60, kullanıcı başına küçük harfe göre unique) ve sıralı kalemleri (meal_entries kalemi gibi; öğün ve kaynak yok, `food_id` silinirse null) |
| `meal_entries` | `eaten_on`, `meal` (`breakfast`, `lunch`, `dinner`, `snack`), `name`, `quantity`/`unit`/`grams`, `kcal` (tam sayı), makrolar, `food_id` (kütüphane kalemi silinirse null), `source` (`ai`, `manual`, `barcode`, `library`), `raw_input`, `fat_level` (2026-11-16; yağ sorusunun cevabı `less`/`normal`/`more`, sorulmayan kalemde null) |
| `weight_logs` | kullanıcı + gün başına bir `weight_kg` (20–400) |
| `water_logs` | her ekleme bir satır, `amount_ml` (1–5000) |

RPC'ler (imzalar ve dönüş tipleri `packages/shared/src/database.types.ts` içindedir):

| RPC | Not |
| --- | --- |
| `upsert_nutrition_profile` | RPC hesaplama yapmaz, gelen değerleri yazar. Hedefleri client `calculateNutritionTargets` ile hesaplar (kilo: `latest_weight`); `targets_overridden` true ise client profil değişince hedefleri yeniden hesaplamaz. İlk kurulumda kilo `upsert_weight_log` ile ayrı çağrıda yazılır |
| `add_meal_entries(p_eaten_on, p_items, p_raw_input)` | Onay kartı: 1–30 kalemlik jsonb dizisi tek transaction'da yazılır, bir kalem geçersizse hiçbiri yazılmaz; yazılan satırları döner ("Geri al" bunları siler). Kalemde isteğe bağlı `fat_level` (2026-11-16). Kalemler dizideki sırayla yazılır ve her biri açıkça artan bir zaman alır (2026-11-24, `20261124100000`): `created_at = updated_at = greatest(clock_timestamp(), önceki kalem + 1 µs)`; `get_nutrition_day` bir öğünün kalemlerini böylece girildiği sırayla döner. Eskiden hepsi işlemin `now()`'ını alıyor, eşit zamanda rastgele id sırasına düşüyordu; o eski kayıtların sırası düzeltilmez. `updated_at` yeni kalemde `created_at`'e eşit kalır (asistanın öğün "Geri al"ı buna bakar) |
| `update_meal_entry`, `delete_meal_entry` | Yalnız sahibinin kalemi |
| `upsert_food`, `delete_food` | id yoksa aynı barkodlu, barkod da yoksa aynı adlı kalem güncellenir; kütüphanede kopya oluşmaz. Güncelleme tam değiştirmedir: null gönderilen barkod/porsiyon/alias temizlenir. 2026-11-16'dan beri `upsert_food` tarif yazmaz (`source = 'recipe'` reddedilir, id ile tarif hedeflenemez) ve ad eşleşmesinde tarifleri atlar; `delete_food` tarifi de siler (malzemeleri cascade) |
| `save_recipe(p_recipe_id, p_name, p_servings, p_unit, p_total_grams, p_ingredients)` | Tarifi yazar (id null ise yeni, değilse oturum sahibinin tarifi; kimlik aynı kalır, malzemeler bütünüyle değişir). Porsiyon değerini malzemelerin toplamından hesaplar (istemcinin toplamı kullanılmaz). Birim yalnız porsiyonla gelir; porsiyon yoksa ağırlık zorunludur. Kütüphanede olmayan malzeme bağı sessizce düşer. Aynı adlı başka tarif `23505` |
| `save_saved_meal(p_saved_meal_id, p_name, p_items)`, `delete_saved_meal(p_saved_meal_id)` | Kayıtlı öğün: 1–30 kalem (meal_entries kalemi gibi); id verilirse ad ve kalemler değişir. Aynı adlı başka kayıt `23505` |
| `add_water_log`, `delete_water_log` | |
| `upsert_weight_log`, `delete_weight_log` | Gün başına bir kayıt |
| `get_nutrition_day(p_day)` | Profil/hedefler, kalemler, öğün bazında ve günlük toplamlar, su, günün kilosu ve son kilo |
| `get_nutrition_week(p_end_date)` | `p_end_date` dahil son 7 günün kcal/makro, kalem sayısı, su ve kilo değerleri |

Hata kodları: doğrulama `22023`, bulunamayan/başkasına ait satır `P0002`, oturum yok `42501`, başka kütüphane kaleminde kullanılan barkod `23505`.

Hedef hesabı (`calculateNutritionTargets`): Mifflin-St Jeor BMR × aktivite çarpanı (1.2 / 1.375 / 1.55 / 1.725 / 1.9), hedefe göre −500 / 0 / +300 kcal, en az 1200 kcal. Protein 1.8 g/kg, yağ kalorinin %25'i, kalan kalori karbonhidrat.

## Ön koşullar (tamamlandı)

1. Tamamlandı: beslenme takibi için ürün kararı `DECISIONS.md`'ye yazıldı; `README.md` kapsam satırı ve `FUTURE_PRODUCT_AREAS.md` health satırı güncellendi.
2. Tamamlandı: AI sağlayıcı Gemini'den Anthropic'e taşındı (`app/api/ai/chat/route.ts`, `lib/ai/today-assistant.ts`, `scripts/validate-env.mjs`, `turbo.json`, release smoke env, Sentry scrubber).
3. Tamamlandı: öğün ayrıştırma için AI kotası. İki hesap kullanıcı bazlı override ile 1000/gün alır (`DECISIONS.md`); `20261019120000_add_ai_usage_overrides` 2026-10-19'da hosted ortama uygulandı ve iki override satırı eklendi.
4. Faz 1A'da: profil alanları (`nutrition_profiles`) ve hedef hesabı (`@lumimate/shared`) eklendi.

## Önerilen PR sırası

1. Gemini → Claude geçişi (tamamlandı).
2. Faz 1A: beslenme şeması, RPC'leri, profil alanları ve hedef hesabı (tamamlandı).
3. Faz 1B: öğün/etiket ayrıştırma route'u (`/api/nutrition/parse`) (tamamlandı).
4. Faz 2: onay kartı, Today kartı ve beslenme sayfası; kilo, su ve 7 günlük grafik (tamamlandı).
5. Faz 3: barkod (Open Food Facts), tabak fotoğrafı ve yeni "Öğün ekle" (2026-10-29). Etiket fotoğrafı yöntemi 2026-10-22 redesign'ında eklendi.
6. PWA manifest. Beslenme işinden önce eklendi.
