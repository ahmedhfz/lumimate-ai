# Tasarım Sistemi

Bu dosya web uygulamasının (`apps/web`) tasarım sistemini ve UI guardrail'ini özetler. Kaynak koddur: token'lar ve malzeme sınıfları `apps/web/app/globals.css`, primitive'ler `apps/web/components/ui/glass`, kabuk `apps/web/components/layout`, bilgi mimarisi `apps/web/lib/navigation.ts`.

## Redesign Policy

- 2026-10'da kullanıcı açıkça tam yeniden tasarım istedi ve uygulandı: Claude Design "Premium Liquid Glass" prototipi (telefon ve web; repo dışında) bütün web ekranlarına taşındı. Tasarım dili, bilgi mimarisi, kabuk, auth ve onboarding değişti; Supabase şeması, RPC'ler ve API route'ları değişmedi. Karar kaydı `DECISIONS.md` > UX/UI.
- 2026-11'de kullanıcı arayüzün "slop görünmeyen, güzel" bir hâle gelmesini istedi; ana tema (lila, cam) kaldı. "Sakin Cam" yenilemesi uygulandı: cam malzemeleri sadeleşti, web kabuğu kenar rayına geçti ve "cam kap + sıvı" dili onboarding dahil bütün ekranlara yayıldı (bkz. Cam Kap + Sıvı). Zemin önce sakinleştirilmişti; kullanıcı eski/yeni karşılaştırmasında zemini fazla sade bulduğu için renkli aurora lekeleri geri getirildi. Tipografi, davranış, veri akışı, onboarding akışı ve auth ekranlarının yapısı değişmedi. Karar kaydı `DECISIONS.md` > UX/UI.
- Bu yenilemeden çıkan kalıcı ilkeler:
  - Tipografi değişmez: Inter ve mevcut punto skalası kalır; başlığa serif ya da başka font denenmez.
  - İmza görseller korunur: Bugün'deki cam küre, İlerleme'deki alev, Lumi küresi ve Gün Akışı dalgası. Sadeleştirme bunları düzleştirmez ya da kaldırmaz.
  - Her şey karta konmaz. Kart yalnız gerçekten gruplanan içerik içindir (liste, grafik, form, hata notu); özetler ve imza görseller doğrudan zeminde durur.
  - Steril sadeleştirme istenmiyor: düz liste, düz çubuk ve her şeyin beyaz kartta durduğu deneme reddedildi. Sakinlik malzemededir (ince kenar, küçük gölge); karakter imza görsellerde ve renkli zemindedir.
  - Zemin soldurulmaz: renkli aurora lekeleri (mor, mavi, pembe, turuncu) uygulamanın sevilen parçasıdır. Üç soluk ışığa indirilen deneme "çok sade" bulunup geri alındı.
  - Renk anlam taşır: bir kabın sıvısı tek renk ailesindendir ve o rengin anlamı ekranda tektir (mor protein/görev/seri, mavi karbonhidrat/su, turuncu yağ, yeşil kalori/beslenme, gül aşım). Seri görevlerden hesaplandığı için görev rengini (mor) taşır; turuncu yağın rengidir, seride kullanılmaz. Anlamsız çok renkli geçiş kullanılmaz.
  - Büyük görsel değişiklik önce tek ekranda gösterilir; onay alınınca diğer ekranlara yayılır.
  - Telefon önce: kullanıcı uygulamayı telefonda PWA olarak kullanır. Tasarım önce telefonda (≈390 px) yapılır ve doğrulanır; masaüstü ikincildir.
- Bundan sonra büyük redesign veya visual overhaul yine açıkça istenmedikçe yapılmaz; yeni ekranlar bu sistemle kurulur.
- Business logic, AI veya backend işlerinde ilgisiz UI polish yapılmaz.
- Önce `components/ui/glass` primitive'leri ve token'lar kullanılır; tek ekrana özgü parça o ekranın klasöründe kalır.
- Demo veri üretilmez, işlevsiz kontrol konmaz: backend'i olmayan özellik arayüzde gösterilmez.
- Redesign yalnız web'i kapsar; `apps/mobile` (Expo) arayüzü değişmedi.

## Marka Hissi

Yön:

- Varsayılan görünüm Sistem (cihazın açık/koyu teması); Aydınlık ve Karanlık Ayarlar'dan seçilir. Tasarım önce açık temada kurulur, koyu tema aynı token'ların karşılığıdır.
- Soft lilac/purple (`--pri`).
- Sakin, premium, kişisel.
- Sakin cam: renkli aurora zemininin üstünde yüksek opaklıklı, ince kenarlı cam yüzeyler.
- İmza dil "cam kap + sıvı": bir değer, cam bir kabın içindeki sıvı seviyesidir (bkz. Cam Kap + Sıvı).
- Dolu mor yalnız birincil eylemde ve gezinmede kullanılır; seçili chip, segmented ve takvim günü nötrdür (dolu mürekkep ya da kalkık beyaz). Mor ayrıca "bugün"ü ve sıvıyı işaretler.
- Web'de zeminle bütünleşen kenar rayı, mobilde gooey alt navigasyon.

Kaçınılacaklar:

- Generic AI gradient; bir değeri gösteren öğede anlamsız çok renkli geçiş.
- Tanımlı malzeme sınıfları dışında glassmorphism; cam içinde cam.
- Genel cam yüzeylerde parlak beyaz çerçeve ve mor ışıma. Parlak kenar ve derinlik yalnız cam kaplarda ve Bugün küresinde bilinçlidir.
- Her şeyi karta koymak; kalabalık widget düzeni.
- Steril sadeleştirme: düz liste, düz çubuk, imza görselleri düzleştirmek.
- Tipografiyi değiştirmek (serif başlık dahil).
- Çocukça gamification, robot maskot, emoji.
- Dark-only hacker görünümü.
- Enterprise admin yoğunluğu.

## Token'lar, Tipografi ve İkonlar

- Renk ve malzeme token'ları `globals.css` içinde: açık tema `:root`, koyu tema `html[data-appearance="Karanlık"]`. Gruplar: zemin `--bg1/--bg2/--bg3`; metin `--ink/--ink2/--ink3`; çizgi `--line`; vurgu `--pri`, `--pri-text`, `--on-pri`, `--pri-mid`, `--pri-soft`, `--pri-shadow`; durum `--ok`, `--warn`, `--help`, `--rose` (her biri `-text` ve `-soft` ile); cam `--glass-control`, `--glass-card`, `--glass-chrome`, `--glass-border`, `--glass-hi`, `--glass-shadow`; yüzey `--tint`, `--track`, `--raised`, `--raised-shadow`, `--light`, `--scrim`, `--switch-edge`; cam kap `--vessel-edge`, `--vessel-bg`, `--vessel-shadow`, `--vessel-shine`; zemin ışıkları `--blob`; onboarding figürleri `--fig-*`; hareket `--ease-premium`, `--ease-spring`; yoğunluk `--dS`.
  - `--ink3` üçüncül metindir: yalnız büyük ya da süs niteliğindeki yazıda (eksen etiketi, ayraç, başlıktaki sayı) kullanılır; 4.5:1 gerektiren metinde kullanılmaz.
  - `--line` ince çizgidir: kart içindeki satır ayracı, ızgara çizgisi, form alanı kenarı.
  - `--raised` / `--raised-shadow` kalkık nötr yüzeydir (segmented seçim parçası).
  - Cam değerleri sakindir: yüksek opaklık, ince mürekkep kenar (`--glass-border`), küçük gölge. `--tint` beyaz kutu değil, hafif mürekkep yıkamasıdır. `--pri-shadow` birincil dolu yüzeylerin ortak gölgesidir (buton, birincil ikon buton, gönder düğmesi).
  - Vurgu ve durum renkleri prototipten gelir. İstisna: açık temada `--pri-text` (`#4318c4`), `--ok-text` (`#16743f`) ve `--help-text` (`#2459b8`) 4.5:1 kontrast için aynı tonda koyulaştırıldı (gerekçe `globals.css` yorumlarında).
  - `--ink2` ikincil metindir ve normal boyutta da 4.5:1 verir. Açık temada `rgba(23, 19, 58, 0.78)`: prototipteki %68, zemine doğrudan yazılan küçük metinde (tarih satırı, sayaçlar, bölüm başlıkları) aurora lekesi + sayfa havası (`lm-ambient`) üstünde ~3.9:1'e iniyordu. Zemin sabit, yazı kaydığı için ölçü en koyu leke noktası ile en güçlü hava lekesinin üst üste geldiği yerdir; %78 orada 4.5:1'i geçen en düşük alfadır (canlı ölçümde en kötü 4.7:1, cam kart ve panelde ~7:1 ve üstü). Koyu temada `rgba(236, 240, 255, 0.72)` değişmedi (ölçülen en kötü 5.6:1).
