# Hava Durumu (Open-Meteo)

Son güncelleme: 2026-11-13

Lumi'nin hava durumu aracı (`get_weather`) ve Ayarlar › AI › Bağlantılar › Hava durumu şehri için kanonik belge. Araç omurgası `AI_TOOL_CALLING_PLAN.md`'dedir.

Durum (2026-11-13): kod `feat/asistan-hava-durumu` dalında; migration `20261113100000_add_weather_locations` hosted'a uygulanmadı, gerçek modelle denenmedi.

## Kaynak ve koşullar

Sağlayıcı [Open-Meteo](https://open-meteo.com/): anahtarsız, ücretsiz REST API; düz `fetch`, kütüphane yok. Resmi sayfalardan 2026-11-13'te doğrulanan koşullar:

- Ücretsiz API yalnız ticari olmayan kullanım içindir ([terms](https://open-meteo.com/en/terms)). Örnek olarak abonelik ya da reklam içermeyen kişisel/kâr amacı gütmeyen uygulamalar ve ev otomasyonu sayılır; abonelikli ya da reklamlı uygulama, ticari ürün sayılmaz. LumiMate kişisel, reklamsız ve aboneliksizdir; sayfa "birkaç kişinin kullandığı kişisel uygulama"yı ayrıca anmıyor, bu yorumdur. Uygulama ücretli ya da reklamlı olursa ticari plan gerekir.
- Kotalar: günde 10.000, saatte 5.000, dakikada 600, ayda 300.000 çağrı. IP ve uygulama başına uygulanır; kötüye kullanımda haber vermeden engelleyebilirler. 10'dan fazla değişken isteyen çağrı birden fazla sayılır (cevaptaki `X-RateLimit-Cost`); tahmin isteğimiz tam 10 değişkendir (maliyet 1,0, canlı denendi).
- Veri CC BY 4.0'dır ([licence](https://open-meteo.com/en/licence)): verinin gösterildiği her yerin yanında Open-Meteo'ya bağlantı (örnek metin "Weather data by Open-Meteo.com") ve lisans bağlantısı istenir, değişiklik yapıldıysa belirtilir. Yer adları GeoNames'tendir (CC BY), ayrı atıf metni istenmez; panelde yine yazılır.
- Geocoding: `GET https://geocoding-api.open-meteo.com/v1/search?name=&count=&language=&format=json` (1-100 sonuç, `language=tr` Türkçe ad döner; tek harf sonuç vermez; "ad, il/ülke" niteleyicisi tam eşleşmelidir). Kimlikle okuma `GET .../v1/get?id=` (belgede örnekle anılır; bilinmeyen kimlik 400 "Location ID not found" döner, canlı denendi). Hata 400 `{ error: true, reason }`.
- Tahmin: `GET https://api.open-meteo.com/v1/forecast` (`latitude`, `longitude`, `timezone` günlük değişkenlerde zorunlu, `start_date`/`end_date` ya da `forecast_days` en çok 16, birimler varsayılan °C, km/sa, mm). Günlük `weather_code` günün en şiddetli WMO kodudur.

## Konum

- Arka planda cihaz konumu (GPS) alınmaz. Kullanıcı Ayarlar › AI › Bağlantılar › Hava durumu'ndan şehir arar ve seçer; seçim `public.weather_locations`'ta tutulur (kullanıcı başına tek satır): Open-Meteo yer kimliği, ad, il, ülke kodu ve 2 ondalığa (≈1 km, şehir düzeyi) yuvarlanmış koordinat.
- Tablo: authenticated yalnız kendi satırını select eder (RLS); yazma yalnız `save_weather_location` / `delete_weather_location` RPC'leriyle (`app_private` security definer gövde + public security invoker wrapper; service-role yok). Kısıtlar: ad/il 1-60 karakter ve kontrol karakteri yok, ülke kodu iki büyük harf, koordinat aralıkta. pgTAP: `supabase/tests/weather_locations.test.sql`.
- Mevcut tercih tabloları uymadı: `user_preferences` yalnız tanışma cevaplarını tutar ve satırı tanışma bitince açılır; `user_settings`'e doğrudan yazma kapalı ve RPC'si yok. Bu yüzden küçük, geriye uyumlu yeni tablo.
- Kaydetmede istemci yalnız `{ placeId }` gönderir; sunucu yeri Open-Meteo'dan kimlikle yeniden çözer, temizler, yuvarlar ve kaydeder (istemcinin gönderdiği ad ya da koordinat kaydedilmez).

## Route'lar

- `GET /api/weather/places?q=` (oturum; 2-60 karakter): sunucu üzerinden arama, en çok 8 sonuç `{ id, name, region, countryCode, country, label }`, koordinat dönmez. Tarayıcı Open-Meteo'ya gitmez (CSP `connect-src 'self'` değişmedi, kullanıcının IP'si sağlayıcıya gitmez).
- `GET /api/weather/location` → `{ location | null }`; `PUT` (aynı köken + oturum, gövde yalnız `{ placeId }`) → `{ location }`, 404 yer yok; `DELETE` (aynı köken + oturum) → `{ deleted }`.
- Sağlayıcı yoğunsa (429) 503, ulaşılamazsa 502; ham sağlayıcı ve DB metni istemciye gitmez.

## Araç: `get_weather`

- Okuma aracı, her kullanıcıya sunulur, strict değildir. Girdi: `location` (isteğe bağlı yer adı; "İzmir'de" gibi ek atılır), `from`, `to` (bugün ile bugün + 6 gün arası; ikisi de yoksa bugün + 2 gün), `hourly_date` (o günün 3 saatlik blokları; bugünse bitmiş bloklar atlanır).
- Konum: `location` varsa anlık aranır; yoksa kayıtlı şehir. İkisi de yoksa `weather_location_missing` ("kullanıcıya şehri sor ya da Ayarlar'ı göster").
- Sonuç: `location` (ad, il, ülke, `source: saved_city | search`, varsa `otherMatches`), `now` (bugün dahilse şu anki saatin sıcaklığı ve durumu), `days[]` (tarih, gün adı, bugün/yarın, durum, en düşük/en yüksek °C, yağış olasılığı %, yağış mm, en kuvvetli rüzgâr km/sa), `hourly` (istenirse). Saat dilimi turun `timeZone`'udur (Europe/Istanbul); yurt dışı şehirde de günler İstanbul gününe göre bölünür.
- Arama sırası: Open-Meteo nüfus ağırlıklı önek eşleşmesi döner ("Kemer" → önce Rusya'daki Kemerovo). Adı tam eşleşenler öne alınır; aralarında kayıtlı şehrin ülkesi (yoksa Türkiye), sonra nüfus. Aynı adlı başka kayda değer yerler (nüfusu seçilenin en az %10'u ya da nüfus bilinmiyorsa idari merkez) `otherMatches` olarak döner; model hangi yere baktığını söyler.
- Hatalar: `weather_location_missing`, `weather_location_unavailable`, `weather_place_not_found`, `weather_out_of_range`, `weather_rate_limited`, `weather_unavailable`, `invalid_input`. İstek başına 5 sn, araç aşaması 12 sn.
- Sistem talimatı: hava yalnız sorulduğunda ya da önerilen planda dışarıda yapılacak iş varsa okunur; tahmin kesin bilgi gibi sunulmaz (`today-assistant-v4.1`). Bağlama her turda hava eklenmez.

## Kirlilik kararı

Hava sonucu turu kirletmez (`source: "external"` değil): "yarın yağmurlu, yürüyüşü öğlene alayım mı?" akışındaki küçük yazmalar onaya düşmez. Bunun güvencesi:

- Sonuç yalnız sayılardan, tarihlerden ve bizim metinlerimizden kurulur: WMO kodu → kendi Türkçe açıklamamız (`codes.ts`), gün adları `Intl`'den, ülke adı ISO kodundan `Intl.DisplayNames` ile. Sağlayıcının ülke adı, hata metni ve diğer alanları modele gitmez.
- Tek harici metin yer adıdır (ad ve il; GeoNames kitle kaynaklıdır). Yalnız `cleanPlaceText` görünümüyle girer: harf, boşluk, tire, kesme işareti, nokta; en çok 48 karakter ve 6 kelime; kontrol ve görünmez biçim karakteri yok. Uymayan ad düzeltilmez, aday atılır. Aynı kural DB'ye yazarken ve DB'den okurken de uygulanır.
- Kalan risk: kurala uyan kısa bir yer adı (≤ 6 kelime, yalnız harf) yine de talimat gibi okunabilir. Bunun için kullanıcının sorduğu yerin aramasında böyle bir adın ilk sırada gelmesi gerekir; etkisi tek bir küçük, geri alınabilir yazmayla sınırlıdır (silme, toplu iş ve takvim yazmaları zaten onaylıdır). Kabul edildi.

## Önbellek

- Next veri önbelleği: `fetch(url, { next: { revalidate } })`. Vercel'de örnekler ve istekler arasında paylaşılır; yalnız 200 cevap saklanır. Tahmin 30 dk, arama ve kimlikle okuma 1 gün.
- Anahtar URL'dir: koordinat 2 ondalık, parametre sırası sabit, tarih aralığı (bugün..bugün + 6) URL'de. Aynı şehir için gün içinde bütün kullanıcılar ve turlar aynı kaydı okur; gece yarısı anahtar kendiliğinden değişir (dünün tahmini bugüne sızmaz). Bayat kayıt arka planda yenilendiği için en kötü durumda tahmin ≈1 saat eskidir.
- Vercel'in çıkış IP'leri paylaşımlıdır; Open-Meteo'nun IP başına sınırı başka kiracılarla birlikte dolabilir. Bu durumda araç `weather_rate_limited` döner.

## Atıf

Ayarlar'daki Hava durumu satırının altında "Tahminler Open-Meteo.com · CC BY 4.0", şehir panelinde "Yer adları GeoNames, tahminler Open-Meteo.com · CC BY 4.0" bağlantıları durur. Açık konu: lisans atfı verinin gösterildiği yerin yanında istiyor; tahmin Lumi'nin sohbet cevabında görünür, sohbette atıf yok (bkz. Bilinen sınırlar).

## Bilinen sınırlar

- Gerçek modelle denenmedi; araç birim testleri sahte Open-Meteo ile, istemci ve araç ayrıca canlı Open-Meteo'ya karşı (salt okuma) denendi.
- Sohbet cevabında Open-Meteo atfı yok. Öneri: araç turda kullanıldıysa cevabın altına küçük "Hava verisi: Open-Meteo.com" satırı (`done` olayında ve mesaj metadata'sında kaynak bilgisi).
- Sabah özeti bildirimi havayı içermez.
