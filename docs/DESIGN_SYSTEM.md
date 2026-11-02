# Tasarım Sistemi

Bu dosya web uygulamasının (`apps/web`) tasarım sistemini ve UI guardrail'ini özetler. Kaynak koddur: token'lar ve malzeme sınıfları `apps/web/app/globals.css`, primitive'ler `apps/web/components/ui/glass`, kabuk `apps/web/components/layout`, bilgi mimarisi `apps/web/lib/navigation.ts`.

## Redesign Policy

- 2026-10'da kullanıcı açıkça tam yeniden tasarım istedi ve uygulandı: Claude Design "Premium Liquid Glass" prototipi (telefon ve web; repo dışında) bütün web ekranlarına taşındı. Tasarım dili, bilgi mimarisi, kabuk, auth ve onboarding değişti; Supabase şeması, RPC'ler ve API route'ları değişmedi. Karar kaydı `DECISIONS.md` > UX/UI.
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
- Liquid glass: yavaş sürüklenen aurora zemin üstünde buzlu cam yüzeyler.
- Web'de cam kenar çubuğu, mobilde gooey alt navigasyon.

Kaçınılacaklar:

- Generic AI gradient.
- Tanımlı malzeme sınıfları dışında glassmorphism; cam içinde cam.
- Kalabalık widget düzeni.
- Çocukça gamification, robot maskot, emoji.
- Dark-only hacker görünümü.
- Enterprise admin yoğunluğu.

## Token'lar, Tipografi ve İkonlar

- Renk ve malzeme token'ları `globals.css` içinde: açık tema `:root`, koyu tema `html[data-appearance="Karanlık"]`. Gruplar: zemin `--bg1/--bg2/--bg3`; metin `--ink/--ink2`; vurgu `--pri`, `--pri-text`, `--on-pri`, `--pri-mid`; durum `--ok`, `--warn`, `--help`, `--rose` (her biri `-text` ve `-soft` ile); cam `--glass-control`, `--glass-card`, `--glass-border`, `--glass-hi`, `--glass-shadow`; yüzey `--tint`, `--track`, `--light`, `--scrim`, `--switch-edge`; aurora `--blob`; onboarding figürleri `--fig-*`; hareket `--ease-premium`, `--ease-spring`; yoğunluk `--dS`. Değerler prototipten aynen alınmıştır. İstisna: açık temada `--pri-text` (`#4318c4`), `--ok-text` (`#16743f`) ve `--help-text` (`#2459b8`) 4.5:1 kontrast için aynı tonda koyulaştırıldı (gerekçe `globals.css` yorumlarında).
- Tailwind (`tailwind.config.ts`): `lm-*` renkleri (`text-lm-ink`, `bg-lm-pri/12`; opaklık `color-mix` ile), yoğunlukla ölçeklenen boşluklar (`p-d-16` = `calc(16px * var(--dS))`), `shadow-glass`, `shadow-lm-pri`, `ease-premium`, `ease-spring`, `animate-lm-rise|lm-fade|lm-spin`. Eski renk adları (`ink`, `muted`, `primary`, `canvas` vb.) ve `.page-shell`, `.soft-card`, `.dashboard-density` gibi eski sınıflar kaldırıldı.
- Yeni sabit renk yerine token kullanılır. Bilinçli istisna: prototipte iki temada da sabit olan parlama gölgeleri ve birkaç alfa değeri.
- Font Inter; `next/font/google` ile derlemede indirilip kendi barındırılır (CSP `font-src 'self'`), değişken (`opsz`). Arayüz yalnız 400 / 500 / 600 ağırlığını ve `tailwind.config.ts` içindeki punto skalasını (`text-lm-*`: 12, 13, 15, 16 yalnız form alanı, 17, 20, 24, 32, 44, 56) kullanır; `tnum` ve `cv11` açıktır, form alanlarında `tnum` kapalıdır. Açık gerekçe olmadan yeni font eklenmez.
- Tipografi sınıfları `.lm-h1` (title1 32/38), `.lm-h2`, `.lm-sub`, `.lm-cap` (13/500 ink2, cümle düzeni); React karşılıkları `PageTitle`, `SectionCaption`. Keyfi `text-[Npx]`, 650+ ağırlık, ek `tracking-*` ve büyük harfli aralıklı etiket kullanılmaz; harf aralığı punto token'ının içindedir. Başlığın üstüne etiket (eyebrow) konmaz.
- `cn()` (`lib/utils.ts`) tailwind-merge'e punto skalasını tanıtır; tanıtılmazsa `text-lm-body` gibi sınıflar renk sanılıp aynı çağrıdaki renk sınıfını siler. Skalaya adım eklenirse oraya da eklenir.
- Metin sadeliği: aynı bilgi bir ekranda iki biçimde verilmez (ör. hem yüzde hem "x / y"); boş durumda en fazla tek kısa cümle ya da başlık + eylem; satır başına tekrarlanan boş durum yazısı ve açıklama alt başlığı konmaz. Görünür metin kalkınca kontrolün erişilebilir adı korunur.
- İkonlar Solar (Iconify): `components/icons/solar.tsx` (`SolarIcon`). `solar-data.ts` üretilmiş dosyadır, elle düzenlenmez: ikon ya da stil `generate-solar-icons.mjs` listesine eklenir ve script `@iconify-json/solar` paketinin `icons.json` dosyasıyla yeniden çalıştırılır. Stil: Linear varsayılan, Bold Duotone aktif/vurgu, Bold dolu renkli yüzey. İkonlar dekoratiftir (`aria-hidden`); anlamı `aria-label` ya da yanındaki metin taşır.
- Grafikler kütüphanesiz SVG/CSS ile çizilir. `lucide-react`, `recharts` ve `motion` bağımlılıkları kaldırıldı.

