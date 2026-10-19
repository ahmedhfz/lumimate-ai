# Beslenme (Kalori) Takibi Planı

Son güncelleme: 2026-10-19

Durum: **Planlandı, implementation başlamadı.** Bu dosya ayrı bir "Kalori Sayar" prototipi için kullanıcıyla alınan kararları LumiMate'e taşır. Uygulanmış sistem gibi okunmamalı.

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
| Platform | Web PWA | Manifest ve ikonlar eklendi (`apps/web/app/manifest.ts`, service worker yok). Kurulum adımları ve Xiaomi HyperOS izni: `ENVIRONMENT_STATUS.md` > PWA Kurulumu |

Prototipte alınıp LumiMate'te geçersiz kalan kararlar: ayrı Supabase/Vercel projesi, tema ve animasyon tercihleri. LumiMate'in auth'u, RLS/RPC desenleri ve `DESIGN_SYSTEM.md` geçerlidir.

## AI kayıt akışı

```
"öğlen 2 lahmacun 1 ayran"
  → POST /api/nutrition/parse { kind: "meal", text, todaySummary?, library? }
      oturum zorunlu, günlük AI kotası tüketir (consume_ai_daily_usage)
      bağlam: İstanbul yerel saati, bugünkü kayıtlar, kişisel yemek kütüphanesi (en fazla 50)
  → parseMealText (lib/ai/nutrition/meal-parser.ts), Claude structured output
      { items: [{ meal, name, quantity, unit, grams, kcal, protein_g, carbs_g, fat_g, confidence, library_food_id }], notes }
  → uygulama validator'ı (sonlu, negatif olmayan sayılar; beslenme şemasındaki meal_entries check'leri ve hassasiyeti; en fazla 30 kalem)
  → onay kartı (kalemler düzenlenebilir)
  → "Ekle" → RPC ile yazılır (route kayıt yapmaz)
```

- Model `ANTHROPIC_NUTRITION_MODEL`, boşsa `claude-opus-5-5`; effort `medium`, server-side fallback açık. `stop_reason` içerikten önce kontrol edilir: refusal `422`, max_tokens/geçersiz çıktı `502`.
- Öğün belirtilmezse yerel saatten tahmin edilir (system prompt kuralı: 05–11 kahvaltı, 11–16 öğle, 16–18 ara öğün, 18–23 akşam, 23–05 ara öğün).
- Kütüphanede ad veya takma adla eşleşen kalemde kütüphane değerleri öncelikli kullanılır ve `library_food_id` döner; istekteki kütüphanede olmayan id'ler `null`'a düşürülür. Kütüphane şimdilik istemciden geldiği için `library_food_id` güvenilmeyen bir ipucudur; sahiplik yazma tarafında (`meal_entries` `(food_id, user_id)` foreign key'i) doğrulanır.
- Barkod fazında paket besin tablosu fotoğrafı `{ kind: "label", image: { media_type, data }, productName? }` ile aynı route'a gelir; `parseNutritionLabel` (`lib/ai/nutrition/label-parser.ts`) 100 g veya 100 ml başına (`per_100` + `per_100_unit: "g" | "ml"`) ve porsiyon başına (`per_serving`) kcal/makro ile porsiyon gramını döner, okunamayan alanlar `null` kalır.
- İstek sınırları: metin en fazla 1000 karakter; görsel base64 en fazla 4.000.000 karakter (~3 MB, Vercel'in 4,5 MB gövde sınırı altında) ve JPEG/PNG/WebP/GIF. Gövde doğrulaması `lib/ai/nutrition/request-body.ts` içindedir.
- Bugünkü kayıtlar ve kütüphane şimdilik istek gövdesinden gelir; beslenme tabloları geldiğinde route bunları DB'den okuyacak şekilde değiştirilir.
- Kartta düzeltilen kalem kişisel kütüphaneye kaydedilmek üzere önerilir.

## Veri modeli taslağı

Hepsi kullanıcıya bağlı, RLS açık; yazma işlemleri LumiMate desenine uygun olarak `app_private` RPC'leri üzerinden yapılır.

| Tablo | İçerik |
| --- | --- |
| profil alanları | cinsiyet, doğum tarihi, boy, aktivite seviyesi, hedef (ver/koru/al), kalori ve makro hedefleri, `targets_overridden`, su hedefi. `profiles` veya ayrı bir tabloya eklenmesi implementation'da kararlaştırılır |
| `foods` | kişisel kütüphane: ad, takma adlar, barkod (kullanıcı başına unique), porsiyon açıklaması/gramı, kcal ve makrolar, kaynak (`manual`, `ai_correction`, `open_food_facts`, `label_photo`) |
| `meal_entries` | gün (yerel tarih), öğün (`breakfast`, `lunch`, `dinner`, `snack`), ad, miktar/birim/gram, kcal ve makrolar, `food_id`, kaynak, ham girdi |
| `weight_logs` | günde bir ölçüm (kullanıcı + gün unique) |
| `water_logs` | her ekleme bir satır |

## Başlamadan önce gerekenler

1. `README.md` kapsam disiplinindeki "Finance/health integration" maddesi ve bu dosyadaki "Health integration" satırı için ürün kararı `DECISIONS.md`'ye yazılır.
2. Tamamlandı: AI sağlayıcı Gemini'den Anthropic'e taşındı (`app/api/ai/chat/route.ts`, `lib/ai/today-assistant.ts`, `scripts/validate-env.mjs`, `turbo.json`, release smoke env, Sentry scrubber).
3. Tamamlandı: öğün ayrıştırma için AI kotası. İki hesap kullanıcı bazlı override ile 1000/gün alır (`DECISIONS.md`); `20261019120000_add_ai_usage_overrides` 2026-10-19'da hosted ortama uygulandı ve iki override satırı eklendi.
4. Profil/onboarding alanları ve hedef hesabı eklenir.

## Önerilen PR sırası

1. Gemini → Claude geçişi (tamamlandı).
2. Beslenme şeması ve RPC'leri.
3. Profil alanları ve hedef hesabı.
4. Öğün ayrıştırma, onay kartı, Today kartı ve beslenme sayfası.
5. Barkod, kilo, su, haftalık özet.
6. PWA manifest. Beslenme işinden önce eklendi.
