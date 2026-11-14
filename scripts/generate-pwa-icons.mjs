// PWA ikonlarını ve uygulama içi raster logoları apps/web/public/assets/logo-icon.svg kaynağından, ana ekran kısayolu
// ikonlarını uygulamanın Solar ikon verisinden (apps/web/components/icons/solar-data.ts), bildirim rozetini
// apps/web/public/assets/notification-badge.svg kaynağından üretir.
// Çalıştırma: node scripts/generate-pwa-icons.mjs (Node'un TypeScript tip silmesiyle .ts veri dosyası doğrudan okunur)
// sharp, Next'in optional dependency'si olarak node_modules'ta bulunur; ayrı bağımlılık eklenmez.
import { mkdir } from "node:fs/promises";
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
// Statik import edilen raster logolar (içerik hash'li URL): kenar sidebar/auth, favicon.
const componentIconDir = fileURLToPath(new URL("../apps/web/components/icons/", import.meta.url));

// globals.css --color-lilac (243 237 255): opak ikonların düz marka arka planı.
const BRAND_BACKGROUND = "#f3edff";
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
// Maskable güvenli alanı: merkezde, ikon genişliğinin %80'i çapında daire.
const MASKABLE_SAFE_RADIUS = 0.4;
// Yarı saydam parlama piksellerini logo sınırı saymamak için alpha eşiği.
const ALPHA_THRESHOLD = 24;

const ICONS = [
  { file: "icon-192.png", size: 192, fit: "box", scale: 0.9, background: TRANSPARENT },
  { file: "icon-512.png", size: 512, fit: "box", scale: 0.9, background: TRANSPARENT },
  // %2 pay: logonun en uzak pikseli güvenli dairenin içinde kalır.
  { file: "maskable-512.png", size: 512, fit: "circle", scale: MASKABLE_SAFE_RADIUS * 0.98, background: BRAND_BACKGROUND },
  // iOS köşeleri kendisi yuvarlar ve saydam alanı siyaha boyar; arka plan opak olmalı.
  { file: "apple-touch-icon.png", size: 180, fit: "box", scale: 0.74, background: BRAND_BACKGROUND },
];

// SVG yüksek çözünürlükte rasterize edilip görünür içeriğe kırpılır; ölçekleme bu master'dan yapılır.
const master = await sharp(source, { density: 1200 })
  .resize(2048, 2048, { fit: "contain", background: TRANSPARENT })
  .png()
  .toBuffer();
const { data: logo, info: logoInfo } = await sharp(master)
  .trim({ background: TRANSPARENT, threshold: ALPHA_THRESHOLD })
  .png()
  .toBuffer({ resolveWithObject: true });
const logoRadius = await farthestOpaquePixelDistance(logo, logoInfo.width, logoInfo.height);

await mkdir(outputDir, { recursive: true });

for (const icon of ICONS) {
  const ratio = icon.fit === "circle"
    ? (icon.size * icon.scale) / logoRadius
    : (icon.size * icon.scale) / Math.max(logoInfo.width, logoInfo.height);
  const width = Math.round(logoInfo.width * ratio);
  const height = Math.round(logoInfo.height * ratio);
  const resized = await sharp(logo).resize(width, height, { kernel: "lanczos3" }).png().toBuffer();

  const composed = await sharp({
    create: { width: icon.size, height: icon.size, channels: 4, background: icon.background },
  })
    .composite([
      {
        input: resized,
        left: Math.round((icon.size - width) / 2),
        top: Math.round((icon.size - height) / 2),
      },
    ])
    .png()
    .toBuffer();
  const output = icon.background === TRANSPARENT ? sharp(composed) : sharp(composed).removeAlpha();

  await output
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(`${outputDir}${icon.file}`);

  console.log(`${icon.file} ${icon.size}x${icon.size} (logo ${width}x${height})`);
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

// Kırpılmış logonun merkezinden en uzak görünür piksele uzaklık (maskable daire sığdırması için).
async function farthestOpaquePixelDistance(input, width, height) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const centerX = width / 2;
  const centerY = height / 2;
  let maxDistanceSquared = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * info.channels + info.channels - 1];

      if (alpha > ALPHA_THRESHOLD) {
        const dx = x + 0.5 - centerX;
        const dy = y + 0.5 - centerY;
        maxDistanceSquared = Math.max(maxDistanceSquared, dx * dx + dy * dy);
      }
    }
  }

  return Math.sqrt(maxDistanceSquared);
}