## Cam Malzemeleri

- `.glass-control` (`blur(18px) saturate(185%)`): nav hapı, ikon butonlar, segmented, chip, Lumi hapı.
- `.glass-card` (`blur(22px) saturate(170%)`): içerik kartları, kenar çubuğu, paneller.
- `.glass-tint`: cam içindeki iç yüzey; `backdrop-filter` yoktur.
- Cam içinde cam yok: `glass-card` içindeki yüzeyler `tint` varyantını kullanır (`GlassCard material`, `Button`/`IconButton variant`, `Chip`/`SegmentedControl surface`). Camın atasına boştayken `filter` ya da `opacity < 1` verilmez; ikisi de `backdrop-filter`'ı bozar.
- Kırılma: `app/layout.tsx` içindeki ilk boyama betiği tarayıcıyı Chromium olarak pozitif tespit ederse `html.lm-refract` ekler; yalnız o zaman ve yalnız fareli cihazda (`hover: hover` ve `pointer: fine`) `.glass-control` `url(#lmRefract)` SVG filtresini alır (filtre aynı layout'ta gizli SVG'dir).
- Dokunmatik cihaz performansı (`hover: none` ya da `pointer: coarse`): Her animasyon ya da kaydırma karesinde tarayıcı bütün `backdrop-filter` yüzeylerini yeniden bulanıklaştırır; 120 Hz telefonda (8,3 ms kare bütçesi) bu kasmaya yol açıyordu. Bu yüzden dokunmatikte:
  - İçerik camı (`glass-card`, `glass-control`) bulanıksız, yarı saydam dolgudur. Arka plan zaten bulanık aurora olduğu için görünüm aynıdır.
  - Kalıcı sabit kabuk `lm-glass-chrome` ile işaretlenir ve bulanıklık yerine neredeyse opak `--glass-chrome` dolgusu alır; altından kayan yazı sızmaz. Kapsadıkları: üst bar kapsayıcıları (doğrudan çocuk `glass-control`), Lumi adası, alt nav ve Asistan yazma alanı.
  - Geçici katmanlar `lm-glass-live` ile işaretlenir ve gerçek cam kalır, çünkü açıkken arkaları durgundur. Kapsadıkları: `Sheet`, toast ve komut paleti.
  - Yeni bir sabit katman bu iki sınıftan birini almalıdır.
