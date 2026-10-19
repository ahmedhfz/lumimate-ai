# Beslenme (Kalori) Takibi Planı

Son güncelleme: 2026-10-20

Durum: **Faz 2 tamamlandı (2026-10-20).** Faz 1A veri katmanı (PR #44) ve Faz 1B AI ayrıştırma route'u (PR #45) main'de; `20261020120000_add_nutrition` ve `20261020130000_allow_nutrition_ai_log_routes` hosted ortama uygulandı. Faz 2'de Beslenme sayfası, onay kartı ve Bugün kartı eklendi; route bağlamı artık sunucuda okunur. Sıradaki: Faz 3 barkod (Open Food Facts + etiket fotoğrafı).

## Amaç ve kullanıcılar

- Ücretli kalori uygulamalarının yerine, doğal dilden öğün kaydeden AI destekli, basit bir kalori takibi.
- Kullanıcılar: ürün sahibi ve partneri (iki kişi). Bu alan herkese açılırsa sağlık verisi için açık rıza ve aydınlatma metni gerekir (KVKK özel nitelikli veri).

## Alınan kararlar

| Konu | Karar | Not |
| --- | --- | --- |
| AI sağlayıcı | Claude API; öğün ve etiket ayrıştırma `claude-opus-5-5` | Genel AI chat `claude-sonnet-5-5` kullanır (2026-10-19 kararı); kalori ayrıştırması doğruluk için Opus'ta kalır |
| AI çıktısı | Structured output (JSON schema) | Serbest metin parse edilmez |
| Maliyet | Kişi başı ~$1–3/ay (günde ~6 kayıt) | Prompt caching yok: istekler saatler arayla gelir, cache 5 dakikada düşer. Anthropic Console'da aylık harcama limiti tanımlanır |
| Ses | Ayrı STT servisi yok | Klavyenin dikte tuşu kullanılır |
| Tabak fotoğrafı | v1'de yok | Fotoğraftan kalori tahmini sonraki faza kalır |
| Barkod | Open Food Facts (ücretsiz) | Bulunamazsa paketin besin tablosu fotoğrafını Claude okur (~$0.006/okutma), ürün kütüphaneye kaydedilir |
| Kayıt akışı | Önce onay kartı, "Ekle" ile kaydet | LumiMate'in "kullanıcı onayı olmadan AI mutasyonu yok" kuralıyla uyumlu |
| Kişisel yemek kütüphanesi | Var | Düzeltilen kalemler ve barkodlu ürünler saklanır, sonraki AI isteklerinde bağlama eklenir |
| Hedefler | Profilden Mifflin-St Jeor ile hesaplanır, elle düzenlenebilir | Elle düzenlendiyse profil değişince yeniden hesaplanmaz |
| Ek takip | Kilo, su, haftalık özet | Haftalık özet ayrı tabloda tutulmaz, sorguyla hesaplanır |
| Ürün kapsamı | Sahip ve partneri için kapsamda | Sağlık verisi yalnız sahibine RLS ile açık; başka kullanıcılara açılırsa açık rıza gerekir (`DECISIONS.md`) |
| Platform | Web PWA | Manifest ve ikonlar eklendi (`apps/web/app/manifest.ts`, service worker yok). Kurulum adımları ve Xiaomi HyperOS izni: `ENVIRONMENT_STATUS.md` > PWA Kurulumu |

## Arayüz kararları

- Sekme adı "Beslenme", route `/dashboard/nutrition`.
- Bugün ekranına "Ne yedin?" kartı eklenir; mobil yelpaze menüye 7. öğe olarak Beslenme eklenir.
- Profil kurulumu Beslenme sekmesinin ilk açılışında yapılır (`get_nutrition_day` → `profile: null`), sonradan düzenlenebilir.
- XP/streak bağlantısı şimdilik yok.
- Sayfa düzeni: üstte özet halkası ve makro barları, ortada 4 öğün kartı, altta sabit "Ne yedin?" çubuğu (barkod butonu Faz 3'te eklenir), aşağıda su, kilo ve 7 günlük grafik.
- UI sade ve mevcut bileşenlerle kurulur; ileride bütün uygulama yeniden tasarlanacağı için bu alanda ayrı tasarım yatırımı yapılmaz.

Prototipte alınıp LumiMate'te geçersiz kalan kararlar: ayrı Supabase/Vercel projesi, tema ve animasyon tercihleri. LumiMate'in auth'u, RLS/RPC desenleri ve `DESIGN_SYSTEM.md` geçerlidir.

## AI kayıt akışı

```
"öğlen 2 lahmacun 1 ayran"
  → POST /api/nutrition/parse { kind: "meal", text }
      oturum zorunlu, günlük AI kotası tüketir (consume_ai_daily_usage)
      bağlam sunucuda okunur: İstanbul yerel saati, get_nutrition_day kayıtları, foods kütüphanesi (en fazla 50)
  → parseMealText (lib/ai/nutrition/meal-parser.ts), Claude structured output
      { items: [{ meal, name, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g, confidence, library_food_id }], notes }
  → uygulama validator'ı (sonlu, negatif olmayan sayılar; beslenme şemasındaki meal_entries check'leri ve hassasiyeti; en fazla 30 kalem)
  → onay kartı (kalemler düzenlenebilir)
  → "Ekle" → RPC ile yazılır (route kayıt yapmaz)
```

- Model `ANTHROPIC_NUTRITION_MODEL`, boşsa `claude-opus-5-5`; effort `medium`, server-side fallback açık. `stop_reason` içerikten önce kontrol edilir: refusal `422`, max_tokens/geçersiz çıktı `502`.
- Öğün belirtilmezse yerel saatten tahmin edilir (system prompt kuralı: 05–11 kahvaltı, 11–16 öğle, 16–18 ara öğün, 18–23 akşam, 23–05 ara öğün).
- Kütüphanede ad veya takma adla eşleşen kalemde kütüphane değerleri öncelikli kullanılır ve `library_food_id` döner; bağlamdaki kütüphanede olmayan id'ler `null`'a düşürülür. Kütüphane oturum sahibinin `foods` satırlarından okunur; sahiplik yazma tarafında da (`meal_entries` `(food_id, user_id)` foreign key'i) doğrulanır.
- Barkod fazında paket besin tablosu fotoğrafı `{ kind: "label", image: { media_type, data }, productName? }` ile aynı route'a gelir; `parseNutritionLabel` (`lib/ai/nutrition/label-parser.ts`) 100 g veya 100 ml başına (`per_100` + `per_100_unit: "g" | "ml"`) ve porsiyon başına (`per_serving`) kcal/makro ile porsiyon gramını döner, okunamayan alanlar `null` kalır.
- İstek sınırları: metin en fazla 1000 karakter; görsel base64 en fazla 4.000.000 karakter (~3 MB, Vercel'in 4,5 MB gövde sınırı altında) ve JPEG/PNG/WebP/GIF. Gövde doğrulaması `lib/ai/nutrition/request-body.ts` içindedir.
- Bugünkü kayıtlar ve kütüphane route'ta sunucudan okunur (`lib/ai/nutrition/context.ts`); gövdedeki eski `todaySummary`/`library` alanları yok sayılır. Okuma hatasında kota tüketilmeden 500 döner.
- Kartta düzeltilen kalem kişisel kütüphaneye kaydedilmek üzere önerilir.

## Arayüz (Faz 2)

- Sayfa: `app/dashboard/nutrition/page.tsx`; bileşenler `components/nutrition/`, istemci servisleri ve saf dönüşümler `lib/features/nutrition/` (testler: `apps/web/tests/unit/nutrition-ui.test.mjs`).
- İlk açılışta `profile: null` ise `NutritionProfileForm` açılır: cinsiyet, doğum tarihi, boy, kilo, aktivite, hedef ve su hedefi. Hedefler `calculateNutritionTargets` ile gösterilir; "Hedefleri elle düzenle" `targets_overridden: true` yazar. Kayıt önce `upsert_weight_log`, sonra `upsert_nutrition_profile`; düzenlemede kilo değişmediyse kilo kaydı yazılmaz. Profil sayfadaki "Profil ve hedefler" ile düzenlenir.
- Düzen: `NutritionSummaryCard` (kalan kalori halkası, makro barları) → 4 `MealSectionCard` (kalemler, toplam, kalem düzenle/sil) → sabit `MealLogComposer` çubuğu → `WaterCard` (+250 ml, son eklemeyi geri al), `WeightCard` (bugünün kilosu, son kayıt), `WeeklyKcalChart` (recharts, hedef çizgisi).
- Onay kartı (`MealConfirmDialog`): kalemlerin ad, miktar/birim, gram, kcal, makro ve öğünü düzenlenir, kalem çıkarılır, AI notu gösterilir. "Ekle" `add_meal_entries` (source `ai`, `raw_input` kullanıcının metni, `food_id` kütüphane eşleşmesi) çağırır. Besin değeri düzeltilen kalemde "Düzeltmeyi kütüphaneme kaydet" (varsayılan kapalı) `upsert_food` (`ai_correction`) çağırır; güncellenen kütüphane kaleminin takma adları ve barkodu korunur, yenen miktar tek porsiyon olarak saklanır.
- Bugün ekranında `TodayNutritionCard`: kalan kalori ve aynı giriş/onay akışı; profil yoksa Beslenme kurulumuna link verir.
- Menüler: masaüstü sidebar, 7 öğeli mobil yelpaze (6 öğe iki yay halinde) ve Topbar araması. XP/streak bağlantısı yoktur.

## Veri modeli

Kaynak: `supabase/migrations/20261020120000_add_nutrition.sql`, test: `supabase/tests/nutrition.test.sql`, tipler ve hedef hesabı: `packages/shared/src/nutrition.ts`.

Bütün tablolar `profiles` üzerinden kullanıcı silinince cascade ile silinir. RLS açıktır; authenticated yalnız kendi satırlarını select eder, insert/update/delete yetkisi yoktur, anon'a hiçbir şey açık değildir. Yazmalar `app_private` security definer RPC'leri ve aynı adlı public security invoker wrapper'larıyla yapılır. Tarihler İstanbul yerel günüdür; yazmalarda gelecek tarih en fazla yarın olabilir.

| Tablo | İçerik |
| --- | --- |
| `nutrition_profiles` | `user_id` pk; `sex` (`female`/`male`), `birth_date` (yaş 13–100), `height_cm`, `activity_level` (`sedentary`, `light`, `moderate`, `active`, `very_active`), `goal` (`lose`, `maintain`, `gain`), `kcal_target` (800–6000), `protein_g_target`, `carbs_g_target`, `fat_g_target`, `targets_overridden`, `water_ml_target` (500–6000, varsayılan 2000) |
| `foods` | kişisel kütüphane: `name`, `aliases` (en fazla 20), `barcode` (8–14 rakam, kullanıcı başına unique), `serving_description`, `serving_grams`, porsiyon başına `kcal` ve makrolar, `source` (`manual`, `ai_correction`, `open_food_facts`, `label_photo`). 100 g bazlı kaynaklar porsiyonu "100 g" olarak saklar |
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
5. Faz 3: barkod (Open Food Facts + etiket fotoğrafı) ve "Ne yedin?" çubuğuna barkod butonu.
6. PWA manifest. Beslenme işinden önce eklendi.
