// PWA ikonlarını, açılış introsunun logosunu ve uygulama içi raster logoları apps/web/public/assets/logo-icon.svg
// kaynağından, ana ekran kısayolu ikonlarını uygulamanın Solar ikon verisinden (apps/web/components/icons/solar-data.ts),
// bildirim rozetini apps/web/public/assets/notification-badge.svg kaynağından üretir.
// Çalıştırma: node scripts/generate-pwa-icons.mjs (Node'un TypeScript tip silmesiyle .ts veri dosyası doğrudan okunur)
// sharp, Next'in optional dependency'si olarak node_modules'ta bulunur; ayrı bağımlılık eklenmez.
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { solarIconData } from "../apps/web/components/icons/solar-data.ts";

let sharp;

try {
  ({ default: sharp } = await import("sharp"));
} catch (error) {
  console.error("sharp yüklenemedi. Önce kökte `npm ci` çalıştırın (Next ile birlikte kurulur).");
  console.error(error);
  process.exit(1);
}

const source = fileURLToPath(new URL("../apps/web/public/assets/logo-icon.svg", import.meta.url));
const outputDir = fileURLToPath(new URL("../apps/web/public/icons/", import.meta.url));
// Açılış introsunun logosu (globals.css .lm-launch, lib/pre-paint-script.ts): servis worker ön önbelleğindeki public dosya.
const launchLogoFile = fileURLToPath(new URL("../apps/web/public/assets/launch-logo.webp", import.meta.url));
// Statik import edilen raster logolar (içerik hash'li URL): kenar sidebar/auth, favicon.
const componentIconDir = fileURLToPath(new URL("../apps/web/components/icons/", import.meta.url));

// globals.css --color-lilac (243 237 255): opak ikonların düz marka arka planı.
const BRAND_BACKGROUND = "#f3edff";
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
// Maskable güvenli alanı: merkezde, ikon genişliğinin %80'i çapında daire.
const MASKABLE_SAFE_RADIUS = 0.4;
// Yarı saydam parlama piksellerini logo sınırı saymamak için alpha eşiği.
const ALPHA_THRESHOLD = 24;
const MASKABLE_SIZE = 1024;

const ICONS = [
  { file: "icon-192.png", size: 192, fit: "box", scale: 0.9, background: TRANSPARENT },
  { file: "icon-512.png", size: 512, fit: "box", scale: 0.9, background: TRANSPARENT },
  // %2 pay: logonun en uzak pikseli güvenli dairenin içinde kalır. 1024 px: Android'in açılış ekranı (WebAPK) maskable
  // ikonu ~128 dp'lik ideal boyuttan büyük en küçük dosyadan seçer ve 240 dp'lik adaptive ikon alanına çizer; 512'lik
  // dosya DPR 3'te büyütülüyordu. Yanına daha küçük bir maskable eklenmez (yine o seçilirdi).
  {
    file: `maskable-${MASKABLE_SIZE}.png`,
    size: MASKABLE_SIZE,
    fit: "circle",
    scale: MASKABLE_SAFE_RADIUS * 0.98,
    background: BRAND_BACKGROUND,
  },
  // iOS köşeleri kendisi yuvarlar ve saydam alanı siyaha boyar; arka plan opak olmalı.
  { file: "apple-touch-icon.png", size: 180, fit: "box", scale: 0.74, background: BRAND_BACKGROUND },
];

// Logonun gerçek pikselleri: SVG'deki gömülü görsellerden, yeniden örneklemesiz (aşağıda readEmbeddedLogo). Her ikon bu
// kaynaktan tek adımda, lanczos3 ile hedef boyuta getirilir. (Önceden SVG 2048 px'e rasterize edilip oradan
// küçültülüyordu: librsvg gömülü görseli önce çift doğrusal büyüttüğü için her ikon iki örneklemeden geçip yumuşuyordu.)
const logo = await readEmbeddedLogo(await readFile(source, "utf8"));
const { sx, sy } = logo;

await mkdir(outputDir, { recursive: true });

