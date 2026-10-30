// PWA ikonlarını ve uygulama içi raster logoları apps/web/public/assets/logo-icon.svg kaynağından üretir.
// Çalıştırma: node scripts/generate-pwa-icons.mjs
// sharp, Next'in optional dependency'si olarak node_modules'ta bulunur; ayrı bağımlılık eklenmez.
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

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