- Dokunmatikte boşta animasyon döngüsü bırakılmaz. Aurora lekeleri durur ve ayrı katman olmaz (`will-change` yok, blur bir kez çizilir). Lumi küresi (`.lm-orb-spin`) dönmez. Bugün küresinin dalgası ve nefesi iki tur, Gün Akışı halkası üç tur oynayıp durur. Onboarding ve auth küresinin satır içi döngüleri `--lm-loop` (tur sayısı) ve `--lm-drift` (aurora sürüklenmesi) değişkenleriyle sınırlanır; dokunmatik medya sorgusu bu değişkenleri verir. Yeni bir `infinite` animasyon dokunmatikte ya sınırlı tur oynar ya da yalnız etkileşim veya yükleme süresince çalışır. Doğrulama: production build'de mobil emülasyonda, bir süre bekledikten sonra boştayken çizilen kare sayısı 0 olmalı (Chromium trace, `Display::DrawAndSwap`).
- Safari kuralı: WebKit'te `backdrop-filter` içindeki `url()` blur'u da düşürür. Bu yüzden taban kurallarda `url()` yoktur ve tespit iOS'taki Chrome/Edge/Firefox'u (WebKit) dışarıda bırakır.
- Zemin `AppBackground`: `--bg1 → --bg2 → --bg3` dikey gradyan ve aurora lekeleri (<768 beş, ≥768 yedi). `fixed`, `z-index: -1`; üstündeki sarmalayıcıların zemini saydam kalır ki cam aurorayı göstersin.
- "Şeffaflığı azalt" açıkken cam düz `--bg2` olur, perde bulanıklığı kalkar. Dolu renkli aktif durumlarda (`--pri` zemin) `glass-control` sınıfı verilmez; aksi halde düz zemin metni okunmaz yapar.

## Primitive'ler

`@/components/ui/glass` uygulamanın tek UI primitive katmanıdır:

- `Button` / `buttonClassName`: birincil 52px (`lm-btn`), ikincil cam hap 44px (`lm-btn2`), metin ve yıkıcı varyant.
- `IconButton` (44px), `Chip` (mobilde 36px, dokunma alanı 44px; ≥1024 44px), `SegmentedControl` (seçim `aria-pressed`), `Switch` (52×32, dokunma alanı 44px; erişilebilir ad zorunlu), `TextField` (56px, 16px yazı, şifre göster/gizle).
- `GlassCard`, `Avatar` / `formatInitials`, `PageTitle`, `SectionCaption`, `AppBackground`.
- `Sheet` (panel), `ToastProvider` / `useToast` (tek genel toast), `lockPageScroll` / `unlockPageScroll`, `useLmReducedMotion`.