for (const icon of ICONS) {
  // Ölçek, SVG birimi başına çıktı pikseli. Logo kutusu ve yarıçapı SVG birimindedir (gömülü görselin pikselleri SVG'de
  // tam kare değildir: sx ≠ sy).
  const unitsToPx = icon.fit === "circle"
    ? (icon.size * icon.scale) / logo.radius
    : (icon.size * icon.scale) / Math.max(logo.box.width * sx, logo.box.height * sy);
  const crop = logo.crop;
  const width = Math.round(crop.width * sx * unitsToPx);
  const height = Math.round(crop.height * sy * unitsToPx);
  const resized = await sharp(logo.rgba, { raw: logo.raw })
    .extract(crop)
    .resize(width, height, { kernel: "lanczos3" })
    .png()
    .toBuffer();
  // Logo kutusunun (eşik üstü pikseller) merkezi ikonun merkezine gelir; kırpma payı bu hesabı kaydırmaz.
  const anchorX = (logo.center.x - crop.left) * (width / crop.width);
  const anchorY = (logo.center.y - crop.top) * (height / crop.height);

  const composed = await sharp({
    create: { width: icon.size, height: icon.size, channels: 4, background: icon.background },
  })
    .composite([
      {
        input: resized,
        left: Math.round(icon.size / 2 - anchorX),
        top: Math.round(icon.size / 2 - anchorY),
      },
    ])
    .png()
    .toBuffer();
  const output = icon.background === TRANSPARENT ? sharp(composed) : sharp(composed).removeAlpha();

  await output
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(`${outputDir}${icon.file}`);

  console.log(
    `${icon.file} ${icon.size}x${icon.size} (logo ${Math.round(logo.box.width * sx * unitsToPx)}x${Math.round(logo.box.height * sy * unitsToPx)})`,
  );
}

// Açılış introsunun logosu: maskable ikonun zeminsiz ikizi. Kare tuval, logo maskable'daki oran ve konumda; CSS bu
// kareyi maskable tuvalinin ekrandaki boyuyla çizer (globals.css .lm-launch, --lm-launch-canvas), böylece introdaki ilk
// kare sistem açılış ekranıyla örtüşür. Tuval, logonun kaynak pikselleri 1:1 kalacak boyda seçilir (yeniden örnekleme
// yok, ~DPR 3,7'ye kadar keskin); saydam alan WebP'de birkaç KB tutar.
{
  const maskable = ICONS.find((icon) => icon.fit === "circle");
  const unitsToPx = (maskable.size * maskable.scale) / logo.radius;
  const size = 2 * Math.round(maskable.size / (unitsToPx * sx) / 2);
  const crop = logo.crop;
  const cropped = await sharp(logo.rgba, { raw: logo.raw }).extract(crop).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: TRANSPARENT } })
    .composite([
      {
        input: cropped,
        left: Math.round(size / 2 - (logo.center.x - crop.left)),
        top: Math.round(size / 2 - (logo.center.y - crop.top)),
      },
    ])
    .webp({ quality: 90, alphaQuality: 100, smartSubsample: true, effort: 6 })
    .toFile(launchLogoFile);

  console.log(`launch-logo.webp ${size}x${size} (logo ${logo.box.width}x${logo.box.height}, 1:1)`);
}

// Uygulama içi logolar SVG'nin tamamını (kırpmadan) saydam kare içinde gösterir: 1024 px master, lanczos3.
const RASTER_LOGOS = [
  // Sidebar ve auth: 3x'e kadar keskin.
  { file: "logo-icon-128.webp", size: 128, format: (image) => image.webp({ quality: 90, alphaQuality: 100 }) },
  // Favicon (app/layout.tsx).
  { file: "logo-icon-48.png", size: 48, format: (image) => image.png({ compressionLevel: 9, adaptiveFiltering: true }) },
];
const rasterMaster = await sharp(source, { density: 1200 })
  .resize(1024, 1024, { fit: "contain", background: TRANSPARENT })
  .png()
  .toBuffer();

for (const logo of RASTER_LOGOS) {
  await logo
    .format(sharp(rasterMaster).resize(logo.size, logo.size, { kernel: "lanczos3" }))
    .toFile(`${componentIconDir}${logo.file}`);

  console.log(`${logo.file} ${logo.size}x${logo.size}`);
}

// Ana ekran kısayolu ikonları (manifest shortcuts): Solar Bold Duotone glif (uygulamadaki aktif ikon stili), lila marka
// zemininde birincil mor gradyanla (globals.css --pri-mid → --pri-text). Android kısayolda SVG kabul etmez: 96 ve 192 px
// PNG. İki varyant: maskable tam kare zemin, glif güvenli dairenin içinde (başlatıcı kendi şekliyle kırpar); any saydam
// köşeli lila daire (maskable desteklemeyen yüzeyler için).
const SHORTCUT_ICONS = [
  { name: "task", glyph: "pen-new-square" },
  { name: "meal", glyph: "chef-hat-minimalistic" },
  { name: "meal-photo", glyph: "camera" },
];
const SHORTCUT_SIZES = [96, 192];
const GLYPH_GRADIENT = ["#8670ff", "#4318c4"];
// Glifin 24 birimlik kutusunun ikon kenarına oranı. Maskable: en geniş glifin (pen-new-square, 1–23) köşesi merkezden
// ≈ %38, güvenli daire %40.
const SHORTCUT_GLYPH_SCALE = { any: 0.6, maskable: 0.58 };
// SVG 4 kat çözünürlükte çizilip lanczos3 ile küçültülür (ince çizgiler keskin kalsın).
const SHORTCUT_SUPERSAMPLE = 4;