- Tailwind (`tailwind.config.ts`): `lm-*` renkleri (`text-lm-ink`, `text-lm-ink3`, `bg-lm-pri/12`; `lm-ink3` ve `lm-line` dahil; opaklık `color-mix` ile), yoğunlukla ölçeklenen boşluklar (`p-d-16` = `calc(16px * var(--dS))`), `shadow-glass`, `shadow-lm-pri`, `ease-premium`, `ease-spring`, `animate-lm-rise|lm-fade|lm-spin`. Eski renk adları (`ink`, `muted`, `primary`, `canvas` vb.) ve `.page-shell`, `.soft-card`, `.dashboard-density` gibi eski sınıflar kaldırıldı.
- Yeni sabit renk yerine token kullanılır. Bilinçli istisnalar: prototipte iki temada da sabit olan parlama gölgeleri ve birkaç alfa değeri; sıvı renkleri (`.lm-liquid` tonları iki temada aynıdır); Bugün küresinin modülde sabit kenar ve parlama renkleri (`--orb-*`, `today.module.css`).
- Font Inter; `next/font/google` ile derlemede indirilip kendi barındırılır (CSP `font-src 'self'`), değişken (`opsz`). Arayüz yalnız 400 / 500 / 600 ağırlığını ve `tailwind.config.ts` içindeki punto skalasını (`text-lm-*`: 12, 13, 15, 16 yalnız form alanı, 17, 20, 24, 32, 44, 56) kullanır; `tnum` ve `cv11` açıktır, form alanlarında `tnum` kapalıdır. Açık gerekçe olmadan yeni font eklenmez. Tek istisna kopyalanacak kod ve anahtardır (Ayarlar'daki kişisel API paneli: anahtar, adres, JSON gövde): sistemin eş aralıklı yazısı kullanılır (indirilen font yok), rastgele anahtarda l/1/I ve O/0 ayırt edilsin.
- Tipografi sınıfları `.lm-h1` (title1 32/38), `.lm-h2`, `.lm-sub`, `.lm-cap` (13/500 ink2, cümle düzeni); React karşılıkları `PageTitle`, `SectionCaption`. `.lm-num` büyük rakamlar içindir (yüzde, kcal, XP): Inter 600 ve tablo rakamı, sayaç sayarken zıplamaz; punto ayrıca verilir. Keyfi `text-[Npx]`, 650+ ağırlık, ek `tracking-*` ve büyük harfli aralıklı etiket kullanılmaz; harf aralığı punto token'ının içindedir. Başlığın üstüne etiket (eyebrow) konmaz.
- `cn()` (`lib/utils.ts`) tailwind-merge'e punto skalasını tanıtır; tanıtılmazsa `text-lm-body` gibi sınıflar renk sanılıp aynı çağrıdaki renk sınıfını siler. Skalaya adım eklenirse oraya da eklenir.
- Metin sadeliği: aynı bilgi bir ekranda iki biçimde verilmez (ör. hem yüzde hem "x / y"); boş durumda en fazla tek kısa cümle ya da başlık + eylem; satır başına tekrarlanan boş durum yazısı ve açıklama alt başlığı konmaz. Görünür metin kalkınca kontrolün erişilebilir adı korunur.
- İkonlar Solar (Iconify): `components/icons/solar.tsx` (`SolarIcon`). `solar-data.ts` üretilmiş dosyadır, elle düzenlenmez: ikon ya da stil `generate-solar-icons.mjs` listesine eklenir ve script `@iconify-json/solar` paketinin `icons.json` dosyasıyla yeniden çalıştırılır. Stil: Linear varsayılan, Bold Duotone aktif/vurgu, Bold dolu renkli yüzey. İkonlar dekoratiftir (`aria-hidden`); anlamı `aria-label` ya da yanındaki metin taşır.
  - Tek istisna marka logolarıdır: `components/icons/brand.tsx` (`BrandLogo`; Google Takvim, Google "G", WhatsApp). Yalnız üçüncü taraf hizmeti adıyla anan yerde, o hizmeti tanıtmak için kullanılır: Ayarlar › Bağlantılar'daki Google Takvim satırı (20 px ikon sütununda 18 px; dolu olduğu için çizgi ikonlardan biraz küçük), asistanın Google Takvim ve WhatsApp taslağı eylem kartlarında başlığın önü (16 px, sessiz tek satırlık kartta 14 px; görev ve beslenme gibi uygulama içi eylemlerde logo yok) ve "Google ile devam et" düğmesi (20 px). Resmi SVG'den alınır, kaynağı dosyada yazar; renk ve şekil değiştirilmez (`currentColor`, tema rengi, filtre yok), iki temada aynıdır. Logolar da dekoratiftir (`aria-hidden`): anlamı yanındaki metin taşır; durum (ör. "yeniden bağlanmalı", eylem kartının yapıldı/bekliyor/hata dairesi) logoyla söylenmez.
- Grafikler kütüphanesiz SVG/CSS ile çizilir. `lucide-react`, `recharts` ve `motion` bağımlılıkları kaldırıldı.

## Cam Malzemeleri

- `.glass-control` (`blur(18px) saturate(185%)`): nav hapı, ikon butonlar, segmented, chip, Lumi hapı.
- `.glass-card` (`blur(22px) saturate(170%)`): içerik kartları ve paneller.
- `.glass-tint`: cam içindeki iç yüzey; hafif mürekkep yıkaması, kenarsız, `backdrop-filter` yoktur.
- Sakin cam: yüksek opaklık, ince mürekkep kenar, küçük gölge; genel camda parlak beyaz çerçeve ve mor ışıma yoktur. Cam kaplar (`.lm-vessel`) bu malzemelerden bağımsızdır (bkz. Cam Kap + Sıvı).
- Kart (`glass-card`) yalnız gruplanan içerik içindir; özetler ve imza görseller zeminde durur (bkz. Redesign Policy).
- Cam içinde cam yok: `glass-card` içindeki yüzeyler `tint` varyantını kullanır (`GlassCard material`, `Button`/`IconButton variant`, `Chip`/`SegmentedControl surface`). Camın atasına boştayken `filter` ya da `opacity < 1` verilmez; ikisi de `backdrop-filter`'ı bozar.
- Kırılma: ilk boyama betiği (`lib/pre-paint-script.ts`) tarayıcıyı Chromium olarak pozitif tespit ederse `html.lm-refract` ekler; yalnız o zaman ve yalnız fareli cihazda (`hover: hover` ve `pointer: fine`) `.glass-control` `url(#lmRefract)` SVG filtresini alır (filtre aynı layout'ta gizli SVG'dir).
- Dokunmatik cihaz performansı (`hover: none` ya da `pointer: coarse`): Her animasyon ya da kaydırma karesinde tarayıcı bütün `backdrop-filter` yüzeylerini yeniden bulanıklaştırır; 120 Hz telefonda (8,3 ms kare bütçesi) bu kasmaya yol açıyordu. Bu yüzden dokunmatikte:
  - İçerik camı (`glass-card`, `glass-control`) bulanıksız, yarı saydam dolgudur. Zemin zaten bulanık lekelerden oluştuğu ve cam yüksek opaklıkta olduğu için görünüm aynı kalır.
  - Kalıcı sabit kabuk `lm-glass-chrome` ile işaretlenir ve bulanıklık yerine neredeyse opak `--glass-chrome` dolgusu alır; altından kayan yazı sızmaz. Kapsadıkları: üst bar kapsayıcıları (doğrudan çocuk `glass-control`), Lumi adası, alt nav, çevrimdışı şeridi ve Asistan yazma alanı.
  - Geçici katmanlar `lm-glass-live` ile işaretlenir ve gerçek cam kalır, çünkü açıkken arkaları durgundur. Kapsadıkları: `Sheet`, toast ve komut paleti. İçerik camı olanlar (`glass-card lm-glass-live`: panel, komut paleti, öğün kamerası kartı) her cihazda daha yoğun `--glass-overlay` dolgusu alır (açıkta %94→88 beyaz); bulanıklık zayıf çizilse de arkadaki sayfa yazısı okunmaz.
  - Yeni bir sabit katman bu iki sınıftan birini almalıdır.
- Dokunmatikte boşta animasyon döngüsü bırakılmaz. Zemin ışıkları durur ve ayrı katman olmaz (`will-change` yok). Lumi küresi (`.lm-orb-spin`) dönmez. Bugün küresinin dalgası ve nefesi iki tur oynayıp durur. Cam kaplardaki sıvı dalgaları da iki turla sınırlıdır (`.lm-tube-wave`, Beslenme'deki makro şişeleri ve su bardağı, Plan'da bugünün şişesi). Gün Akışı'nda odak halkası ve tüpteki kabarcıklar üç tur oynar. Onboarding ve auth küresinin satır içi döngüleri `--lm-loop` (tur sayısı) ve `--lm-drift` (onboarding zemininin sürüklenmesi) değişkenleriyle sınırlanır; dokunmatik medya sorgusu bu değişkenleri verir. Yeni bir `infinite` animasyon dokunmatikte ya sınırlı tur oynar ya da yalnız etkileşim veya yükleme süresince çalışır. Doğrulama: production build'de mobil emülasyonda, bir süre bekledikten sonra boştayken çizilen kare sayısı 0 olmalı (Chromium trace, `Display::DrawAndSwap`).
- Safari kuralı: WebKit'te `backdrop-filter` içindeki `url()` blur'u da düşürür. Bu yüzden taban kurallarda `url()` yoktur ve tespit iOS'taki Chrome/Edge/Firefox'u (WebKit) dışarıda bırakır.
- Zemin `AppBackground` (`.lm-aurora`): `--bg1 → --bg2 → --bg3` dikey gradyan ve renkli aurora lekeleri (mor, mavi, turuncu, pembe; telefonda `lm-blob-1..5`, ≥768'de 7 leke). Lekeler bulanık (`filter: blur`) dairelerdir, fareli cihazda yavaşça sürüklenir, koyu temada `--blob` ile söner. `fixed`, `z-index: -1`; üstündeki sarmalayıcıların zemini saydam kalır ki cam zemini göstersin. `--body-background` (kabuk dışı sayfalar ve iOS esneme alanı) aynı tonda düz gradyandır.
- Ekrana özel renk havası zeminin üstüne, sayfanın `<main>` öğesindeki ortam ışığıyla eklenir (`.lm-ambient` + `data-mood`; bkz. Cam Kap + Sıvı).
- "Şeffaflığı azalt" açıkken cam düz `--bg2` olur, perde bulanıklığı kalkar. Dolu zeminli aktif durumlarda (seçili chip'in mürekkep zemini, Ayarlar'dayken üst bardaki avatar) cam sınıfı verilmez; aksi halde düz zemin metni okunmaz yapar.

## Cam Kap + Sıvı

Uygulamanın imza dili: bir değer, cam bir kabın içindeki sıvı seviyesi olarak gösterilir. Bugün'deki cam küre bu dilin ilk örneğidir; tüpler, şişeler, bardak, tekne ve küreler aynı dili konuşur.

- Yapı taşları (`globals.css`):
  - `.lm-vessel`: kabın cam gövdesi (`--vessel-edge`, `--vessel-bg`, `--vessel-shadow`). Genel cam malzemelerinden bağımsızdır: parlak beyaz kenar ve derinlik burada bilinçlidir. `backdrop-filter` yoktur; cam kartın içinde de kullanılabilir.
  - `.lm-liquid[data-tone]`: sıvı; üstten dibe iki renkli gradyan (`--liq-a`, `--liq-b`).
  - `.lm-tube` (tam yuvarlak uçlu tüp), `.lm-tube-h` (yatay), `.lm-tube-fill` (seviye), `.lm-tube-wave` (yüzey dalgası), `.lm-tube-shine` (camın parlaması, `--vessel-shine`).
  - `LiquidTube` (`components/ui/glass/Liquid.tsx`): `value` 0–100, `tone`, `orientation` (dikey dipten yukarı, yatay soldan sağa dolar), `wave` (yalnız dikeyde, geniş kaplarda), `shine`. Boyut ve biçim `className` ile verilir (tüp, bodur hazne, boncuk).
  - Ekrana özgü kaplar kendi klasöründe kalır: `PlanVial` (Plan), `MacroSplitTube` (Beslenme), `FlowTube` ve düğüm küreleri (Gün Akışı, `flow-visuals.tsx`), Asistan'ın karşılama küresi. Beslenme'nin kalori halkası, makro şişesi ve küçük su bardağı `components/nutrition/vessels.tsx` içindedir (`KcalRing`, `MacroVial`, `MiniWaterGlass`); Beslenme ekranı ve beslenme tanıtımının sonuç adımı aynı kapları kullanır. Günlük çubuklar aynı dili modül stilleriyle çizer.
- Tonların anlamı (`LiquidTone`):
  - `pri` (mor): görev ve XP ilerlemesi, seri (kandil, boncuklar ve aralarındaki sıvı), protein, kalan AI hakkı; tamamlanan kısım.
  - `soft` (soluk mor): planlanan ama henüz tamamlanmayan yük, vurgusuz gün.
  - `help` (mavi): su ve karbonhidrat; Gün Akışı'nda odaktaki görev.
  - `warn` (amber): yağ, günün hedefi, hedefin üstündeki haftalık ortalama, azalan AI hakkı.
  - `ok` (yeşil): günün kalorisi.
  - `rose` (gül): günlük kalori hedefinin aşımı (Bugün'deki beslenme özeti).
  - Sıvı renkleri iki temada aynıdır. Koyu sıvı tamamlananı, soluk sıvı planlananı gösterir (Plan şişeleri).
- Ne zaman kullanılır:
  - Bir hedefe ya da ölçeğe oranlanan değer için: ilerleme, kalan miktar, günlük yük, seviye.
  - Bir ekranın imza görseli olarak kap zeminde serbest durur; karta sarılmaz.
  - Boş durumda kap boş cam olarak kalabilir (boş Gün Akışı tüpü, hedef kurulmamış kalori halkası, görevsiz haftanın tüpleri).
- Ne zaman kullanılmaz:
  - Oranı olmayan bilgi için (liste satırı, durum etiketi, düz sayı): metin yeter.
  - Kap tek başına bilgi taşımaz. Süstür (`aria-hidden`); değeri yanındaki metin, `role="progressbar"` sarmalayıcısı ya da kapsayıcının erişilebilir adı söyler.
  - Yatay tüpte dalga çizilmez; dalga dikey ve geniş kaplar içindir.
- Seviye kuralı: karşılaştırmalı kaplarda (Plan şişeleri, İlerleme tüpleri, hedef şişeleri) değer sıfır değilse sıvı görünür bir en az seviyede çizilir ve en yoğun değer kabı ağzına kadar doldurmaz; sıvının yüzeyi görünür kalır.
- Hareket: kap boş başlar ve bir kare sonra dolar; seviye değişimi `--ease-premium` ile geçer (`LiquidTube` 1100 ms). Dokunmatikte dalga iki tur akıp durur; yalnız bekleme süresince çalışan dalga (öğün analizi küresi) sınırlanmaz. "Hareketi azalt" bütün dalga ve geçişleri kapatır. Yeni bir kap dalgası aynı sınırı alır (bkz. Cam Malzemeleri, dokunmatik kuralı).
- Ortam ışığı (`.lm-ambient` + `data-mood`):
  - Sayfanın `<main>` öğesine verilir. İçeriğin arkasında üç yumuşak radyal lekedir (blur filtresi ve hareket yok); koyu temada `--blob` ile söner.
  - Değerler: `today` (mor, mavi, gül), `plan` (mavi, mor, yeşil), `nutrition` (yeşil, mavi, amber), `progress` (amber, gül, mor), `assistant` (gül, mor, mavi), `settings` (mor, mavi; en soluk). Gün Akışı `today` kullanır.
  - ≥1024'te ışık kenar rayına doğru solarak uzanır (maske); sert kenar görünmez.
  - Yeni ekran mevcut bir değeri kullanır ya da `globals.css`'e yenisini ekler.

## Raster Görseller

İkonla anlatılamayan birkaç yerde 3D raster görsel kullanılır: İlerleme'deki alev ve köz (`components/progress/streak-flame.png`, `streak-ember.webp`), doğum günü kartının hediye kutusu (`components/dashboard/today/birthday-gift.webp`) ve çevrimdışı sayfasının kopuk sinyal görseli (`public/assets/offline-signal.webp`).

- Stil: mat 3D kil, yumuşak iç parıltı, sol üstten yumuşak stüdyo ışığı, şeffaf zemin; yazı, harf ve rakam yok. Renkler paletten gelir (mor, lila, gül) ve anlam kuralına uyar. Bir görselin durumları (alev ve köz) aynı kaideyi, kamerayı ve ölçeği paylaşır; köz alevin kaidesine piksel düzeyinde hizalıdır, geçişte kaide kıpırdamaz.
- Üretim: Codex `image_gen` (mevcut görsel stil referansı olarak verilir). Ardından sharp ile alfa temizliği (başıboş düşük alfalı benekler sıfırlanır, neredeyse opak kenarlar opak olur), içeriğe kırpma ya da referansa hizalama, lanczos3 ile küçültme ve WebP. Üretim PNG'leri repoda tutulmaz. Tek renk siluetler (bildirim rozeti) raster üretilmez: elle SVG çizilir, `scripts/generate-pwa-icons.mjs` PNG'ye çevirir.
- Format şeffaf WebP; kaynak gösterim boyutunun 2–3 katıdır (köz 320 px → 84/96 px, hediye 144 px → 48 px, çevrimdışı 408 px → 136 px) ve dosya başına birkaç KB hedeflenir (köz ve hediye ~5 KB, çevrimdışı ~18 KB). Alev eski PNG'dir (46 KB).
- `next/image` kullanılmaz: service worker yalnız `/_next/static/*` dosyalarını önbelleğe alır, `/_next/image` çevrimdışında açılmaz. Görsel statik import edilir (içerik hash'li adres) ve düz `<img>` ile, `width`/`height` ve `decoding="async"` verilerek gösterilir; süs olduğu için `alt=""` taşır.
- Worker'ın ürettiği çevrimdışı sayfası statik import kullanamaz: görseli `public/` altındadır ve ön önbellek listesindedir (`PRECACHE_PATHS`, `lib/sw/rules.ts`); listede olmayan görsel çevrimdışıyken gelmez.
- Görselin hareketi (hediye kutusunun nefesi) "Hareketi azalt"ta kapalıdır ve dokunmatikte sınırlı tur oynar.

## Primitive'ler

`@/components/ui/glass` uygulamanın tek UI primitive katmanıdır:

- `Button` / `buttonClassName`: birincil 50 px ve 15 px köşe (`lm-btn`; `md` 44 px / 14 px), ikincil 44 px ve 14 px köşe (`lm-btn2`; hap değildir; `lg` 50 px / 15 px), metin ve yıkıcı varyant.
- `IconButton` (44px; `primary` gölgesi `--pri-shadow`), `Chip` (mobilde 36px, dokunma alanı 44px; ≥1024 44px; seçili chip dolu mürekkeptir: `--ink` zemin, `--bg1` yazı), `SegmentedControl` (14 px köşe; seçim parçası kalkık nötr yüzey `--raised`, seçili metin `--ink`; seçim `aria-pressed`), `Switch` (52×32, dokunma alanı 44px; erişilebilir ad zorunlu), `TextField` (56px, 15 px köşe, `--line` kenar, 16px yazı, şifre göster/gizle).
- `GlassCard` (varsayılan köşe 24 px; küçük gruplar ve liste kartları 20 px), `Avatar` / `formatInitials` (birincil ton: yumuşak lila zemin, mor harf), `LiquidTube` (bkz. Cam Kap + Sıvı), `PageTitle`, `SectionCaption`, `AppBackground`.
- `Sheet` (panel), `ToastProvider` / `useToast` (tek genel toast), `lockPageScroll` / `unlockPageScroll`, `useLmReducedMotion`.

Görev panelleri `components/tasks` altındadır: `TaskDetailSheet`, `TaskFormModal`, `TaskForm`, `TaskUndoToast`, `TaskNoticeToast` (iyimser kaydetmenin sunucu hatası: veri katmanının `taskNotice`'ını "Tekrar dene"li toast olarak bir kez gösterir).
- Görev ekleme hızlıdır: başta yalnız ad ve "Ekle" görünür, tarih ve saat altta çip olarak özetlenir, gerisi katlanır "Ayrıntılar"dadır. Addaki "yarın 9'da", "cuma 14:30" gibi ifadeler yerelde ayrıştırılır ve çipe uygulanır; çipe dokununca geri alınır (`components/tasks/quick-add.ts`). Düzenlemede bütün alanlar açıktır; ad alanı uzun adın tamamı görünsün diye 3 satıra kadar büyür (Enter yine kaydeder). Form panelden uzunsa eylem satırı (Vazgeç / Kaydet ve hemen üstündeki hata ya da "internet gerekli" notu) panelin dibine yapışır; altından kayan alanlar bulanık geçer.
- Görev detayındaki "Ertele" menüsü: Yarın / Hafta sonu / Gelecek hafta (yarın ya da sonrasına planlı görevde "Ertesi gün" de) ve "Tarih seç"; yalnız görevin tarihinden sonraki seçenekler gösterilir (`lib/features/tasks/postpone.ts`). Bugün'deki tek dokunuşluk "Yarına ertele" / "Yarına taşı" aynı kaydetme yolunu kullanır.
- Tekrarlayan görev arayüzü (`RecurrenceFields`, `RecurrenceMark`, metinler `lib/features/tasks/recurrence.ts`):
  - Yeni görev formunda "Ayrıntılar"ın içinde "Tekrar" bölümü vardır: Tekrarlamaz / Her gün / Hafta içi / Seçili günler / Her ay çipleri (üstte üç, altta iki). Seçili günlerde yedi gün çipi çıkar (390 px ve üstünde tek satır, her biri ≥44 px; daha dar ekranda 4 + 3). Her ayda ayın günü başlangıç gününden gelir ("Her ayın 15’i"; 29–31'de "Kısa aylarda ayın son günü" notu). Bitiş: "Bitmez" ya da tarih. Tekrar seçilince tarih bölümünün adı "Başlangıç" olur; ilk örnek seçilen günden farklıysa "İlk görev: …" yazar, kaydedilemeyecek kuralda hata yazar ve "Ekle" kapanır. Ayrıntılar katlıyken tekrar özeti çip olarak görünür.
  - Var olan tekrarlı görevin "Düzenle"si yalnız o görevi değiştirir; formun üstünde bunu söyleyen not vardır. Kuralı değiştirmek detaydaki ayrı "Tekrarı düzenle" eylemidir: aynı panelde tarih yerine tekrar ve bitiş gösteren form açılır ("Tekrarlamaz" yok), üstte neyin değişeceğini söyleyen not durur.
  - "Tekrarı durdur" panelin içinde onay ister ("Yarından itibaren yeni görev eklenmez…"); sunucu onayından sonra panel kapanır ve "Tekrar durduruldu" toast'ı çıkar. Geri al yoktur.
  - Satır işareti küçük Solar `repeat` ikonudur (`--ink2`): Sonra, Kaçırılanlar, Gün Akışı ızgarası ve dar ajanda kartında alt satırın başında, geniş ajanda kartında başlığın sonunda, Gün Akışı haritasında ve hafta panosunda başlık/saat yanında. Dekoratiftir; satırın erişilebilir adına ", tekrarlayan" eklenir. Detayda "Tekrar" satırı (web'de çip) kuralın özetini yazar ("Her gün", "Pzt, Çar, Cum", "Her ayın 15’i", "· 30 Kasım’a kadar", durmuşsa "· durduruldu").

Ekran bileşenleri kendi klasörlerindedir: `components/dashboard/{today,day-flow,plan}`, `components/assistant`, `components/nutrition`, `components/progress`, `components/settings`, `components/auth`, `components/onboarding`, `components/layout`.

Eski `components/ui/{Button,Card,Progress,AuthToast,AssetImage}`, `RobotMascot`, `RankLadder`, `ReportsCharts`, `lib/assets.ts` ve `lib/motion-presets.ts` kaldırıldı.

## Hareket

- Eğriler: ana `--ease-premium` (`cubic-bezier(0.16, 1, 0.3, 1)`), yay `--ease-spring` (`cubic-bezier(0.34, 1.56, 0.64, 1)`).
- Animasyonlar `globals.css` içindeki CSS keyframe'leridir (prototip adlarıyla: `lmRise`, `lmFade`, `lmNavIn` vb.); animasyon kütüphanesi yoktur.
- Fareli cihazda `.lm-hv` yüzeyi üstüne gelince 1 px kalkar; basılan kontrol küçülür (`scale(0.96)`).
- Sıvı seviyesi ve dalga kuralları Cam Kap + Sıvı bölümündedir.
- JS tarafı (sayaçlar, rAF, gooey motoru, zamanlayıcılar) "Hareketi azalt"ı `useLmReducedMotion()` ile okur.
- `html[data-reduce-motion]` ve `prefers-reduced-motion` bütün CSS animasyonlarını 0.01ms'ye, geçişleri 0s'ye indirir. Geçiş 0.01ms olsaydı kalıtılan `visibility` bir kare gecikir ve açılan katmandaki `focus()` başarısız olurdu. Bu modda `transitionend` gelmez; buna bağlı kod yazılmaz.

### Açılış introsu

- Ne: kurulu uygulamanın soğuk açılışında sistem açılış ekranını devralan ~1,4 sn'lik sessiz katman. İlk karesi açılış ekranının ikizidir (manifest `background_color` lila zemin, maskable ikonun logosu aynı boy ve yerde). Sonra logonun üstünden cam ışık süpürmesi geçer ve zemin temaya döner (karanlıkta ışık kenarlardan logoya doğru mor tonla çekilir), logo küçülüp Lumi küresine dönüşür, kürenin çevresinde cam halka dalgası açılır, küre mercek gibi açılıp uygulamayı ortadan dışa doğru gösterir (iris), katman kalkar. Uygulama altta normal yüklenir; intro yüklemeyi bekletmez.
- Ne zaman: yalnız `display-mode: standalone` (iOS `navigator.standalone`) ve oturumun ilk belgesinde (`sessionStorage`). Yenileme, sayfa içi gezinme, sekme değişimi, geri dönüş, tarayıcı sekmesi, "Hareketi azalt" (sistem ya da uygulama) ve hızlı giriş adresleri (`?add=`: kısayol, paylaşım, bildirim) oynatmaz. Temalı rotada temaya uyar, temasız rotada açıktır.
- Nasıl: statik HTML (`app/layout.tsx`, `.lm-launch`) + CSS keyframe'leri (`globals.css`, `lmLaunch*`); kütüphane, video ve hidrasyona bağlı JS yok. İlk boyama betiği (`lib/pre-paint-script.ts` `LAUNCH_INTRO`) koşulları denetler, `html[data-launch-intro]` yazar, logoyu ön yükler; animasyon olaylarıyla durum çubuğunu (`theme-color`, intro başında açılış ekranının lilası) temaya döndürür ve bitince özniteliği kaldırır (katman `display: none`, intro animasyonu kalmaz). Yalnız `transform`/`opacity` canlanır (iris: deliği küre altında başlayan radyal gradyanlı katmanın büyümesi); `visibility` kesiklidir. Örtü iris başlayana kadar dokunmaları tutar, sonra katman tıklamayı geçirir.
- Ayar: süre `--lm-launch-duration` (keyframe yüzdeleri 1400 ms'ye göre); ilk karenin açılış ekranıyla örtüşmesi `--lm-launch-canvas` (maskable tuvalin ekrandaki boyu, varsayılan 183,3 px: 240 dp adaptive ikon alanı / Chrome'un maskable dolgusu 1,309) ve `--lm-launch-y` (dikey kayma). Bu iki değer tahmindir, telefonda açılış ekran kaydıyla ince ayar yapılır.
- Logo `public/assets/launch-logo.webp`: maskable ikonun zeminsiz ikizi, logonun kaynak pikselleri 1:1 (`scripts/generate-pwa-icons.mjs`); servis worker ön önbelleğindedir (`PRECACHE_PATHS`), çevrimdışı soğuk açılışta da gelir.
- Denetim: `tests/unit/pre-paint-script.test.mjs` (koşullar), `tests/live/audit/acilis-introsu/intro.spec.ts` (telefon ölçüsünde kare kare, video ve koşullar; standalone taklidi `matchMedia` sarmalıyla).

## Kabuk ve Bilgi Mimarisi

- 5 hedef (`lib/navigation.ts`): Bugün `/dashboard/today`, Plan `/dashboard/plan`, Asistan `/dashboard/companion`, Beslenme `/dashboard/nutrition`, İlerleme `/dashboard/progress`.
- Ayarlar (`/dashboard/settings`) mobilde üst bardaki avatardan, web'de kenar rayının dibindeki profil satırından açılır; nav'da aktif hedef olmaz.
- Gün Akışı (`/dashboard/day-flow`) Bugün'ün alt görünümüdür. "Tümünü gör" ile açılır ve nav'da Bugün aktif görünür. Geri kontrolü "‹ Bugün" mobilde üst barda, web'de başlığın üstündedir.
- Mobil kabuk (<1024):
  - Üst bar: solda avatar (Gün Akışı'nda "‹ Bugün"; Ayarlar'dayken yumuşak lila zemin ve mor harf), ortada Lumi adası (Asistan ve Ayarlar'da yok), sağda "+". "+" sayfanın ekleme eylemidir: Bugün, Gün Akışı ve Plan'da görev ekler; sayfa `useShellAddAction` ile kendi eylemini kaydedebilir (Beslenme "Öğün ekle", Plan ve Gün Akışı seçili gün).
  - Alt nav: React Bits GooeyNav uyarlaması. Aktif sekmede ikon ve ad sıvı hap içinde görünür; en fazla 480 px genişlikte ortalanır; çok dar ekranda yalnız ikon kalır.
  - İçerik bar ve nav altından kayar; üstte ve altta solma bandı vardır. Bar ve nav ayrı cam haplardır, aralarındaki zemini bantlar verir: üst bant kabuğun üst payı kadardır, hapların hizası boyunca opak (`--bg1`, zeminin üst rengi) ve son 20 px'te yumuşak solar (duran sayfada içeriğin ilk satırına binmez); alt bant nav'ın üstünün 10 px yukarısına kadar dolu (`--bg3`; Asistan yazma alanı ile nav arasındaki yarığı da örter) ve 116 px'te biter. Bantlar bulanıklığa güvenmez.
- Web kabuğu (≥1024):
  - Sol kenar rayı (232 px): kart değildir, zeminle bütünleşir. İçinde logo, "Ara" düğmesi (komut paletini açar; kısayol rozeti "⌘K", Apple dışında "Ctrl K"), gooey gezinme (satır 44 px) ve dipte profil satırı ile ayarlar dişlisi vardır. Pencere boyunca uzanır ve yapışkandır; pencere 680 px'ten kısaysa normal akışa döner.
  - İçeriğin üstünde ayrı bir arama satırı yoktur. İçerik en fazla 1120 px; sayfanın üst ve alt dolgusu 28 px.
  - Prototipteki 880 px altı yatay sekme çubuğu yoktur; 1024 altında mobil kabuk kullanılır.
- Lumi adası kural tabanlı önerileri (`buildSuggestions`) bugünün görevlerinden (`todayRangeTasks`) gösterir. Her önerinin uygun hedef varsa tek dokunuşluk eylemi vardır (bkz. Ekran Kuralları). Ada Esc, Android geri hareketi ya da dışarı dokunmayla kapanır. Dar ekranda selam kademeli kısalır, kırpılmış metin gösterilmez. Açık adanın zemini opaktır (`--glass-card` + `--bg2`, web başlığındaki açık adayla aynı); kenar çizgisi iç gölgedir ki 44 px'lik düğme kökün kenarlığıyla 42 px'e kırpılmasın.
- Komut paleti ⌘K / Ctrl+K ile her genişlikte açılır; panel ya da onboarding açıkken kısayol çalışmaz.
  - Eylemleri ("Görev ekle", "Öğün ekle", "Klavye kısayolları"), sayfaları ve görevleri arar; combobox + listbox desenidir. ↑/↓, Enter ve Esc document seviyesinde işlenir; Android geri hareketi de paleti kapatır. Sonuç modeli `command-palette-model.ts`'tedir.
  - Başlık eşleşmesi açıklama/kategori eşleşmesinin önüne geçer; gruplar en iyi eşleşmelerine göre dizilir.
  - Sorgu varken her zaman "+ Görev ekle: “…”" satırı vardır ve görev ekleme panelini o başlıkla açar. Hiçbir başlık eşleşmiyorsa en üsttedir, eşleşen varsa en sondadır.
  - Görev seçimi detayı bulunulan sayfada açar: kabuk kendi `TaskDetailSheet`'ini taşır (`shell-commands.ts`). "Öğün ekle" Beslenme'de değilse oraya gider ve sayfanın kaydettiği "Öğün ekle" eylemini çalıştırır.
- Klavye kısayolları (`shortcuts.ts`, kabuk işler): `N` yeni görev (Plan ve Gün Akışı'nda seçili güne), `G` ardından `T/P/A/B/İ` sayfa geçişi (Türkçe klavyede `ı` da İlerleme), `?` kısayol listesi.
  - Odak yazı alanında (input, textarea, select, contenteditable) ya da panel, palet veya onboarding açıkken çalışmaz; Ctrl, ⌘ ve Alt ile basılanlar yok sayılır.
  - Tek tuş kısayolları liste panelindeki anahtarla kapatılabilir (WCAG 2.1.4); tercih tarayıcıda `lumimate:shortcuts` anahtarındadır. ⌘K / Ctrl+K her zaman çalışır.
- Onboarding katmanı açıkken mobil bar ve nav gizlenir, kenar rayı etkisiz olur, toast 24 px'e iner, ⌘K kapanır.
- Çevrimdışı göstergeleri (`components/offline`, veri katmanı `ARCHITECTURE.md` > Çevrimdışı Veri Katmanı):
  - Şerit: sakin bir cam hap (`glass-control` + `lm-glass-chrome`). <1024 kabuğun bar katmanında, barın 8 px altında sabittir ve görünürken kabuğun üst payı (`--lm-top-chrome`, üst solma bandı, scroll-padding) şerit yüksekliği + 8 px kadar uzar (`--lm-offline-h`, şerit html'e yazar): bar ile şerit arasında içerik bandı kalmaz, sayfaların yapışık başlıkları (Asistan) şeridin altında durur. ≥1024 içeriğin başında, solda, kaydırınca 16 px'te yapışkandır. Yalnız söylenecek bir şey varken görünür: "Çevrimdışı · değişiklikler kaydedilecek" ya da "Çevrimdışı · 3 değişiklik bekliyor" ve altında "Son güncelleme 14:32"; "Oturumun yenilenmeli" (Giriş yap); "2 değişiklik gönderilemedi" (Göster); "Sunucuya ulaşılamadı" (Şimdi dene); bir saniyeden uzun süren gönderim; tazelenemeyen veride yalnız son güncelleme saati. Uyarı ikonu `--warn-text`, metin nötr mürekkeptir; eylem sağ uçta ince çizgiyle ayrılır, dokunma alanı şeridin yüksekliğidir (44 px).
  - "Göster" panelinde gönderilemeyenler (Tekrar dene / Vazgeç) ve bekleyenler listelenir.
  - Bekleyen görev satırında (Sıradaki, Sonra, Plan ajandası, Gün Akışı ızgarası) küçük saat ikonu ve "bekliyor" yazar (12 px, `--ink2`, dekoratif; satırın erişilebilir adına ", gönderilmeyi bekliyor" eklenir); görev detayında "Gönderilmeyi bekliyor" notu, su kartında "250 ml bekliyor". İşaret yalnız kuyruk gerçekten beklerken görünür, çevrimiçi anlık yazmada yanıp sönmez.
  - İnternet isteyen eylemler gizlenmez: devre dışı görünür, yanında `info-circle` ikonlu tek satır not ("İnternet gerekli", bağlama göre "Öğün eklemek için internet gerekli" gibi). Ayarlar > Bildirimler'de not ana anahtarın altındadır. Asistan'da gönder düğmesi soluklaşır (yazma alanı açık kalır, taslak kaybolmaz) ve not günlük hak satırının yanındadır; "Tekrar dene" ve "Yeniden yanıtla" kapanır; onay kartında "Onayla / Vazgeç" kapalı görünür ve altında not durur, yapıldı kartındaki "Geri al" yalnız soluklaşır (her kartta not tekrarlanmaz; neden kartın ekran okuyucu açıklamasındadır).
  - Çevrimdışı sayfası (service worker üretir; önbellekte o adresin kabuğu yokken): uygulama zemini gradyanı üstünde ortalı kopuk sinyal görseli (136 px; ön önbellekte, bkz. Raster Görseller), "Çevrimdışısın" başlığı (24/600), tek cümle (15, `--ink2`), birincil "Yeniden dene" ve Bugün kabuğu varsa ikincil "Bugün'e dön". Görünüm ayarına uyar (koyu tema dahil), bağlantı gelince kendini yeniler. Kendi içinde tamdır (satır içi stil); önbellekte uygulama stili varsa yazı tipi Inter, yoksa sistem yazı tipi.
  - Paylaşılan fotoğraf çevrimdışıyken kamera ekranında donmuş kare olarak kalır; alttaki cam kart "İnternet gerekli" ve "Bağlantı gelince Lumi fotoğrafa bakar." der, tek düğme "Vazgeç". Bağlantı gelince analiz kendiliğinden başlar.
  - Çıkış panelinde gönderilmemiş değişiklik varsa açıklamanın altında `danger-triangle` (`--warn-text`) ikonlu tek satır: "Gönderilmemiş N değişiklik bu cihazdan silinecek."
- Bulunamayan sayfa (`app/not-found.tsx`, HTTP 404; eşleşmeyen her adres, `/dashboard` altı dahil): kabuksuz, uygulama zemini üstünde ortalı yumuşak mor daire içinde `routing-2`, "Sayfa bulunamadı" (24/600), tek cümle (15, `--ink2`) ve birincil "LumiMate'e dön" (`/`: oturum varsa Bugün, yoksa giriş). Görünüm ayarına uyar; `/dashboard` dışındaki adreslerde koyu tema ilk boyamadan sonra gelir (ön-boyama betiği yalnız temalı rotalarda çalışır).
- Sayfa sözleşmesi: her sayfa tek `<main>` render eder, dış boşluk ve genişlik vermez; bunları kabuk verir (`--lm-gutter`, `--lm-top-chrome`, `--lm-bottom-chrome`; ≥1024'te pencereye sığan sayfalar için `--lm-page-chrome-y`, sayfa dolgusunun toplamı 56 px). `<main>` ekranın ortam ışığını taşır (`lm-ambient` + `data-mood`). İçerik `isolation: isolate` katmanındadır; kabuğun üstünde görünmesi gereken katmanlar body'ye portal edilir.

## Responsive Sözleşmesi

- Telefon önce: tasarım önce telefonda (≈390 px) yapılır ve doğrulanır; masaüstü ikincildir (bkz. Redesign Policy).
- Breakpoint'ler:
  - 1024 (`lg`) kabuğu değiştirir: altında telefon düzeni (prototip P2), üstünde web düzeni (P3).
  - 768 (`md`) sayfa içi tablet ve iki kolon düzenlerini açar.
  - `xl` / `2xl` kullanılmaz. 320–389 px dar ekran ince ayarları ekranların CSS modüllerindedir.
- Kabuk payları:
  - Yan boşluk 16 px (<640), 24 px (≥640).
  - Mobilde üst 76 px ve alt 132 px, ikisine de `env(safe-area-inset-*)` eklenir. Çevrimdışı şeridi görünürken üst paya şerit yüksekliği + 8 px eklenir.
  - ≥1024 çerçeve en fazla 1480 px (solda 16 px, sağda 28 px dolgu); kenar rayı 232 px, ray ile içerik arası 28 px; içerik en fazla 1120 px, sayfa dolgusu üstte ve altta 28 px.
- Safe area: `viewport-fit=cover`. Bar, nav, solma bantları, panel, toast, auth ve onboarding üst/alt güvenli alan payını kendisi alır. Yatay ekranda sol/sağ pay henüz alınmıyor (bilinen risk, `CURRENT_STATUS.md`).
- <1024'te `html` scroll-padding'i kabuk paylarıyla aynıdır; klavye odağı sabit bar ve nav altında kalmaz.
- Taşma: kabuk `overflow-x: clip` kullanır; taşma kaynağında düzeltilir (`minmax(0,1fr)`, `min-w-0`, kullanıcı metninde `[overflow-wrap:anywhere]`).
- Dokunma hedefi ≥44 px. Görsel küçük kalacaksa vuruş alanı pseudo-element ya da negatif margin ile büyütülür (chip, switch, segmented, panel tutamacı).
- Form alanları 16px'tir (`TextField`); <1024 ya da `pointer: coarse` iken panel (`role="dialog"`) içindeki bütün alanlar da 16px'e zorlanır (iOS odak zoom'u).
- Viewport yüksekliğinden türeyen ölçülerde `dvh`/`svh`, kısa ekranlarda `max-height` sorguları kullanılır.
- z sırası:
  - zemin −1 < alt solma bandı 15 < üst solma bandı 34 < üst bar ve çevrimdışı şeridi (telefon) 35 < Lumi adası 40 < alt nav 50
  - < panel perdesi 60 < panel 61 < palet perdesi 62 < palet 63 < onboarding katmanı 66 < toast 80
  - Sayfaların kendi z-index'leri içerik katmanında izoledir.
- Panel (`Sheet`):
  - <1024 alttan cam paneldir: en fazla 560 px, 28 px köşe, perdeli. Tutamacın vuruş alanı 44 px; aşağı sürükleyince ya da dokununca kapanır.
  - Her genişlikte başlık satırının sağında kapat (X) düğmesi vardır (`lm-ib` 44 px, erişilebilir adı "Kapat"). <1024'te başlığın ilk satırına hizalanır ve dikey negatif payla satır yüksekliğini artırmaz; tutamacın başlık satırına binen vuruş şeridinin üstündedir. Tutamaç X'in işaretçi kopyasıdır: sekme sırasına ve ekran okuyucuya girmez (perde gibi). Bütün kapatma yolları (X, tutamaç, perde, Esc, geri hareketi) aynı `onClose`'u çağırır. Başlık satırında sağda kendi düğmesi olan panel (Asistan geçmişi "Yeni sohbet") dar telefonda düğmesini ikona indirir ki başlık kırılmasın.
  - ≥1024 ortalı diyalogdur: 520 px, `size="lg"` ile 640 px; 24 px köşe.
  - İki bölgedir: sabit başlık (`.lm-sheet-head`: tutamaç, başlık, `headerExtra`, kapat, açıklama) ve kendi içinde kayan gövde (`.lm-sheet-body`). Panel içerik kadar uzar; sığmayınca yalnız gövde kayar, başlık ve kapatma kontrolü hep görünür. Panelin kaydırma kabı gövdedir (yapışkan öğeler ve `scrollIntoView` ona göre çalışır); panelin kendisi `overflow: clip` ile kaydırılamaz ve gövde `position: relative`'dir (sr-only gibi mutlak öğeler panele taşmaz, `scrollIntoView`/`focus()` başlığı yukarı itemez); gövdenin iç boşluğu panelin eski dolgusudur (yanlar 18/24, alt 20/24), kenara uzanan öğeler negatif kenar boşluğunu buna göre alır.
  - body'ye portal edilir; `role="dialog"` ve `aria-modal` taşır, odağı içinde tutar. Açık toast'ın düğmeleri Tab tuzağına panelden sonra gelen ikinci bölge olarak katılır (`focus-trap.ts`); panel açıkken çıkan "Geri al" klavyeyle de erişilebilir. Aynı kural `useOverlayLayer` ve onboarding katmanı için de geçerlidir. Esc yalnız en üstteki paneli kapatır.
  - Android geri hareketi (tuşu) de yalnız en üstteki katmanı (panel, `useOverlayLayer`) kapatır; sayfadan çıkılmaz, kökte PWA kapanmaz (`overlay-stack.ts`, `close-request.ts`). `CloseWatcher` olan tarayıcıda çalışır (Chrome/Edge 120+); Safari/iOS'ta davranış değişmez. Esc keydown dinleyicide işlenip iptal edilir, kapatma isteği olarak ikinci kez işlenmez. Kullanıcı etkileşimi olmadan art arda açılan iki katmanı Chrome aynı gruba koyar ve tek geri ikisini birden kapatır; dokunarak açılan katmanlar birer birer kapanır. Onboarding katmanı bu yığına katılmaz.
  - Kapanış geçişinde `inert` olur. Odak açan öğeye döner; o öğe DOM'dan kalktıysa `returnFocusFallbackRef`'e, o da yoksa `<main>`'e gider.
- Kaydırma kilidi `lockPageScroll`: yığına duyarlıdır; kilit `body`'ye verilir, kaydırma çubuğu genişliği telafi edilir. `html`'e kilit verilmez, verilirse yapışkan kenar rayı ekrandan çıkar.
- Toast (tek, `useToast`; 18 px köşe):
  - <1024 alt nav'ın üstünde ortalı durur (98 px + safe-area; nav olmayan auth/onboarding'de 24 px); panel açıkken ekranın tepesine çıkar.
  - <1024 toast görünürken sayfa sonuna toast'ın kapladığı yükseklik kadar pay eklenir (`html[data-toast-open]`, `--lm-toast-reserve`; `shell.module.css`); sayfa zaten sondaysa o kadar kaydırılır, son satır toast'ın altında kalmaz. Toast kapanınca pay geçişle çekilir. Asistan'da (yazma alanı varken) uygulanmaz; ≥1024'te sayfa itilmez.
  - ≥1024 sağ altta, kapat butonuyla durur.
  - En fazla bir düğme taşır: "Geri al" (`onUndo`) ya da "Tekrar dene" (`onRetry`). Düğmeli toast 10 sn, düğmesiz 5 sn, kısa onay (`short`, ör. "Görev geri yüklendi") 3 sn görünür; üzerine gelince ya da odaktayken süre durur. Canlı bölge düğmeyi ve ne yaptığını da duyurur (`toast-model.ts`).
  - Türler: `done`, `delete`, `calendar`, `info` ve `error` (gül renkli uyarı ikonu). Görev yazması başarısız olunca hata gizlenmez: `kind: "error"`, metin `taskFailureToastText(...)` (`lib/features/tasks/feedback.ts`; ör. "Görev tamamlanamadı", çevrimdışıyken "Bağlantı yok · …") ve "Tekrar dene". Bugün, Gün Akışı, Plan, görev detayı ve Lumi eylemleri aynı metni kullanır.
- Doğrulama: `tests/e2e/responsive.spec.ts`, 13 route (5 auth + gizlilik + 7 dashboard) × 11 viewport (320–1920) için yatay taşmayı ve viewport dışında kırpılan metin/kontrolleri assert eder.
  - `/`, `/onboarding` ve İlerleme'ye yönlenen eski route'lar yalnız yönlendirdiği için matriste yoktur.
  - Varsayılan `test:e2e`'de skip edilir; `RESPONSIVE_E2E=1` ile açılır (dashboard route'ları `E2E_USER_*` ister).
  - Filtreler `RESPONSIVE_ROUTES` / `RESPONSIVE_VIEWPORTS`. `RESPONSIVE_OUTPUT_DIR` ekran görüntüsü ve ölçüm JSON'u yazar; `RESPONSIVE_AUTH_STATE` oturum dosyasını yeniden kullanır (repo dışında tutulur). `RESPONSIVE_LIVE_SESSION=1` dashboard route'larını kayıtlı canlı oturumla ve yazma kalkanı altında açar (`AI_QA_PLAYWRIGHT.md` > Canlı Oturumla UI Denetimi).

## Tema, Yoğunluk ve Erişilebilirlik Ayarları

- Ayarlar > Genel > Deneyim:
  - Görünüm: Aydınlık / Karanlık / Sistem. Kayıtlı tercih yokken Sistem'dir ve `prefers-color-scheme` canlı izlenir; açıkça seçilen Aydınlık/Karanlık korunur.
  - Yoğunluk: Rahat 1.22 / Dengeli 1 / Kompakt 0.72. Değer `--dS` ile boşlukları ölçekler.
  - Şeffaflığı azalt ve Hareketi azalt anahtarları.
- Ayarlar tarayıcıda `localStorage` `lumimate:settings` anahtarında tutulur; DB'ye taşınmadı.
  - `writeAppSettings` diğer anahtarları koruyarak yazar ve `lumimate:settings-changed` olayını yayar.
  - "Görünümü varsayılana döndür" görünüm ayarlarını varsayılana (görünüm: Sistem) döndürür.
- `SettingsApplier` ayarları `html` özniteliklerine yazar: `data-appearance`, `data-density`, `data-reduce-transparency`, `data-reduce-motion`. "Sistem" seçiliyse `prefers-color-scheme`'i izler.
  - Sistem tercihleri `prefers-reduced-transparency` ve `prefers-reduced-motion` uygulama ayarından bağımsız olarak da uygulanır.
- İlk kare: root layout'un ilk boyama betiği (`lib/pre-paint-script.ts`, `app/layout.tsx` head'ine satır içi girer) aynı ayarları (kayıtlı tercih yokken Sistem dahil) temalı route'larda boyamadan önce yazar. `theme-color`'u da uygulamanın geçerli temasına göre ekler ve günceller. Betik ve `SettingsApplier` birlikte güncellenir.
- Tema kapsamı: `SettingsApplier`'ı bağlayan iki kabuk, `DashboardShell` (`/dashboard/*`) ve `AuthShell` (`/login`, `/signup`, `/verify-email`, `/forgot-password`, `/reset-password`), ayrıca girişsiz gizlilik sayfası (`/gizlilik`).
  - Liste `lib/pre-paint-script.ts` içindeki `themedPathPrefixes`'tir; yeni bir kabuk `SettingsApplier` bağlarsa öneki buraya eklenir.
  - `/` ve `/onboarding` yalnız yönlendirir. Temalı kabuktan çıkınca öznitelikler kaldırılır.
- Odak halkası: `button`, `a`, `input`, `select`, `textarea` için global `:focus-visible` 2px `--pri` outline'dır (offset 3px); yerel stil kaldırmaz. `overflow: hidden` halkayı kırpıyorsa halka köke taşınır (ör. Lumi adası).
- Metin seçilebilir kalır; `select-none` yalnız basılı tutma ve sürükleme kontrollerinde kullanılır.
- Kontrast: metin 4.5:1, 24px ve üstü 3:1; iki temada da sağlanır.

## Ekran Kuralları

- Bugün ana günlük akıştır ve kalabalıklaştırılmaz. İçeriği:
  - Tarih ve tempo düz metindir, hap değil (tempo yalnız açık görev varken). Telefonda `h1` yalnız ekran okuyucuya yazılır (selam Lumi adasındadır); ≥1024'te başlık selamdır, yanında "Görev ekle" ve Lumi hapı durur.
  - Cam küre (`ProgressOrb`, yalnız yüzde) imza görseldir ve özgün hâliyle korunur. Kenar ve parlama renkleri modülde sabittir (`--orb-*`); genel cam token'ları küreye uygulanmaz.
  - Üç istatistik: seri ve XP/rank İlerleme'ye, kalan kcal Beslenme'ye gider. Küre ve istatistikler kart değildir, zeminde durur (`TodayHero`, `StatStrip`: ince çizgiyle ayrılmış üç sütun).
  - "Sıradaki" odak kartı: üst satırda "Sıradaki" etiketi ve kalan süre. Odak seçimi: önce şu an süren görev (birden fazlaysa en erken biten), yoksa en yakın gelecek görev (`pickFocusTask`). Süresi geçmiş açık görevler odak olmaz ve "Sonra"da yer almaz; kartın altındaki "Kaçırılanlar · N" hapında toplanır. Hap bir panel açar: satır görevin detayını açar, altta toplu "Yarına taşı" ("Geri al"lı toast). Tekrarlayan görevler toplu taşınmaz (panelde kısa not; yalnız tekrarlı görev kaldıysa düğme gizlenir). Açık görevlerin hepsi kaçırıldıysa kart "Sırada görev yok" ve hapı gösterir.
  - "Dünden kalanlar" ve "Günü kapat" (`CarryEntry`, `CarryoverSheet`, `CloseDaySheet`; saf hesaplar `carryover-model.ts`): görev sütununun başında, yalnız söylenecek bir şey varken duran sakin giriş satırları (20 px köşeli cam kart; solda görev morunda yumuşak ikon, başlık, tek satır özet, sağda ok). Ton yargısızdır: uyarı rengi, "gecikti" sözü ve sayaç rozeti yoktur; özet ne kaldığını adla söyler ("Faturayı öde ve 2 görev daha"). Akşam önce "Günü kapat", sonra kalanlar gelir.
    - Dünden kalanlar: bugünden önceki 7 günün açık, tekrarsız görevleri (tekrarlayan görevin geçmiş örneği birikmez; 7 günden eskisi Plan'da kendi gününde kalır). Başlık hepsi dündense "Dünden kalanlar", değilse "Önceki günlerden kalanlar". Panelde en yakın gün önce; satırda ad (dokununca detay) ve "Dün · 14:00 · Ev" alt satırı, altında üç ikincil düğme: "Bugüne al", "Yarına taşı", "Bırak" (silinir/arşiv). İki ve daha çok görevde altta "Hepsini bugüne al" (birincil) ve "Hepsini yarına taşı" / "Hepsini bırak". Bugüne alınan görevin saati bugün geçmişse sıradaki boş yarım saate dizilir (süre korunur), hemen "Kaçırılanlar"a düşmez; yarına taşımada saat korunur. Her eylem "Geri al"lı toast gösterir ("Görev bugüne alındı", "3 görev bırakıldı"); toplu bırakmanın geri alması hepsini getirir. Liste boşalınca panel kapanır.
    - Günü kapat: 20:00'den sonra, saati gelmiş (kaçırılan ya da süren) tekrarsız açık görev varken ve gün bu cihazda kapatılmadıysa çıkar (`lumimate:day-closed`). Panelde günün kısa özeti (biten görev sayısı ve yanında küçük yatay cam tüp; hiç biten yoksa özet yok), "Yarına taşınacaklar" başlıklı liste ve kare, nötr seçim kutuları (listelerdeki yuvarlak tamamlama dairesiyle karışmasın). Saati gelmiş görevler seçili gelir, akşamın ilerisine planlananlar seçili gelmez. Birincil düğme "Hepsini yarına taşı" / "N görevi yarına taşı", altında metin düğme "Böyle kalsın" (taşımadan kapatır; kalanlar ertesi sabah "Dünden kalanlar"da görünür). Tekrarlayan görev taşınmaz (kısa not). `?close=day` paneli saatten bağımsız açar. Akşam bu giriş varken ya da gün kapatıldıysa "Kaçırılanlar" hapı gizlenir: aynı görevler için iki giriş durmaz.
    - Çevrimdışıyken ya da oturum yenilenmeliyken girişler açılır ama taşıma ve bırakma düğmeleri devre dışıdır, altında "İnternet gerekli" notu durur ("Böyle kalsın" çalışır).
  - Kart başlığına dokununca görev detayı açılır; altta ikincil "Yarına ertele" ("Geri al"lı toast). Tamamlama basılı tutmadır (850 ms); klavyede Enter/Boşluk doğrudan tamamlar. Erken bırakılırsa dolgu yavaşça geri sarar, düğme kısa sarsılır (hareket azaltmada yok), `navigator.vibrate(10)` ve 1,5 sn "Biraz daha basılı tut" yazar. Kaydırma ya da parmak kayması (pointercancel/leave) sessizce vazgeçer.
  - "Sonra": başlık düz metindir (toplam sayıyla), yanında "Tümünü gör". İlk üç açık görev tek kartta ince çizgili satırlardır; satır görev detayını açar. Kalanlar kartın altındaki "N görev daha" satırıyla Gün Akışı'na gider. Görev adı en fazla iki satırdır; kalan süre ("1 sa sonra", "Şimdi") alt satırın sağında durur. Hiç görev yoksa bölüm gösterilmez; görevler bitti ya da kaçırıldıysa boş "Sonra 0" yerine yalnız ortalı "Gün Akışı'nda gör" bağlantısı kalır.
  - Beslenme özeti: günün kalorisi yatay `LiquidTube`'dur (hedef aşılınca gül). Telefonda başlık, kalan kcal ve tüpten oluşan kompakt karttır; ≥768 kartında makro tüpleri ve su da vardır.
  - "Takvimde" (Google Takvim bağlıyken ve gösterilecek etkinlik varken; yoksa hiç çizilmez, iskelet de yok): "Sonra"nın altında, aynı kalıp (başlıkta sayı, sağda "Plan'da gör"). İlk üç satır tek kartta, kalanı "N etkinlik daha" ile Plan'ın bugününe gider. Tüm gün olanlar başta, biten saatli etkinlik düşer, süren etkinliğin sağında dolu mürekkep "Şimdi" hapı (mor değil). Etkinlik "Sıradaki" odağına, küreye, tempoya ve istatistiklere girmez.
  - Doğum günü kartı (yalnız o gün, Europe/Istanbul; solda hafifçe nefes alan 3D hediye kutusu, 48 px) ve ilk görev önerisi.
  - Düzen: <768 tek kolon (küre ve istatistikler, varsa "Günü kapat" / "Dünden kalanlar" girişleri, Sıradaki, Sonra, varsa Takvimde, beslenme satırı). ≥768 iki kolon: solda girişler + Sıradaki + Sonra; sağda küre + istatistikler, beslenme kartı ve Lumi kartı (son sohbet ve Asistan'a bağlantı; sohbet burada yapılmaz).
- Tamamlama hareketi: odak kartında basılı tut (yanlışlıkla tamamlamaya karşı; kısa dokunuşta ipucu), listelerde ve Gün Akışı haritasında tek dokunuşla daire; her tamamlama "Geri al"lı toast gösterir.
- Gün Akışı Bugün ile aynı odak kuralını kullanır (mavi vurgu `pickFocusTask`; geçmiş günde vurgu yok, gelecek günde ilk açık görev). Tarihin yanındaki ‹ › ve dokunmatikte yatay kaydırma günü değiştirir, başka günde "Bugün" hapı görünür. Seçili günün ayı veri katmanından yüklenir (`useDashboardTaskRange`, Plan ile aynı yol); "+" ve "Görev" seçili güne ekler.
  - Görsel: yol, içinden sıvı akan cam tüptür (`FlowTube`): tamamlanan kısım mor sıvı, odak görevine kadar mavi sıvı, kalanı boş cam. <768 dikey yılan (bütün görevler), ≥768 yatay dalga (en fazla 5 görev) ve altında günün görevleri listesi (tek kartta ince çizgili satırlar). Harita zeminde durur, kart değildir.
  - Düğümler cam küredir: tamamlanan dolu (mor), odaktaki yarı dolu ve dalgalı (mavi), sonraki boş cam, günün hedefi amber. Düğüm tamamlar / geri alır. Etiketler kart değil düz yazıdır; etikete dokununca görev detayı açılır. Görev adı haritada ve alttaki listede en fazla iki satırdır (liste kolonu en az 340 px: 1280'de iki kolon). Hedef ve odak etiketinin renkli yazısı zeminde bir adım koyu mürekkep alır (`--warn-text` / `--help-text` ile `--ink` karışımı).
  - İlerleme yatay `LiquidTube`'dur ("x/y görev" ve yüzdeyle); telefonda haritanın üstünde, ≥768'de altta lejantla aynı satırdadır. Lejant düğümlerin küçük karşılıklarıdır.
  - "Görev" düğmesi yalnız ≥1024'te görünür; altında üst bardaki "+" aynı işi görür. "Planı düzenle" her genişlikte vardır (360 px altında yalnız ikon).
  - Boş günde boş bir cam tüp ve boş küre, altında tek satır ve "Görev ekle" durur.
- Plan: ajanda satırının solunda Gün Akışı ızgarasındaki tamamlama dairesi (`TaskCheckButton`) vardır. Hafta panosunda (≥768) görev kartına tıklamak görevi açar; kart gün düğmesinin içinde olduğu için ayrı odak durağı değildir, klavyede aynı görev ajandadan açılır. Mobil hafta şeridinde yatay kaydırma haftayı değiştirir (`use-horizontal-swipe.ts`: yalnız dokunmatik/kalem, `touch-action: pan-y pinch-zoom`).
  - Telefonda (<768) hafta şeridi yedi cam şişedir (`PlanVial`): sıvı seviyesi o günün görev yükü (haftanın en yoğun gününe oranla), dipteki koyu katman tamamlananlardır. Şerit hem gün seçici hem haftanın yük grafiğidir ve zeminde durur. Seçili günün rakamı dolu mürekkeptir; bugün mor yazılır ve sıvısı dalgalanır.
  - Dönemin toplamı ("17 görev · 5 tamamlandı") telefonda dönem satırında yazar; ayrı "Bu hafta" grafiği yoktur. ≥768'de "Bu hafta" özeti aynı şişelerle, kartsız çizilir ve yalnız haftada görev varken görünür.
  - Hafta panosu (≥768) tek kartta ince çizgiyle ayrılmış 7 kolondur; bugünün kolonu hafif lila, seçili günün rakamı dolu mürekkeptir.
  - Ay görünümü: telefonda zeminde serbest ızgaradır ve görevli günün altında küçük bir cam tüp vardır (sıvı genişliği o günün yükü, koyu kısım tamamlananlar). ≥768'de cam kartta ince çizgili ızgaradır; hücrede görev renk noktaları ve görev sayısı yazar.
  - Ajandada başlık, görev sayısı ve ekleme düğmesi zeminde, görev satırları tek karttadır. Satır düzeni kartın genişliğine göre seçilir (kapsayıcı sorgusu, eşik 480 px): dar kartta (telefon, 768'deki sütun, ≥1440 yan sütun) ad satırın tam genişliğinde, altında renk noktası ve "09:00 – 10:00 · İş"; geniş kartta solda saat sütunu ve renk noktası, ad yanında. Takvim etkinliğinin başlığı iki düzende de görev adıyla aynı hizadan başlar. 768–1439'da ajanda geniş sütunu, "Bu hafta" şişeleri dar sütunu alır; boş haftada tek kalan ajanda en çok 640 px'tir.
  - Google Takvim etkinlikleri (salt okunur; `components/dashboard/calendar`, veri `GOOGLE_CALENDAR_INTEGRATION.md` > Plan ve Bugün'de etkinlikler) renk taşımaz: renk ekranda tek anlamlıdır, takvim renkleri kullanılmaz. Görevden ayrım biçimdedir. Ajandada tamamlama dairesinin yerinde `--tint` zeminli 28 px köşeli karo içinde takvim ikonu (`--ink2`, dekoratif), satır iki satırdır (başlık; altında "10:00 – 11:00 · İş", tekrarlıysa önünde `repeat`; alt satır uzunsa iki satıra iner, takvim adı kesilmez), renk noktası yoktur; tüm gün olanlar en üstte, saatliler görevlerle saat sırasıyla (aynı saatte etkinlik önce). Davete yanıt verilmemişse başlık `--ink2`. Hafta panosunda (≥768) çip dolgusuz ve ince `--line` çerçevelidir (görev çipi dolu ve renk çubukludur), saatin önünde küçük takvim ikonu; "+N görev / etkinlik / daha". Hafta şişelerinde ve telefondaki ay ızgarasında etkinlikli günün rakam kutusunun içinde, rakamın altında ortalı 4 px nokta (rakamın renginde; köşedeki halka rakamın yanında derece işareti gibi okunuyordu); ≥768 ay hücresinde dipte "N etkinlik" satırı. Etkinlikler şişe seviyesine, tüpe, dönem toplamına ve "N görev" sayısına girmez; sayıları gün düğmesinin erişilebilir adında söylenir.
  - Etkinliğe dokununca ayrıntı paneli: başlık, mutlak zaman, `glass-tint` bilgi kutusu (Takvim, Konum, Tekrar, Yanıtın), `tint` "Google Takvim'de aç ↗" (yeni sekme) ve altında tek cümle ("Google Takvim'de ya da Lumi'ye söyleyerek değiştirebilirsin"). Düzenleme, silme ve tamamlama yoktur.
  - Bağlantı "yeniden bağlanmalı" ise ajandanın altında `info-circle` ikonlu tek satır sakin not ve "Ayarlar" bağlantısı; bağlı değilken hiçbir ekranda not ya da dürtme yoktur.
- AI günü destekler, dashboard'un yerini almaz: sohbet Asistan sekmesindedir, Bugün'de sohbet yapılmaz (≥768'deki Lumi kartı yalnız son sohbeti gösterir ve Asistan'a götürür).
- Asistan: boş sohbette cam bir kürenin içinde Lumi küresi, altında ortalı karşılama ve hızlı komutlar durur (`AssistantWelcome`). Konuşma başlayınca karşılama akışın ilk balonu olur. Hızlı komut metni yazma alanına dolar, kendiliğinden gönderilmez. Günlük AI hakkı küçük yatay cam tüptür (sıvı = kalan hak; az kalınca uyarı tonu, bitince tüp yerine sıfırlanma saatiyle uyarı).
  - Eylem kartları (`ActionCard`, model `action-model.ts`) Lumi cevabının altındadır, yüzeyi Lumi balonuyla aynı katmandır (cam içinde cam yok). Art arda doğrudan uygulanan eylemler tek kartta ince çizgili satırlardır; onay bekleyen her eylem kendi kartındadır, yumuşak lila yıkama ve ince lila kenar taşır (`.actionHighlight`, karar verilince söner). Solda 28 px durum dairesi (yapıldı yeşil, bekliyor lila, hata gül, kapanmış soluk); dış hizmete giden eylemde (Google Takvim, WhatsApp taslağı) başlığın önünde küçük marka logosu durur (bkz. İkonlar). Düğmeler "Onayla" + "Vazgeç" ya da "Geri al". Eylem kartlı cevapta "Yeniden yanıtla" yoktur.
  - "Bellek güncellendi" kartı da eylem kartıdır (onay istemez, yıkamasız): başlığın altında değişen satırlar bölüm adıyla listelenir: önde renkli işaret (`+` eklendi yeşil, `~` güncellendi lila, `−` silindi gül; ekran okuyucuya sözcükle), "Bölüm · " soluk, eski metin üstü çizili soluk, yeni metin altında düz. Satırlar kırpılmaz. Altta "Geri al" ve "Yönet ›" metin bağlantısı (44 px; Ayarlar > AI > "Lumi'nin belleği" panelini açar).
  - WhatsApp taslak kartı kendi kartındadır (yıkamasız): lila daire içinde `pen-new-square`, üstte lila "Taslak hazır · gönderilmedi" (asla "Yapıldı"), başlık, alıcı satırı, metnin tamamı (`--track` zeminli 14 px köşeli blok, satır sonları korunur, kırpılmaz), uyarılar ve altta birincil "WhatsApp'ta aç ↗" (44 px, düz bağlantı) + metin düğme "Kopyala". Dar telefonda Kopyala alt satıra iner. Bağlantı sunucuya gitmediği için çevrimdışıyken kapanmaz.
  - Web aramasına dayanan cevabın altında "Kaynaklar" kartı vardır (`WebSourceList`): küçük `--ink2` etiket, altında eylem kartıyla aynı yüzey katmanında tek kart (telefonda eylem kartları gibi tam genişlik); satırlar ince çizgiyle ayrılır, her satır en çok iki satıra kesilen sayfa başlığı (13/500 `--ink`) ve alan adıdır (12 `--ink2`), sağda `arrow-right-up` ikonu. Satır en az 48 px'tir, bağlantı yeni sekmede açılır. Arama sürerken yazıyor göstergesi "Web'de arıyor…" der.
  - Lumi cevabı düz metindir; balon yalnız birkaç Markdown kalıbını sade gösterir (`chat-format.ts` `parseMessageBlocks`): madde ve numaralı satırlar asılı girintiyle, `#` başlık kalın, tablo satırları hücreleri " · " ile (ayraç satırı düşer, başlık satırı kalın), kod çiti işaretsiz `--track` blok, satır içi `kod` ve **kalın**. Bağlantı üretilmez.
  - Telefonda yazma alanı ve alt nav tek alt bölgedir: yazma alanının arkasındaki bant (`--bg3`) ekranın altına kadar opaktır, mesajlar yazma alanının üstünde 28 px'te solarak biter; yazma alanı nav'ın 10 px üstündedir. Tablette (640-1023) başlık, sohbet sütunu ve yazma alanı nav'ın ekseninde en çok 600 px'tir. Kısa pencerede (≤500 px; klavye, yatay telefon) sohbet başlığı yapışık kalmaz ve boş sohbetin cam küresi gizlenir. Eski cevapların "Kopyala"sı ≥1024'te fareyle üzerine gelince balonun yanında ikon olarak belirir, yer kaplamaz. Sayaç (son 200 karakter) yazma alanının üstünde küçük haptır.
  - Sohbet geçmişi panelinde arama alanı sabittir, yalnız liste kayar; arama sürerken panel boyu değişmez, temizleme uygulamanın "×" düğmesidir. Silme onayında "Sil" yumuşak gül zeminli haptır.
- Öneriler (Lumi adası, İlerleme içgörüleri) veriyi kendiliğinden değiştirmez. Lumi adasındaki öneri, kullanıcı dokununca çalışan tek bir eylem taşıyabilir: "Yarına taşı" (en düşük öncelikli, sürmeyen açık görev), "Sıradakine git" (sıradaki görevin detayı) ya da "10 dk yürüyüş ekle". Hedef görev düğmede yazar; veriyi değiştiren eylem "Geri al"lı toast gösterir.
- İlerleme seri, rank/XP, son 7 gün ve içgörü verisini task-derived aggregate'ten okur. XP ödülü önceliğe göre 10/20/30'dur; sabit "+10 XP" yazılmaz.
  - Seri ve rank kartsızdır, zeminde durur; kart yalnız "Son 7 gün" ve İçgörüler içindir (ve aşağıdaki haftalık değerlendirme satırı, çünkü panel açan bir düğmedir). 1100 px ve altı tek kolon, üstü iki kolondur.
  - Haftalık değerlendirme (`WeeklyReview.tsx`, `weekly-review.module.css`): seri ve rankın altında tam genişlik cam satır (20 px köşe, en az 68 px): solda lila daire içinde `calendar` (duotone), "Haftalık değerlendirme", altında "Geçen hafta · 9 – 15 Kas", sağda ok. En yeni hafta bu cihazda henüz açılmadıysa başlığın yanında küçük lila "Yeni" hapı (tarayıcıda `lumimate:weekly-review-seen`). Satır paneli açar (`Sheet`, ≥1024'te `lg`):
    - Üstte hafta: aralık (17/600) ve göreli ad ("Geçen hafta", "3 hafta önce"); sağda ‹ › (tint, sınırda `aria-disabled`). En yeni hafta Pazar günü bu haftadır, diğer günler geçen hafta; 12 hafta geriye gidilir.
    - Sayılar tek tint grupta ince çizgili satırlardır: etiket ve değer, oranı olan satırda altında ince yatay cam tüp (sıvı = değer / hedef; hedefi aşan değer ağzına kadar dolmaz), altında " · " ile ayrılan kısa parçalar. Görevler mor (tamamlanan / planlanan; en verimli gün, seri), Kalori yeşil, hedefin türüne göre ters yandaysa amber (ortalama; hedef, hedefe göre konum, "6/7 gün kayıt"), Protein mor, Su mavi, Kilo kapsız (haftalık ortalama, geçen haftaya göre fark). Konum ve kilo farkı hedefe göre renklenir (Beslenme'nin hafta görünümüyle aynı kural); az kayıtla (1-3 gün) konum renklenmez. Beslenme hedefi kurulmamış ve kayıt yoksa beslenme satırları yoktur; "0 gün hedefte" yazılmaz.
    - Gözlemler: Lumi yazdıysa başlık "Lumi'nin gözlemleri" (yanında `stars`), kural tabanlıysa "Gözlemler". Satırlar 15 px düz metin, başında konusunun rengiyle 8 px nokta (görev mor, beslenme yeşil, su mavi, kilo `--ink2`, genel `--ink3`). Lumi yazarken satır iskeleti ve "Lumi haftana bakıyor…"; sayılar bu arada görünür kalır.
    - "Gelecek hafta için": tint yüzeyde tek öneri, solda İçgörüler'deki gibi sıcak tonlu `lightbulb` dairesi.
    - Altta gerekirse tek satır not (`info-circle`, 13 px `--ink2`: "Lumi'ye şu an ulaşılamadı; gözlemler sayılardan çıkarıldı.", hak dolduysa ya da çevrimdışıysa ona göre) ve sağda metin düğme "Yeniden yaz" (Lumi metninde) ya da "Lumi ile yaz" (Lumi'ye ulaşılamadıysa); hak kalmadıysa ya da çevrimdışıysa düğme yok.
    - Dil yargısızdır: "başarısız", suçlama, telafi isteği ve ünlem yok; veri azsa önce bu söylenir.
  - Seri: özgün alev görseli cam bir kandilin üstünde yanar; seri yokken yerinde aynı kaidede sönük bir köz durur (gövdesi soluk lila-gri, dibinde mor kor). Haznedeki sıvı seri / rekor oranıdır. Son 10 gün cam boncuk zinciridir: görev tamamlanan gün dolu, kaçan gün boş cam, bugün ince halkalı; art arda iki dolu günün arasından sıvı akar. Seri görev rengini taşır: hazne, boncuklar, aradaki sıvı, bugünün halkası ve Bugün'deki seri ikonu mordur.
  - XP yatay cam tüptür; sol uçta şimdiki, sağ uçta sıradaki rank yazar.
  - "Son 7 gün" çubukları sıvı dolu cam tüplerdir: bugün ve açık gün dolu mor, diğerleri soluk mor.
- Rank görsel asset kullanmaz; rank adı düz metindir ("Rank N").
- Beslenme (akış ve veri `NUTRITION_PLAN.md`):
  - Kalan kalori halkası içinde sıvı akan cam tüptür (sıvının ucunda beyaz inci), üç makro cam şişedir. Halkanın sıvısı tek renktir: Beslenme'nin yeşili, hedef aşılınca gül. İkisi de kart değildir, zeminde durur (`KcalSummaryCard`). Halkaya dokununca hedefler paneli açılır.
  - Su, dalgalı cam bardaktır (seviye hedefin yüzdesi).
  - "Son 7 gün" ve hafta görünümünün günlük çubukları sıvı dolu cam tüplerdir: seçili gün ya da bugün dolu mor, diğerleri soluk, hedefi aşan gün turuncu; hedef ince kesik çizgidir.
  - Öğünler tek kartta ince çizgili satırlardır; öğün ikonları günün saatine göre renklenir (sabah gül, öğle sarı, ara öğün nane, akşam mor).
  - "Öğün ekle" zeminde dört yuvarlak cam düğmedir (Kamera, Söyle, Yaz, Kayıtlı; "Söyle" gizliyse üç). Kamera sıvı dolu mor küredir, diğerleri kendi renginde yumuşak camdır.
  - Hafta görünümü: günlük ortalama yatay tüptür (tam dolu = günlük hedef); kilo eğilimi, sıvı yüzeyi kiloyu izleyen geniş bir cam teknedir.
  - Paneller: hedeflerde üç makro şişesi ve su bardağı; öğün detayı ve taslakta üç sıvılı makro tüpü (`MacroSplitTube`); kilo kaydırıcısının izi cam tüp; analiz beklerken adım adım dolan cam küre.
  - Yağ sorusu (taslak satırının altında, yalnız belirgin pişirme yağı olan kalemde): solda "Yağ", sağda üç parçalı `SegmentedControl` (Az · Normal · Bol; seçim kalkık nötr yüzey, renk anlamı yok), seçimin farkı altında tek satır ("+15 g yağ · +135 kcal"). Ayrı kart ya da uyarı rengi yoktur.
  - Tarif paneli: yağ kendi bölümündedir; tencerenin kalorisindeki payı amber (yağ) sıvılı ince yatay tüptür. Porsiyon birimi çiplerle seçilir (seçili çip dolu mürekkep). Kaydet formun sonundadır (yapışık değil), sil en altta yıkıcı metin düğmesidir.
- Ayarlar her genişlikte tek kolondur (en fazla 720 px). Ayar grupları 20 px köşeli tek cam karttır; satırlar kartın kenarına uzanır ve ince çizgiyle ayrılır. Profil satırı kartsızdır, altında ince rank tüpü vardır. "Çıkış yap" listenin sonunda küçük ikincil düğmedir (yıkıcı ton yalnız yazıda). AI sekmesinde günlük AI hakkı yatay cam tüptür. AI sekmesinde "AI ve Bellek" ile "AI tercihleri" arasında "Bağlantılar" grubu vardır: Google Takvim satırı (yalnız özellik açıkken), Takvim adresi satırı (her zaman; görevlerin iCalendar beslemesi, `CALENDAR_FEED.md`), Hava durumu satırı (her zaman) ve Ana ekran kısayolları satırı (her zaman; kişisel API anahtarları, `PERSONAL_API.md`). Takvim adresi paneli kısayol panelinin kalıplarını kullanır: yeni adres bir kez gösterilen tint kutudadır (eş aralıklı yazı, Kopyala), "Yeni adres al" ve "Adresi kapat" satır içi onay ister, "Takvimde ne görünür" maddeleri ve açılır "Google Takvim'e nasıl eklenir" adımları altta durur. Bağlantı satırı ikon, ad + durum metni ve sağda eylem düğmesidir (<640'ta düğme metnin altına iner); "yeniden bağlanmalı" durumu `--warn-text` ve uyarı ikonuyla yazılır, yanında ikincil "Bağlantıyı kaldır" metin düğmesi durur. Google Takvim bağlıyken altında "Plan ve Bugün" satırı (`checklist-minimalistic` ikonu, "Takvimler" düğmesi) takvim seçimi panelini açar: liste açılışta Google'dan okunur (iskelet satırlar), satırlar "Günü kapat" panelindeki kare nötr seçim kutularıdır (birincil takvimin altında "Birincil takvim"), en çok 10 seçilir (dolunca seçilmemişler soluk ve kapalı), altta seçim notu ve "Kaydet" (değişiklik yoksa kapalı); kaydedince panel kapanır ve toast çıkar. "Bağla" önce kısa bilgilendirme paneli, "Bağlantıyı kes" onay paneli açar. Hava durumu satırı seçili şehri ("İzmir, Türkiye") ya da "Şehir seçilmedi…" yazar; altında küçük, altı çizili kaynak/lisans bağlantıları ("Tahminler Open-Meteo.com · CC BY 4.0"; vuruş alanı 44 px). "Şehir seç"/"Değiştir" arama panelini açar (büyüteçli alan, sonuçlar tercih seçeneği kalıbında ad + il, ülke; seçili şehir tikli; seçince kaydedip kapanır); ikincil "Kaldır" önce onay paneli açar ("Hava durumu şehri kaldırılsın mı?", Vazgeç + Kaldır; "Bağlantıyı kes" paneliyle aynı kalıp), onaydan sonra toast'ta "Geri al" sunar. Bağlantı kaldıran ya da kesen hiçbir düğme tek dokunuşla yazmaz. Genel sekmesinde Deneyim'den sonra Bildirimler grubu gelir: anahtar satırları etiket + tek satırlık açıklama taşır; saatler `glass-tint` saat çipidir (44 px, değer üstte, saydam yerel saat seçici altta; görev formundaki saat alanıyla aynı yaklaşım); seçilen saat sessiz aralığa düşerse altında `--warn-text` ile kısa uyarı çıkar.
- AI sekmesinin "AI ve Bellek" grubu: günlük AI hakkı, "Lumi belleği kullansın" anahtarı (etiket + tek satırlık açıklama; anahtar sunucu onaylayınca döner, iyimser değil) ve "Lumi'nin belleği" satırı (değer "N not", "Boş" ya da "Kapalı"; ≥768'de altında en çok 6 not çipi ve "+N daha"). Grubun altında tek cümle: Lumi belleğe bir şey eklediğinde sohbette "Bellek güncellendi" kartı çıktığı.
  - "Lumi'nin belleği" paneli (büyük panel): belge bölüm bölüm okunur (bölüm başlığı + altında tint grupta ince çizgili notlar, boş bölüm gösterilmez); üstte not sayısı, "Düzenle" ve "Geçmiş" ikincil düğmeleri. "Düzenle" belgeyi düz metin alanında açar ("## Bölüm" başlıkları, her satır bir not; karakter sayacı 6000 sınırıyla), "Kaydet" / "Vazgeç". "Geçmiş" son 30 sürümü listeler: zaman ve kaynak ("Sohbette Lumi", "Bunu hatırla / unut", "Sen düzenledin", "Tek belgeye taşındı", "Geri alındı", "Geri yüklendi") ayrı satırda, altında en çok 3 değişen satır (+ / ~ / −, her biri en çok iki satıra kırpılır; fazlası "+N değişiklik daha"), en altta "Bu sürüme dön" (şu anki sürümde "Şu anki" etiketi). En altta yıkıcı "Belleği temizle" satır içi onay ister (geçmiş kalır). Bellek kapalıyken panelin başında "Bellek kapalı" notu durur. Eski kayıtlar ilk açılışta belgeye taşınır ve toast söyler.
- Backend'i olmayan kontrol gösterilmez: hesabı sil ve verilerimi indir yok (bellek aç/kapa anahtarı 2026-11-18'de backend'iyle geldi). "Sesle söyle" tarayıcı desteklemiyorsa ya da mikrofon kapalıysa gizlenir.
- Boş, yükleniyor ve hata durumları gerçek veriye göre tasarlanır.

## Onboarding Arayüzü

- Tanışma ve sayfa tanıtımları kart/modal değil, tam ekran katmandır (`components/onboarding`).
  - Üstte geri, ilerleme boncukları ve "Atla"; ortada büyük başlık ve görsel seçici; altta tam genişlik "Devam".
  - Zemin katmanın kendi aurora lekeleridir; üstüne akışın ortam ışığı eklenir (`.lm-ambient`): her tanıtım, tanıttığı sayfanın rengini taşır.
  - Web'de 560 px kolondur. Akış ve veri: `ONBOARDING_IMPLEMENTATION_PLAN.md`.
- Avatar gözleri boşta bakınır ve kırpar; seçilen avatar sevinir, diğeri ona bakar. Fareli cihazda imleci izler. Hareketi azalt açıkken sabittir.
- Çark (doğum günü) ve cetvel (boy, kilo) sürükleme, dokunma ve ok tuşlarıyla çalışır.
- Cam kap + sıvı dili onboarding'de de konuşur:
  - İlerleme: her soru bir cam boncuktur; geçilen ve içinde bulunulan soru sıvıyla dolar.
  - Karşılama ve tanışma sonu: Lumi'nin küresi cam bir kürenin içindedir (Asistan'ın karşılamasıyla aynı kap).
  - Tanıtım sonu ("Her şey hazır"): cam küre sıvıyla dolar, işaret sıvının içinde belirir.
  - Boy: cetvel bir cam tüptür; sıvı, figürün başıyla aynı hizadaki okuma çizgisine kadar dolar. Kilo cetveli aynı camdır (sıvısız).
  - Sıralı düzey soran seçimlerde (hareketlilik, proaktiflik) her satırın solunda düzeyi gösteren küçük bir cam şişe vardır (`ChoiceDef.scale`).
  - Günlük hedefler: Beslenme ekranının kaplarıdır; kalori halkası dolu, makro şişeleri kalori payı kadar dolu, yanında su bardağı.
- Tanışma metni kutlamadan bahsetmez; doğum günü kartı sürprizdir.

## Formlar ve Auth UI

- Auth ekranları `components/auth/AuthShell` kabuğunu kullanır: <1024 telefon düzeni; ≥1024 iki kolon (solda küre, başlık ve üç madde; sağda cam form kartı). Kolonun dibinde sakin bir "Gizlilik politikası" dipnot bağlantısı durur (13 px, `--ink2`, vuruş alanı 44 px); Google OAuth onay ekranı ana sayfanın gizlilik politikasına bağlanmasını ister.
- Gizlilik politikası (`app/gizlilik`, girişsiz, statik): üstte "‹ LumiMate" cam hapı (uygulamaya döner; iOS ana ekran uygulamasında tek geri yolu), zeminde başlık ve kısa giriş, metin en fazla 720 px genişlikte tek cam kartta; bölümler ince çizgiyle ayrılır. `/privacy` buraya kalıcı yönlenir. İçerik koddan doğrulanır; veri akışı değişince sayfa ve tarihi birlikte güncellenir.
- Login ve signup şifre göster/gizle destekler. Kayıtta 3 çizgili şifre gücü ve eşleşme kontrolü vardır.
- E-posta doğrulama 6 kutulu OTP ve 30 sn sonra "Kodu tekrar gönder" kullanır. Altıncı hane girilince kod kendiliğinden doğrulanır; hata gelirse alan seçili kalır (yeniden yazmak için). Kod satırının altında "Gelmediyse spam klasörüne bak." yazar. Şifremi unuttum 3 adımdır (E-posta / Kod / Şifre).
- Verify, forgot ve reset akışları mevcut Supabase Auth akışını korur. Validation mesajları sadedir; raw provider error gösterilmez.
- E2E sözleşmesi: placeholder "E-Posta" ve "Şifre", buton "Giriş Yap".

## Native Mobile Yönü

Web arayüzü Tailwind ve CSS değişkenleriyle yazılır; `apps/mobile` ayrı Expo/React Native uygulamasıdır ve bu tasarım ona taşınmadı.

Uzun vadeli native ihtimali için:

- Business logic component içine gömülmemeli.
- Web'e özel className/Tailwind/DOM kullanımı UI layer'da kalmalı.
- Taşınacak ana değer veri modeli, servisler ve saf domain logic olmalı.
