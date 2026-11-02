# Beslenme (Kalori) Takibi Planı

Son güncelleme: 2026-10-29

Durum: **Faz 3 tamamlandı (2026-10-30): tek kutu + kamera, USDA referansı, barkod, tabak fotoğrafı, kişisel porsiyon.** Faz 1-2 main'de; Faz 3 `feat/besin-referansi` dalında, PR bekliyor.

- Faz 1A veri katmanı (PR #44) ve Faz 1B AI ayrıştırma route'u (PR #45) main'de. `20261020120000_add_nutrition` ve `20261020130000_allow_nutrition_ai_log_routes` hosted ortama uygulandı.
- Faz 2'de Beslenme sayfası, onay kartı ve Bugün kartı eklendi; route bağlamı artık sunucuda okunur.
- 2026-10-22 liquid glass redesign'ında (`DESIGN_SYSTEM.md`) Beslenme arayüzü yeniden yazıldı. "Sesle söyle" ve "Etiket fotoğrafı" yöntemleri arayüze geldi; veri katmanı, RPC'ler ve parse route'u değişmedi.
- 2026-10-29: öğün ayrıştırmasının değerleri besin referansına (USDA FoodData Central) bağlandı ve Türkçe besin araması eklendi (aşağıda "Besin referansı").
- 2026-10-29: "Öğün ekle" yeniden yazıldı (tek kutu: yaz, ara, söyle; kamera: tabak, barkod, etiket). Tabak fotoğrafı ve barkod (Open Food Facts) eklendi (aşağıda "Arayüz").

## Amaç ve kullanıcılar

- Ücretli kalori uygulamalarının yerine, doğal dilden öğün kaydeden AI destekli, basit bir kalori takibi.
- Kullanıcılar: ürün sahibi ve partneri (iki kişi). Bu alan herkese açılırsa sağlık verisi için açık rıza ve aydınlatma metni gerekir (KVKK özel nitelikli veri).

## Alınan kararlar

| Konu | Karar | Not |
| --- | --- | --- |
| AI sağlayıcı | Claude API; öğün, tabak ve etiket ayrıştırma `claude-opus-5-5` | Genel AI chat `claude-sonnet-5-5` kullanır (2026-10-19 kararı); kalori ayrıştırması doğruluk için Opus'ta kalır |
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
| Platform | Web PWA; native mobilde yok (2026-10-30 kararı) | Manifest ve ikonlar eklendi (`apps/web/app/manifest.ts`, service worker yok). Kurulum adımları ve Xiaomi HyperOS izni: `ENVIRONMENT_STATUS.md` > PWA Kurulumu. Telefonda ana ekrana eklenen web uygulaması kullanılır |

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
      { items: [{ meal, name, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g, confidence, library_food_id, usda_query }], notes }
  → uygulama validator'ı (sonlu, negatif olmayan sayılar; beslenme şemasındaki meal_entries check'leri ve hassasiyeti; en fazla 30 kalem)
  → besin referansına bağlama (lib/ai/nutrition/grounding.ts): usda_query + Türkçe ad ile eşleşme, gramla kcal/makro
      kalemlere value_source (library | reference | estimate), reference ve en fazla 3 alternatives eklenir
  → onay kartı (kalemler düzenlenebilir)
  → "Ekle" → RPC ile yazılır (route kayıt yapmaz)