function shortcutSvg(glyph, size, variant) {
  const body = solarIconData[glyph]?.duotone;
  if (!body) throw new Error(`Solar verisinde ${glyph} (duotone) yok: components/icons/generate-solar-icons.mjs listesine ekleyin.`);
  const box = size * SHORTCUT_GLYPH_SCALE[variant];
  const offset = (size - box) / 2;
  const background =
    variant === "maskable"
      ? `<rect width="${size}" height="${size}" fill="${BRAND_BACKGROUND}"/>`
      : `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="${BRAND_BACKGROUND}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22"><stop offset="0" stop-color="${GLYPH_GRADIENT[0]}"/><stop offset="1" stop-color="${GLYPH_GRADIENT[1]}"/></linearGradient></defs>
${background}
<svg x="${offset}" y="${offset}" width="${box}" height="${box}" viewBox="0 0 24 24">${body.replaceAll("currentColor", "url(#g)")}</svg>
</svg>`;
}

for (const shortcut of SHORTCUT_ICONS) {
  for (const size of SHORTCUT_SIZES) {
    for (const variant of ["any", "maskable"]) {
      const file = `shortcut-${shortcut.name}${variant === "maskable" ? "-maskable" : ""}-${size}.png`;
      const image = sharp(Buffer.from(shortcutSvg(shortcut.glyph, size, variant)), { density: 72 * SHORTCUT_SUPERSAMPLE })
        .resize(size, size, { kernel: "lanczos3" });
      await (variant === "maskable" ? image.removeAlpha() : image)
        .png({ compressionLevel: 9, adaptiveFiltering: true })
        .toFile(`${outputDir}${file}`);

      console.log(`${file} ${size}x${size}`);
    }
  }
}

// Android bildirim rozeti (service worker `badge`): logonun tek renk beyaz silueti, saydam zemin. Sistem yalnız alfa
// kanalını kullanır ve durum çubuğunda 24 dp'de gösterir; 96 px (4x). Kaynak elle çizilmiş SVG'dir (logo-icon.svg
// raster gömdüğü için siluet ondan türetilemez): apps/web/public/assets/notification-badge.svg.
const BADGE_SOURCE = fileURLToPath(new URL("../apps/web/public/assets/notification-badge.svg", import.meta.url));
const BADGE_SIZE = 96;
await sharp(BADGE_SOURCE, { density: 72 * SHORTCUT_SUPERSAMPLE })
  .resize(BADGE_SIZE, BADGE_SIZE, { kernel: "lanczos3" })
  .png({ compressionLevel: 9, adaptiveFiltering: true })
  .toFile(`${outputDir}badge-${BADGE_SIZE}.png`);
console.log(`badge-${BADGE_SIZE}.png ${BADGE_SIZE}x${BADGE_SIZE}`);

/**
 * logo-icon.svg vektör değildir: 435×580 px'lik iki gömülü PNG taşır. Biri renkli görsel, diğeri <mask> içindeki
 * gri tonlu parlaklık maskesi (beyaz = görünür); ikisi aynı matrix(sx 0 0 sy tx ty) ile yerleşir ve clipPath ile kırpılır.
 * Görünen logo = renkli görselin RGB'si + maskenin gri değeri alfa. Dönen değer: RGBA ham pikseller, piksel başına SVG
 * birimi (sx, sy), alfa eşiğini geçen piksellerin kutusu (box) ve merkezi (center, kaynak px), en uzak görünür pikselin
 * merkeze uzaklığı (radius, SVG birimi) ve ölçeklemede kenar yumuşatma piksellerini de alan kırpma (crop: alfa > 0).
 */