Görev panelleri `components/tasks` altındadır: `TaskDetailSheet`, `TaskFormModal`, `TaskForm`, `TaskUndoToast`, `TaskNoticeToast` (iyimser kaydetmenin sunucu hatası: veri katmanının `taskNotice`'ını "Tekrar dene"li toast olarak bir kez gösterir).
- Görev ekleme hızlıdır: başta yalnız ad ve "Ekle" görünür, tarih ve saat altta çip olarak özetlenir, gerisi katlanır "Ayrıntılar"dadır. Addaki "yarın 9'da", "cuma 14:30" gibi ifadeler yerelde ayrıştırılır ve çipe uygulanır; çipe dokununca geri alınır (`components/tasks/quick-add.ts`). Düzenlemede bütün alanlar açıktır.
- Görev detayındaki "Ertele" menüsü: Yarın / Hafta sonu / Gelecek hafta (yarın ya da sonrasına planlı görevde "Ertesi gün" de) ve "Tarih seç"; yalnız görevin tarihinden sonraki seçenekler gösterilir (`lib/features/tasks/postpone.ts`). Bugün'deki tek dokunuşluk "Yarına ertele" / "Yarına taşı" aynı kaydetme yolunu kullanır.

Ekran bileşenleri kendi klasörlerindedir: `components/dashboard/{today,day-flow,plan}`, `components/assistant`, `components/nutrition`, `components/progress`, `components/settings`, `components/auth`, `components/onboarding`, `components/layout`.

Eski `components/ui/{Button,Card,Progress,AuthToast,AssetImage}`, `RobotMascot`, `RankLadder`, `ReportsCharts`, `lib/assets.ts` ve `lib/motion-presets.ts` kaldırıldı.

## Hareket

- Eğriler: ana `--ease-premium` (`cubic-bezier(0.16, 1, 0.3, 1)`), yay `--ease-spring` (`cubic-bezier(0.34, 1.56, 0.64, 1)`).
- Animasyonlar `globals.css` içindeki CSS keyframe'leridir (prototip adlarıyla: `lmRise`, `lmFade`, `lmNavIn` vb.); animasyon kütüphanesi yoktur.
- JS tarafı (sayaçlar, rAF, gooey motoru, zamanlayıcılar) "Hareketi azalt"ı `useLmReducedMotion()` ile okur.
- `html[data-reduce-motion]` ve `prefers-reduced-motion` bütün CSS animasyonlarını 0.01ms'ye, geçişleri 0s'ye indirir. Geçiş 0.01ms olsaydı kalıtılan `visibility` bir kare gecikir ve açılan katmandaki `focus()` başarısız olurdu. Bu modda `transitionend` gelmez; buna bağlı kod yazılmaz.

## Kabuk ve Bilgi Mimarisi

- 5 hedef (`lib/navigation.ts`): Bugün `/dashboard/today`, Plan `/dashboard/plan`, Asistan `/dashboard/companion`, Beslenme `/dashboard/nutrition`, İlerleme `/dashboard/progress`.
- Ayarlar (`/dashboard/settings`) mobilde üst bardaki avatardan, web'de kenar çubuğundaki profil satırından açılır; nav'da aktif hedef olmaz.
- Gün Akışı (`/dashboard/day-flow`) Bugün'ün alt görünümüdür. "Tümünü gör" ile açılır ve nav'da Bugün aktif görünür. Geri kontrolü "‹ Bugün" mobilde üst barda, web'de başlığın üstündedir.
- Mobil kabuk (<1024):
  - Üst bar: solda avatar (Gün Akışı'nda "‹ Bugün"), ortada Lumi adası (Asistan ve Ayarlar'da yok), sağda "+". "+" sayfanın ekleme eylemidir: Bugün, Gün Akışı ve Plan'da görev ekler; sayfa `useShellAddAction` ile kendi eylemini kaydedebilir (Beslenme "Öğün ekle", Plan ve Gün Akışı seçili gün).
  - Alt nav: React Bits GooeyNav uyarlaması. Aktif sekmede ikon ve ad sıvı hap içinde görünür; en fazla 480 px genişlikte ortalanır; çok dar ekranda yalnız ikon kalır.
  - İçerik bar ve nav altından kayar; üstte ve altta solma bandı vardır.
- Web kabuğu (≥1024):
  - Sol cam kenar çubuğu: logo, gooey gezinme, profil satırı ve ayarlar dişlisi. Yapışkandır; pencere 680 px'ten kısaysa normal akışa döner.
  - Sağ üstte "Ara ⌘K" (Apple dışında "Ctrl K"). İçerik en fazla 1200 px.
  - Prototipteki 880 px altı yatay sekme çubuğu yoktur; 1024 altında mobil kabuk kullanılır.
- Lumi adası kural tabanlı önerileri (`buildSuggestions`) bugünün görevlerinden (`todayRangeTasks`) gösterir. Her önerinin uygun hedef varsa tek dokunuşluk eylemi vardır (bkz. Ekran Kuralları). Ada Esc ya da dışarı dokunmayla kapanır. Dar ekranda selam kademeli kısalır, kırpılmış metin gösterilmez.
- Komut paleti ⌘K / Ctrl+K ile her genişlikte açılır; panel ya da onboarding açıkken kısayol çalışmaz.
  - Eylemleri ("Görev ekle", "Öğün ekle", "Klavye kısayolları"), sayfaları ve görevleri arar; combobox + listbox desenidir. ↑/↓, Enter ve Esc document seviyesinde işlenir. Sonuç modeli `command-palette-model.ts`'tedir.
  - Başlık eşleşmesi açıklama/kategori eşleşmesinin önüne geçer; gruplar en iyi eşleşmelerine göre dizilir.
  - Sorgu varken her zaman "+ Görev ekle: “…”" satırı vardır ve görev ekleme panelini o başlıkla açar. Hiçbir başlık eşleşmiyorsa en üsttedir, eşleşen varsa en sondadır.
  - Görev seçimi detayı bulunulan sayfada açar: kabuk kendi `TaskDetailSheet`'ini taşır (`shell-commands.ts`). "Öğün ekle" Beslenme'de değilse oraya gider ve sayfanın kaydettiği "Öğün ekle" eylemini çalıştırır.
- Klavye kısayolları (`shortcuts.ts`, kabuk işler): `N` yeni görev (Plan ve Gün Akışı'nda seçili güne), `G` ardından `T/P/A/B/İ` sayfa geçişi (Türkçe klavyede `ı` da İlerleme), `?` kısayol listesi.
  - Odak yazı alanında (input, textarea, select, contenteditable) ya da panel, palet veya onboarding açıkken çalışmaz; Ctrl, ⌘ ve Alt ile basılanlar yok sayılır.
  - Tek tuş kısayolları liste panelindeki anahtarla kapatılabilir (WCAG 2.1.4); tercih tarayıcıda `lumimate:shortcuts` anahtarındadır. ⌘K / Ctrl+K her zaman çalışır.
- Onboarding katmanı açıkken mobil bar ve nav gizlenir, kenar çubuğu etkisiz olur, toast 24 px'e iner, ⌘K kapanır.
- Sayfa sözleşmesi: her sayfa tek `<main>` render eder, dış boşluk ve genişlik vermez; bunları kabuk verir (`--lm-gutter`, `--lm-top-chrome`, `--lm-bottom-chrome`). İçerik `isolation: isolate` katmanındadır; kabuğun üstünde görünmesi gereken katmanlar body'ye portal edilir.

## Responsive Sözleşmesi

- Breakpoint'ler:
  - 1024 (`lg`) kabuğu değiştirir: altında telefon düzeni (prototip P2), üstünde web düzeni (P3).
  - 768 (`md`) sayfa içi tablet ve iki kolon düzenlerini açar.
  - `xl` / `2xl` kullanılmaz. 320–389 px dar ekran ince ayarları ekranların CSS modüllerindedir.
- Kabuk payları:
  - Yan boşluk 16 px (<640), 24 px (≥640).
  - Mobilde üst 76 px ve alt 132 px, ikisine de `env(safe-area-inset-*)` eklenir.
  - ≥1024 çerçeve en fazla 1520 px ve 20 px dolgulu, içerik en fazla 1200 px.
- Safe area: `viewport-fit=cover`. Bar, nav, solma bantları, panel, toast, auth ve onboarding üst/alt güvenli alan payını kendisi alır. Yatay ekranda sol/sağ pay henüz alınmıyor (bilinen risk, `CURRENT_STATUS.md`).
- <1024'te `html` scroll-padding'i kabuk paylarıyla aynıdır; klavye odağı sabit bar ve nav altında kalmaz.
- Taşma: kabuk `overflow-x: clip` kullanır; taşma kaynağında düzeltilir (`minmax(0,1fr)`, `min-w-0`, kullanıcı metninde `[overflow-wrap:anywhere]`).
- Dokunma hedefi ≥44 px. Görsel küçük kalacaksa vuruş alanı pseudo-element ya da negatif margin ile büyütülür (chip, switch, segmented, panel tutamacı).
- Form alanları 16px'tir (`TextField`); <1024 ya da `pointer: coarse` iken panel (`role="dialog"`) içindeki bütün alanlar da 16px'e zorlanır (iOS odak zoom'u).
- Viewport yüksekliğinden türeyen ölçülerde `dvh`/`svh`, kısa ekranlarda `max-height` sorguları kullanılır.
- z sırası:
  - aurora −1 < alt solma bandı 15 < üst solma bandı 34 < üst bar 35 < Lumi adası 40 < alt nav 50
  - < panel perdesi 60 < panel 61 < palet perdesi 62 < palet 63 < onboarding katmanı 66 < toast 80
  - Sayfaların kendi z-index'leri içerik katmanında izoledir.
- Panel (`Sheet`):
  - <1024 alttan cam paneldir: en fazla 560 px, perdeli. Tutamacın vuruş alanı 44 px; aşağı sürükleyince kapanır.
  - ≥1024 ortalı diyalogdur: 520 px, `size="lg"` ile 640 px.
  - body'ye portal edilir; `role="dialog"` ve `aria-modal` taşır, odağı içinde tutar. Açık toast'ın düğmeleri Tab tuzağına panelden sonra gelen ikinci bölge olarak katılır (`focus-trap.ts`); panel açıkken çıkan "Geri al" klavyeyle de erişilebilir. Aynı kural `useOverlayLayer` ve onboarding katmanı için de geçerlidir. Esc yalnız en üstteki paneli kapatır.
  - Kapanış geçişinde `inert` olur. Odak açan öğeye döner; o öğe DOM'dan kalktıysa `returnFocusFallbackRef`'e, o da yoksa `<main>`'e gider.
- Kaydırma kilidi `lockPageScroll`: yığına duyarlıdır; kilit `body`'ye verilir, kaydırma çubuğu genişliği telafi edilir. `html`'e kilit verilmez, verilirse yapışkan kenar çubuğu ekrandan çıkar.
- Toast (tek, `useToast`):
  - <1024 alt nav'ın üstünde ortalı durur (98 px + safe-area; nav olmayan auth/onboarding'de 24 px); panel açıkken ekranın tepesine çıkar.
  - ≥1024 sağ altta, kapat butonuyla durur.
  - En fazla bir düğme taşır: "Geri al" (`onUndo`) ya da "Tekrar dene" (`onRetry`). Düğmeli toast 10 sn, düğmesiz 5 sn, kısa onay (`short`, ör. "Görev geri yüklendi") 3 sn görünür; üzerine gelince ya da odaktayken süre durur. Canlı bölge düğmeyi ve ne yaptığını da duyurur (`toast-model.ts`).
  - Türler: `done`, `delete`, `calendar`, `info` ve `error` (gül renkli uyarı ikonu). Görev yazması başarısız olunca hata gizlenmez: `kind: "error"`, metin `taskFailureToastText(...)` (`lib/features/tasks/feedback.ts`; ör. "Görev tamamlanamadı", çevrimdışıyken "Bağlantı yok · …") ve "Tekrar dene". Bugün, Gün Akışı, Plan, görev detayı ve Lumi eylemleri aynı metni kullanır.
- Doğrulama: `tests/e2e/responsive.spec.ts`, 12 route (5 auth + 7 dashboard) × 11 viewport (320–1920) için yatay taşmayı ve viewport dışında kırpılan metin/kontrolleri assert eder.
  - `/`, `/onboarding` ve İlerleme'ye yönlenen eski route'lar yalnız yönlendirdiği için matriste yoktur.
  - Varsayılan `test:e2e`'de skip edilir; `RESPONSIVE_E2E=1` ile açılır (dashboard route'ları `E2E_USER_*` ister).
  - Filtreler `RESPONSIVE_ROUTES` / `RESPONSIVE_VIEWPORTS`. `RESPONSIVE_OUTPUT_DIR` ekran görüntüsü ve ölçüm JSON'u yazar; `RESPONSIVE_AUTH_STATE` oturum dosyasını yeniden kullanır (repo dışında tutulur).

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
- İlk kare: `app/layout.tsx` ilk boyama betiği aynı ayarları (kayıtlı tercih yokken Sistem dahil) temalı route'larda boyamadan önce yazar. `theme-color`'u da uygulamanın geçerli temasına göre ekler ve günceller. Betik ve `SettingsApplier` birlikte güncellenir.
- Tema kapsamı: `SettingsApplier`'ı bağlayan iki kabuk, `DashboardShell` (`/dashboard/*`) ve `AuthShell` (`/login`, `/signup`, `/verify-email`, `/forgot-password`, `/reset-password`).
  - Liste `layout.tsx` içindeki `themedPathPrefixes`'tir; yeni bir kabuk `SettingsApplier` bağlarsa öneki buraya eklenir.
  - `/` ve `/onboarding` yalnız yönlendirir. Temalı kabuktan çıkınca öznitelikler kaldırılır.
- Odak halkası: `button`, `a`, `input`, `select`, `textarea` için global `:focus-visible` 2px `--pri` outline'dır (offset 3px); yerel stil kaldırmaz. `overflow: hidden` halkayı kırpıyorsa halka köke taşınır (ör. Lumi adası).
- Metin seçilebilir kalır; `select-none` yalnız basılı tutma ve sürükleme kontrollerinde kullanılır.
- Kontrast: metin 4.5:1, 24px ve üstü 3:1; iki temada da sağlanır.

## Ekran Kuralları

- Bugün ana günlük akıştır ve kalabalıklaştırılmaz. İçeriği:
  - Tarih hapı (tempo hapı yalnız açık görev varken), ilerleme küresi (yalnız yüzde).
  - Üç istatistik: seri ve XP/rank İlerleme'ye, kalan kcal Beslenme'ye gider.
  - "Sıradaki" odak kartı: önce şu an süren görev (birden fazlaysa en erken biten), yoksa en yakın gelecek görev (`pickFocusTask`). Süresi geçmiş açık görevler odak olmaz ve "Sonra"da yer almaz; kartın altındaki "Kaçırılanlar · N" hapında toplanır. Hap bir panel açar: satır görevin detayını açar, altta toplu "Yarına taşı" ("Geri al"lı toast). Açık görevlerin hepsi kaçırıldıysa kart "Sırada görev yok" ve hapı gösterir.
  - Kart başlığına dokununca görev detayı açılır; altta ikincil "Yarına ertele" ("Geri al"lı toast). Tamamlama basılı tutmadır (850 ms); klavyede Enter/Boşluk doğrudan tamamlar. Erken bırakılırsa dolgu yavaşça geri sarar, düğme kısa sarsılır (hareket azaltmada yok), `navigator.vibrate(10)` ve 1,5 sn "Biraz daha basılı tut" yazar. Kaydırma ya da parmak kayması (pointercancel/leave) sessizce vazgeçer.
  - "Sonra" destesi ve "Tümünü gör".
  - Beslenme özeti.
  - Doğum günü kartı (yalnız o gün, Europe/Istanbul) ve ilk görev önerisi.
- Tamamlama hareketi: odak kartında basılı tut (yanlışlıkla tamamlamaya karşı; kısa dokunuşta ipucu), listelerde ve Gün Akışı haritasında tek dokunuşla daire; her tamamlama "Geri al"lı toast gösterir.
- Gün Akışı Bugün ile aynı odak kuralını kullanır (mavi vurgu `pickFocusTask`; geçmiş günde vurgu yok, gelecek günde ilk açık görev). Tarihin yanındaki ‹ › ve dokunmatikte yatay kaydırma günü değiştirir, başka günde "Bugün" hapı görünür. Seçili günün ayı veri katmanından yüklenir (`useDashboardTaskRange`, Plan ile aynı yol); "+" ve "Görev" seçili güne ekler.
- Plan: ajanda satırının solunda Gün Akışı ızgarasındaki tamamlama dairesi (`TaskCheckButton`) vardır. Hafta panosunda (≥768) görev kartına tıklamak görevi açar; kart gün düğmesinin içinde olduğu için ayrı odak durağı değildir, klavyede aynı görev ajandadan açılır. Mobil hafta şeridinde yatay kaydırma haftayı değiştirir (`use-horizontal-swipe.ts`: yalnız dokunmatik/kalem, `touch-action: pan-y pinch-zoom`).
- AI günü destekler, dashboard'un yerini almaz: sohbet Asistan sekmesindedir, Bugün'de sohbet kartı yoktur.
- Öneriler (Lumi adası, İlerleme içgörüleri) veriyi kendiliğinden değiştirmez. Lumi adasındaki öneri, kullanıcı dokununca çalışan tek bir eylem taşıyabilir: "Yarına taşı" (en düşük öncelikli, sürmeyen açık görev), "Sıradakine git" (sıradaki görevin detayı) ya da "10 dk yürüyüş ekle". Hedef görev düğmede yazar; veriyi değiştiren eylem "Geri al"lı toast gösterir.
- İlerleme seri, rank/XP, son 7 gün ve içgörü verisini task-derived aggregate'ten okur. XP ödülü önceliğe göre 10/20/30'dur; sabit "+10 XP" yazılmaz.
- Rank görsel asset kullanmaz (CSS rozet, "Rank N").
- Backend'i olmayan kontrol gösterilmez: bellek aç/kapa anahtarı, hesabı sil ve verilerimi indir yok. "Sesle söyle" tarayıcı desteklemiyorsa ya da mikrofon kapalıysa gizlenir.
- Boş, yükleniyor ve hata durumları gerçek veriye göre tasarlanır.

## Onboarding Arayüzü

- Tanışma ve sayfa tanıtımları kart/modal değil, tam ekran katmandır (`components/onboarding`).
  - Üstte geri, ilerleme segmentleri ve "Atla"; ortada büyük başlık ve görsel seçici; altta tam genişlik "Devam".
  - Web'de 560 px kolondur. Akış ve veri: `ONBOARDING_IMPLEMENTATION_PLAN.md`.
- Avatar gözleri boşta bakınır ve kırpar; seçilen avatar sevinir, diğeri ona bakar. Fareli cihazda imleci izler. Hareketi azalt açıkken sabittir.
- Çark (doğum günü) ve cetvel (boy, kilo) sürükleme, dokunma ve ok tuşlarıyla çalışır.
- Tanışma metni kutlamadan bahsetmez; doğum günü kartı sürprizdir.

## Formlar ve Auth UI

- Auth ekranları `components/auth/AuthShell` kabuğunu kullanır: <1024 telefon düzeni; ≥1024 iki kolon (solda küre, başlık ve üç madde; sağda cam form kartı).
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
