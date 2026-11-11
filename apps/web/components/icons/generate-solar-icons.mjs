// Solar ikon verisini (solar-data.ts) üretir. Kaynak: Iconify Solar seti (@iconify-json/solar icons.json).
//
// Kullanım (apps/web içinden):
//   node components/icons/generate-solar-icons.mjs <icons.json yolu>
// icons.json için: `npm pack @iconify-json/solar@1.2.13` paketini aç, `package/icons.json` dosyasını ver.
//
// Yalnız aşağıdaki listede olan ikonlar ve stiller pakete girer (istemci paketi küçük kalsın diye).
// Yeni ikon ya da stil gerektiğinde listeye ekleyip script'i yeniden çalıştırın.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Solar adı → dahil edilecek stiller. linear varsayılan, bold-duotone aktif durum, bold dolu renkli yüzey. */
const ICONS = {
  // Navigasyon hedefleri (aktif sekme: Bold Duotone)
  sun: ["linear", "bold-duotone"],
  calendar: ["linear", "bold-duotone"],
  stars: ["linear", "bold-duotone"],
  "chef-hat-minimalistic": ["linear", "bold-duotone"],
  "graph-up": ["linear", "bold-duotone"],
  settings: ["linear", "bold-duotone"],
  // Genel eylemler
  add: ["linear"],
  "add-circle": ["linear", "bold"],
  minus: ["linear"],
  "minus-circle": ["linear"],
  close: ["linear"],
  "alt-arrow-left": ["linear"],
  "alt-arrow-right": ["linear"],
  "alt-arrow-up": ["linear"],
  "alt-arrow-down": ["linear"],
  "arrow-right-up": ["linear"],
  magnifier: ["linear"],
  check: ["linear", "bold"],
  "check-circle": ["linear", "bold"],
  "trash-bin-minimalistic": ["linear"],
  "trash-bin-trash": ["linear"],
  pen: ["linear", "bold"],
  "pen-new-square": ["linear", "bold-duotone"],
  "undo-left-round": ["linear"],
  restart: ["linear"],
  refresh: ["linear"],
  "sort-vertical": ["linear"],
  plane: ["linear", "bold"],
  // Görev, zaman, plan
  "clock-circle": ["linear"],
  "calendar-add": ["linear"],
  flag: ["linear"],
  tag: ["linear"],
  "document-text": ["linear"],
  "checklist-minimalistic": ["linear"],
  history: ["linear"],
  "routing-2": ["linear"],
  repeat: ["linear"],
  record: ["bold"],
  star: ["linear", "bold"],
  target: ["linear"],
  // İlerleme, seri, kutlama
  flame: ["linear", "bold", "bold-duotone"],
  "course-up": ["linear"],
  lightbulb: ["linear", "bold-duotone"],
  gift: ["linear", "bold-duotone"],
  // Asistan ve bellek
  bookmark: ["linear", "bold-duotone"],
  microphone: ["linear", "bold", "bold-duotone"],
  // Beslenme
  camera: ["linear", "bold", "bold-duotone"],
  barcode: ["linear", "bold-duotone"],
  waterdrop: ["linear", "bold-duotone"],
  // Öğünler (günün saati: kahvaltı, ara öğün, öğle, akşam)
  sunrise: ["linear"],
  "cup-hot": ["linear"],
  "sun-2": ["linear"],
  moon: ["linear"],
  // Hesap ve ayarlar
  "user-rounded": ["linear"],
  letter: ["linear"],
  "lock-keyhole": ["linear"],
  "lock-keyhole-minimalistic": ["linear"],
  eye: ["linear"],
  "eye-closed": ["linear"],
  "logout-2": ["linear"],
  "shield-check": ["linear"],
  "info-circle": ["linear"],
  "danger-triangle": ["linear"],
};

const STYLE_KEY = { linear: "linear", bold: "bold", "bold-duotone": "duotone" };

const source = process.argv[2];
if (!source) {
  console.error("Kullanım: node components/icons/generate-solar-icons.mjs <icons.json>");
  process.exit(1);
}

const set = JSON.parse(readFileSync(source, "utf8"));
const lines = [];
let missing = 0;
for (const [name, styles] of Object.entries(ICONS)) {
  const entries = [];
  for (const style of styles) {
    const icon = set.icons[`${name}-${style}`];
    if (!icon) {
      console.error(`Eksik ikon: ${name}-${style}`);
      missing += 1;
      continue;
    }
    entries.push(`    ${STYLE_KEY[style]}: ${JSON.stringify(icon.body)},`);
  }
  lines.push(`  ${JSON.stringify(name)}: {\n${entries.join("\n")}\n  },`);
}
if (missing) process.exit(1);

const out = `// OTOMATİK ÜRETİLDİ: elle düzenlemeyin. Üretici: components/icons/generate-solar-icons.mjs
// Kaynak: Iconify Solar (480 Design), @iconify-json/solar@1.2.13 icons.json. viewBox 0 0 24 24, renk currentColor.
// Stil anahtarları: linear (varsayılan), duotone (Bold Duotone, aktif durum), bold (dolu renkli yüzey).
export const solarIconData = {
${lines.join("\n")}
} as const;
`;

const target = join(dirname(fileURLToPath(import.meta.url)), "solar-data.ts");
writeFileSync(target, out);
console.log(`${Object.keys(ICONS).length} ikon yazıldı → ${target} (${out.length} bayt)`);