async function readEmbeddedLogo(svg) {
  const images = [...svg.matchAll(/<image\b[^>]*?href="data:image\/png;base64,([A-Za-z0-9+/=]+)"/g)].map((match) =>
    Buffer.from(match[1], "base64"),
  );
  const matrices = [...svg.matchAll(/transform="matrix\(([^)]+)\)"/g)].map((match) =>
    match[1].split(/[\s,]+/).filter(Boolean).map(Number),
  );
  const clip = svg.match(/<clipPath\b[^>]*>\s*<path d="([^"]+)"/);
  const structureError = (reason) =>
    new Error(`logo-icon.svg yapısı beklenenden farklı (${reason}); scripts/generate-pwa-icons.mjs readEmbeddedLogo'yu güncelleyin.`);
  if (images.length !== 2) throw structureError(`${images.length} gömülü PNG`);
  if (matrices.length !== 2 || matrices[0].join() !== matrices[1].join()) throw structureError("görsel dönüşümleri");
  const [a, b, c, d, tx, ty] = matrices[0];
  if (b !== 0 || c !== 0 || !(a > 0) || !(d > 0)) throw structureError("dönüşüm yalnız ölçek + öteleme olmalı");
  if (!clip) throw structureError("clipPath yok");

  // SVG sırası: önce <defs><mask> içindeki parlaklık görseli, sonra çizilen renkli görsel.
  const [maskPng, colorPng] = images;
  const maskMeta = await sharp(maskPng).metadata();
  const colorMeta = await sharp(colorPng).metadata();
  if (maskMeta.channels !== 1) throw structureError("maske tek kanallı (gri) değil");
  if (maskMeta.width !== colorMeta.width || maskMeta.height !== colorMeta.height) throw structureError("görsel boyutları");

  // Kanallar elle birleştirilir (sharp joinChannel gri bandı sRGB çıktısında alfa olarak tutmadı).
  const color = await sharp(colorPng).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const mask = await sharp(maskPng).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  const { width, height } = color.info;
  const channels = 4;
  if (color.info.channels !== 3 || mask.info.channels !== 1) throw structureError("kanal sayıları");
  const rgba = Buffer.alloc(width * height * channels);
  for (let index = 0; index < width * height; index += 1) {
    rgba[index * 4] = color.data[index * 3];
    rgba[index * 4 + 1] = color.data[index * 3 + 1];
    rgba[index * 4 + 2] = color.data[index * 3 + 2];
    rgba[index * 4 + 3] = mask.data[index];
  }
  const alphaAt = (x, y) => rgba[(y * width + x) * channels + 3];

  const box = { left: width, top: height, right: -1, bottom: -1 };
  const visible = { left: width, top: height, right: -1, bottom: -1 };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = alphaAt(x, y);
      if (alpha === 0) continue;
      grow(visible, x, y);
      if (alpha > ALPHA_THRESHOLD) grow(box, x, y);
    }
  }
  if (box.right < 0) throw structureError("maske boş");

  // clipPath dikdörtgeni (SVG birimi) kaynak piksele çevrilir; görünen hiçbir piksel kırpmanın dışında kalmamalı
  // (öyleyse kırpma burada da uygulanmalıydı).
  const clipNumbers = clip[1].match(/-?\d+(?:\.\d+)?/g).map(Number);
  const clipXs = clipNumbers.filter((_, index) => index % 2 === 0);
  const clipYs = clipNumbers.filter((_, index) => index % 2 === 1);
  const clipLeft = (Math.min(...clipXs) - tx) / a;
  const clipRight = (Math.max(...clipXs) - tx) / a;
  const clipTop = (Math.min(...clipYs) - ty) / d;
  const clipBottom = (Math.max(...clipYs) - ty) / d;
  // Bir piksellik pay: kenar yumuşatma pikseli sınıra değebilir.
  if (visible.left + 1 < clipLeft || visible.right > clipRight || visible.top + 1 < clipTop || visible.bottom > clipBottom) {
    throw structureError("logo clipPath ile kırpılıyor");
  }

  const center = { x: (box.left + box.right + 1) / 2, y: (box.top + box.bottom + 1) / 2 };
  let maxDistanceSquared = 0;
  for (let y = box.top; y <= box.bottom; y += 1) {
    for (let x = box.left; x <= box.right; x += 1) {
      if (alphaAt(x, y) > ALPHA_THRESHOLD) {
        const dx = (x + 0.5 - center.x) * a;
        const dy = (y + 0.5 - center.y) * d;
        maxDistanceSquared = Math.max(maxDistanceSquared, dx * dx + dy * dy);
      }
    }
  }

  return {
    rgba,
    raw: { width, height, channels },
    sx: a,
    sy: d,
    box: { left: box.left, top: box.top, width: box.right - box.left + 1, height: box.bottom - box.top + 1 },
    crop: {
      left: visible.left,
      top: visible.top,
      width: visible.right - visible.left + 1,
      height: visible.bottom - visible.top + 1,
    },
    center,
    radius: Math.sqrt(maxDistanceSquared),
  };
}

function grow(rect, x, y) {
  if (x < rect.left) rect.left = x;
  if (x > rect.right) rect.right = x;
  if (y < rect.top) rect.top = y;
  if (y > rect.bottom) rect.bottom = y;
}