```

- Model `ANTHROPIC_NUTRITION_MODEL`, boşsa `claude-opus-5-5`; effort `medium`, server-side fallback açık. `stop_reason` içerikten önce kontrol edilir: refusal `422`, max_tokens/geçersiz çıktı `502`.
- Öğün belirtilmezse yerel saatten tahmin edilir (system prompt kuralı: 05–11 kahvaltı, 11–16 öğle, 16–18 ara öğün, 18–23 akşam, 23–05 ara öğün).
- Kütüphanede ad veya takma adla eşleşen kalemde kütüphane değerleri öncelikli kullanılır ve `library_food_id` döner; bağlamdaki kütüphanede olmayan id'ler `null`'a düşürülür. Kütüphane oturum sahibinin `foods` satırlarından okunur; sahiplik yazma tarafında da (`meal_entries` `(food_id, user_id)` foreign key'i) doğrulanır.
- Barkod fazında paket besin tablosu fotoğrafı `{ kind: "label", image: { media_type, data }, productName? }` ile aynı route'a gelir; `parseNutritionLabel` (`lib/ai/nutrition/label-parser.ts`) 100 g veya 100 ml başına (`per_100` + `per_100_unit: "g" | "ml"`) ve porsiyon başına (`per_serving`) kcal/makro ile porsiyon gramını döner, okunamayan alanlar `null` kalır.
- İstek sınırları: metin en fazla 1000 karakter; görsel base64 en fazla 4.000.000 karakter (~3 MB, Vercel'in 4,5 MB gövde sınırı altında) ve JPEG/PNG/WebP/GIF. Gövde doğrulaması `lib/ai/nutrition/request-body.ts` içindedir.
- Bugünkü kayıtlar ve kütüphane route'ta sunucudan okunur (`lib/ai/nutrition/context.ts`); gövdedeki eski `todaySummary`/`library` alanları yok sayılır. Okuma hatasında kota tüketilmeden 500 döner.
- Kişisel porsiyonlar (`toPortionHistory`): öğün ve tabak ayrıştırmasında kullanıcının son 90 günlük `meal_entries` kayıtlarından (en çok 400 satır) Türkçe katlanmış ada göre en az iki kez yenen en sık 30 yiyeceğin medyan gramı verilir; kayıtların çoğu adetliyse 1 adetin gramı. Model miktar söylenmeyen kalemde bunu kullanır, söylenen miktar her zaman önceliklidir; fotoğrafta görünen miktar belirgin farklıysa ona göre ayarlar. Okunamazsa ayrıştırma boş listeyle sürer. Tartılmış 10 tabakla (Nutrition5k) ölçümde gram hatası ~%21'den ~%15'e, kalori hatası ~%35'ten ~%27'ye indi (2026-10-30).
- Tabak fotoğrafı `{ kind: "plate", image }` ile aynı route'a gelir. `parsePlatePhoto` (`lib/ai/nutrition/plate-parser.ts`) öğün şemasını döner ve aynı bağlamadan geçer. `ai_logs`'a `nutrition_parse` route tipi ve `nutrition-plate-v1` prompt sürümüyle yazılır.

## Besin referansı

- Kaynak: USDA FoodData Central CSV'leri; SR Legacy (2018-04), Foundation (2026-04-30) ve FNDDS (2024-10-31). Bebek maması, fast food, restoran ve ABD yerli yemekleri kategorileri alınmaz. Değerler 100 g başınadır (içeceklerde ≈100 ml); porsiyonlar USDA'nın gram karşılıklarıdır.
- Dosyalar: `apps/web/lib/nutrition-reference/foods.json` (üretilir, elle düzenlenmez), `search.ts` (arama ve eşleştirme, saf fonksiyonlar), `dataset.ts` (sunucuda tek seferlik indeks), `food-search.ts` (kutu araması). Türkçe adlar ve takma adlar elle derlenen `scripts/food-reference/tr-names.json`'dadır; Türkçe adı olmayan gıda aramada görünmez ama eşleştirmede kullanılır.
- Yeniden üretme: USDA indirme sayfasındaki üç CSV zip'ini açıp `node scripts/food-reference/build.mjs <sr_legacy_dir> <foundation_dir> <fndds_dir>`.
- Eşleştirme (`matchReference`): AI'ın `usda_query`'si ile İngilizce ad belirteçleri karşılaştırılır (kapsama ağırlıklı; baş sözcük tutmalı; sorguda olmayan "no/meatless/nonfat/free" cezalı; "with X" yalnız X gıdada varsa eşleşmiş sayılır); Türkçe ad ya da takma ad tam tutarsa güçlü ek puan. Sorgu "without/no X" diyorsa X'i (sos için yağ ve sirke dahil) içeren gıda Türkçe ad tutsa da elenir: yağ ayrı kalem yazılmışken yağlı salata seçilmez. Eşik `REFERENCE_MATCH_THRESHOLD` altındaysa ya da gram bilinmiyorsa kalem AI tahmini kalır; Türkçe ad tam tutsa da tarifin en az %40'ı gıdada geçmeli. "nonfat" ↔ "fat free/skim" eşdeğerdir; "with X"te X gıdada yoksa ceza alır. Referansın kalorisi AI'ın kendi tahmininin 2 katından fazla ya da yarısından az ise (fark >50 kcal) referans uygulanmaz, seçenek olarak kalır: yanlış referans "tahmini" işaretli tahminden daha zararlıdır. "Bunu mu demek istedin?" seçenekleri yalnız Türkçe adlı gıdalardır. USDA'daki benzeri Türk tarifinden belirgin farklı oranlarda yapılan yemeklerde (ör. menemen: domates ağırlıklı; USDA'daki domatesli yumurta yumurta ağırlıklı) AI `usda_query`'yi null bırakır ve kalem AI tahmini kalır.
- Arama: `GET /api/nutrition/search?q=` (1-60 karakter, auth zorunlu). Önce kişisel kütüphane (`foods`, Türkçe karakter katlamalı sözcük başı eşleşmesi), sonra referans (Türkçe ad ve takma adlar). AI çağırmaz, kota tüketmez.
- Barkod: `GET /api/nutrition/barcode?code=` (8-14 rakam, auth zorunlu). Önce oturum sahibinin `foods` kaydı (barkodla), sonra Open Food Facts v2 (6 sn zaman aşımı, kimlikli User-Agent; `lib/nutrition-reference/open-food-facts.ts`). Cevap `found` + ürün (100 g/ml değerleri, paket ve porsiyon miktarı), `not_found` ya da `incomplete`. Kalori makrolarla (4/4/9) %35'ten fazla tutarsızsa ürün `incomplete` sayılır (yanlış değer kütüphanede kalıcılaşmasın). `incomplete` cevabı OFF'taki ürün adını taşır; etiketten ad okunamazsa bu ad kullanılır. "Listede yok" kartında ürünü Open Food Facts'e ekleme bağlantısı vardır. Kapsam (2026-10-30): OFF'ta ~4,9 milyon ürün, Türkiye'de satılan ~11.600 ürünün yalnız ~%50'sinde kalori dolu; ücretsiz ve Türkiye kapsamı OFF'tan iyi bir kaynak yok (USDA, FatSecret, Edamam, UPCitemdb, GS1 incelendi). Eksik ürünler etiket okunarak kişisel kütüphanede birikir. AI çağırmaz, kota tüketmez.

## Arayüz

2026-10-22 redesign'ı sonrası durum:

- Dosyalar:
  - Sayfa `app/dashboard/nutrition/page.tsx`, ekran `components/nutrition/NutritionScreen.tsx`.
  - İstemci servisleri, saf dönüşümler ve görünüm modeli `lib/features/nutrition/`.
  - Testler: `apps/web/tests/unit/nutrition-ui.test.mjs`, `nutrition-view.test.mjs`, `nutrition-compose.test.mjs` (öğün taslağı), `nutrition-reference.test.mjs` (referans, arama, barkod), `nutrition-routes.test.mjs` (parse/search/barcode route'ları, ağsız), `nutrition-golden.test.mjs` (gerçek Claude çıktılarıyla bağlama regresyonu ve ad dosyası senkronu), `nutrition-library.test.mjs` (kütüphaneden silme). E2E: `tests/e2e/nutrition.spec.ts` (oturumsuz 401'ler; sahte ayrıştırma ve yakalanan yazmalarla "Öğün ekle" akışı).
- Hedef kurulumu (Beslenme tanıtımı, `components/onboarding`):
  - Adımlar: eksikse cinsiyet ve doğum günü, boy (manken + dikey cetvel), kilo (yatay cetvel), hedef, aktivite.
  - Sonra `calculateNutritionTargets` ile hesaplanan kalori ve makrolar gösterilir; kullanıcı onaylar ya da elle düzenler (`targets_overridden: true`).
  - Kayıt `upsert_nutrition_profile` ve gerekirse `upsert_weight_log` ile yapılır; kayıtlı profilde kilo değişmediyse kilo kaydı yazılmaz.
- Düzen:
  - `KcalSummaryCard`: kalan kalori halkası (dokununca hedefler paneli) ve üç makro.
  - `MealList`: dört öğün satırı. Dolu satır öğün detayını (`MealDetailSheet`) açar: kalemler, kalem düzenle, sil + geri al, "Bu öğüne ekle". Kalem düzenlerken gram değişince kcal ve makrolar açılıştaki değerlere oranla güncellenir; adet değişince gram da (birim aynıysa); elle yazılan alan bir daha kendiliğinden değişmez (`meal-draft.ts` `editMealDraft`). Boş satırdaki "+" o öğüne ekleme panelini açar. Satırdaki öğün saati o gün girilen ilk kaydın saatidir; geçmiş güne sonradan girilen kayıtta saat gösterilmez.
  - `WaterWeightCards`: su (+250 ml, son eklemeyi geri al) ve kilo (son kilo, haftalık fark, 7 gün eğilimi). "Kilo ekle" `WeightSheet`'i açar (0,1 kg adım).
  - `WeeklyKcalCard`: son 7 gün çubukları (pencere bugüne göre), hedefi aşan gün vurgulu. Seçili gün penceredeyse o gün vurgulanır; geçmiş gün seçiliyken bugün bir noktayla işaretli kalır. Grafik kütüphanesiz.
  - `GoalsSheet`: kayıtlı hedefler; "Öneriyi uygula" ve "Elle düzenle".
  - Mobil üst bardaki "+" bu sayfada "Öğün ekle"dir.
- Öğün ekle (`MealAddSheet`, mantık `lib/features/nutrition/meal-compose.ts`):
  - Üstte öğün seçimi, altında tek kutu ("Ne yedin? Yaz ya da ara"). Kısa yazı arar: kütüphane ve genel besinler, genel besin 100 g ile eklenir. Sayı, virgül, "ve/ile" ya da 4+ sözcük cümle sayılır ve "Lumi ile ayrıştır" (`kind: "meal"`) önerilir. Mikrofon (Web Speech API varsa) söyleneni kutuda canlı yazar; sessizlik dinlemeyi bitirmez, tarayıcı oturumu kendisi kapatırsa dinleme metin korunarak yeniden başlar. Dinleme büyük mikrofona dokununca biter ve metin doğrudan ayrıştırılır (`kind: "meal"`); en çok 2 dakika sürer, sonra eldeki metinle biter. Hata durumunda mikrofona dokunmak yeniden dinler, "Yazarak ekle" metni kutuya taşır.
  - Lumi metni ayrıştırırken (yazıp gönderince ya da mikrofona dokunup bitirince hemen) kutunun altında kameradaki analiz kartının panel sürümü görünür (`CameraAnalyzing` `AnalyzingCard tone="light"`): dönen Lumi küresi, son adımda duran adımlar ("Lumi düşünüyor…" → "Kaloriler hesaplanıyor…"), belirsiz ilerleme çubuğu ve "Vazgeç". Ayrıştırılan metin kutuda salt okunur ve sönük kalır; taslak boşsa altında satır iskeleti görünür. "Vazgeç" isteği iptal eder, hata olursa mesaj çıkar; iki durumda da metin kutuda düzenlenmeye hazır kalır.
  - Kutu ve taslak boşken örnek cümle, son yenenler ve kayıtlı öğünler (en çok 50) gösterilir; bunlar AI çağırmaz. İstisna: "Kayıtlı" kartıyla açılınca kutudaki yazı temizlenir; kayıtlı öğünler taslak doluyken de ekle düğmesinin altında kalır (birden çok seçilir, "Eklendi, çıkar" ile çıkarılır). Kayıtlı öğünler "Düzenle" ile silinir (`delete_food`, hemen; toast'taki "Geri al" ürünü aynı değerlerle `upsert_food` ile yeniden yazar). Silinen ürün yalnız listeden çıkar, geçmiş kayıtlar kalır. Kutuya 8-14 haneli barkod numarası yazılınca "Barkodu ara" çıkar (kamerasız masaüstü ya da okunmayan barkod).
  - Eklenenler taslak listesinde (`MealComposeList`) birikir: ad, gram kutusu, kcal, çıkar. Birden çok referans eşleşmesi olan kalemin adı "Bunu mu demek istedin?" seçimini açar. Referansa bağlanamayan değer ve fotoğraftan gelen gram "tahmini" işaretlidir. "Yiyecek ekle" kutuya döner; kaynak adı ya da porsiyon önerisi gösterilmez.
  - "Öğle yemeğine ekle · X kcal" `add_meal_entries` çağırır (source `ai`, `manual`, `library` ya da `barcode`; `raw_input` yazılan metinler; `food_id` kütüphane eşleşmesi). Taslak en çok 30 kalemdir.
  - Öğün elle seçilmediyse AI'ın kalem öğünü korunur: "sabah yumurta, öğlen lahmacun" iki öğüne yazılır, satırda öğün adı görünür ve düğme "Öğünlerine ekle" olur. Öğün elle seçilirse bütün kalemler o öğüne yazılır.
  - Kamera (`MealCamera`, tam ekran, arka kamera): Fotoğraf (tabak, `kind: "plate"`), Barkod (canlı tarama: tarayıcının `BarcodeDetector`'ı, yoksa `@zxing/library`) ve Etiket (`kind: "label"`). Sonuç aynı satırlarla gelir: doğrudan kaydedilir, taslağa eklenir ya da "Bir tane daha" ile sürer. Kamera açılmazsa galeriden fotoğraf seçilir. Analiz sürerken kare donar (çekilen fotoğraf ya da barkodun okunduğu kare), kadrajdan tarama ışığı geçer ve alttaki kartta adımlar sırayla değişir (`CameraAnalyzing`); kart "Vazgeç" ile isteği iptal eder.
  - Barkodla gelen ürünün varsayılan miktarı porsiyondur; porsiyon yoksa küçük paketin tamamı (en çok 200 g ya da 500 ml), o da yoksa 100 g/ml. Barkod bulunamazsa ya da "Yanlış ürün mü?" denirse etiket okunur ve ürün o barkodla kütüphaneye yazılır (`label_photo`); Open Food Facts ürünü `open_food_facts` kaynağıyla yazılır. Kütüphaneye ilk okutmadaki porsiyonla yazılır (porsiyon, küçük paket ya da 100 g/ml), ikinci okutma aynı miktarla gelir. Kamera aynı barkodu 3 sn içinde yeniden eklemez.
  - Kamera ve mikrofon izni `Permissions-Policy: camera=(self), microphone=(self)` ile yalnız kendi origin'imize açıktır (`lib/security/headers.ts`).
- Navigasyon: mobil gooey alt nav, web kenar çubuğu ve komut paleti. XP/streak bağlantısı yoktur.

## Bilinçli olarak yok ya da ertelenenler (2026-10-30)

- Native mobil: beslenme yalnız web/PWA'dadır, `apps/mobile`'da yoktur. Parite gerekirse Bearer-token API (route'lar cookie oturumu kullanır), native kamera ve `lib/features/nutrition` mantığının (`meal-compose`, `view-model`, `calculations`) `packages/shared`'e taşınması gerekir.
- Erişim ve KVKK: kişisel proje; erişim iki hesapla kısıtlanmaz, açık rıza metni şimdilik yok (`DECISIONS.md`). Ürün dışa açılırsa yeniden ele alınır.
- XP/streak bağlantısı: kapsam dışı (XP task kaynaklıdır; kaloriyi oyunlaştırmak istenmiyor).
- Bildirim/hatırlatma: ertelendi; Web Push service worker ister ve service worker bilinçli olarak yok.
- Hedef kilo: ertelendi; `goal` (lose/maintain/gain) ve sabit kalori farkı iki kişi için yeterli.
- Asistan (chat) beslenme verisini okumaz (veri minimizasyonu).
- Veri dışa aktarma ve hesap silme: backend'i olmadığı için gösterilmez.
- Open Food Facts için önbellek ve kullanıcı başı sınır: ertelendi; okutmalar elle yapılır, 429'da anlaşılır mesaj döner.
- Arama kutusunda Enter, cümle olmasa da Lumi ile ayrıştırır (arama sonuçlarındaki ilk satır "Lumi ile ekle" ile tutarlı); barkod numarasında Enter barkodu arar.

## Veri modeli

Kaynak: `supabase/migrations/20261020120000_add_nutrition.sql`, test: `supabase/tests/nutrition.test.sql`, tipler ve hedef hesabı: `packages/shared/src/nutrition.ts`.

Bütün tablolar `profiles` üzerinden kullanıcı silinince cascade ile silinir. RLS açıktır; authenticated yalnız kendi satırlarını select eder, insert/update/delete yetkisi yoktur, anon'a hiçbir şey açık değildir. Yazmalar `app_private` security definer RPC'leri ve aynı adlı public security invoker wrapper'larıyla yapılır. Tarihler İstanbul yerel günüdür; yazmalarda gelecek tarih en fazla yarın olabilir.

| Tablo | İçerik |
| --- | --- |
| `nutrition_profiles` | `user_id` pk; `sex` (`female`/`male`), `birth_date` (yaş 13–100), `height_cm`, `activity_level` (`sedentary`, `light`, `moderate`, `active`, `very_active`), `goal` (`lose`, `maintain`, `gain`), `kcal_target` (800–6000), `protein_g_target`, `carbs_g_target`, `fat_g_target`, `targets_overridden`, `water_ml_target` (500–6000, varsayılan 2000) |
| `foods` | kişisel kütüphane: `name`, `aliases` (en fazla 20), `barcode` (8–14 rakam, kullanıcı başına unique), `serving_description`, `serving_grams`, porsiyon başına `kcal` ve makrolar, `source` (`manual`, `ai_correction` (eski kayıtlar; 2026-10-29'dan beri yazılmaz), `open_food_facts`, `label_photo`). Barkodlu ürün ilk okutmadaki porsiyonla saklanır (porsiyon ya da küçük paket; bilinmiyorsa "100 g/ml") |
| `meal_entries` | `eaten_on`, `meal` (`breakfast`, `lunch`, `dinner`, `snack`), `name`, `quantity`/`unit`/`grams`, `kcal` (tam sayı), makrolar, `food_id` (kütüphane kalemi silinirse null), `source` (`ai`, `manual`, `barcode`, `library`), `raw_input` |
| `weight_logs` | kullanıcı + gün başına bir `weight_kg` (20–400) |
| `water_logs` | her ekleme bir satır, `amount_ml` (1–5000) |

RPC'ler (imzalar ve dönüş tipleri `packages/shared/src/database.types.ts` içindedir):

| RPC | Not |
| --- | --- |
| `upsert_nutrition_profile` | RPC hesaplama yapmaz, gelen değerleri yazar. Hedefleri client `calculateNutritionTargets` ile hesaplar (kilo: `latest_weight`); `targets_overridden` true ise client profil değişince hedefleri yeniden hesaplamaz. İlk kurulumda kilo `upsert_weight_log` ile ayrı çağrıda yazılır |
| `add_meal_entries(p_eaten_on, p_items, p_raw_input)` | Onay kartı: 1–30 kalemlik jsonb dizisi tek transaction'da yazılır, bir kalem geçersizse hiçbiri yazılmaz |
| `update_meal_entry`, `delete_meal_entry` | Yalnız sahibinin kalemi |
| `upsert_food`, `delete_food` | id yoksa aynı barkodlu, barkod da yoksa aynı adlı kalem güncellenir; kütüphanede kopya oluşmaz. Güncelleme tam değiştirmedir: null gönderilen barkod/porsiyon/alias temizlenir |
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
