// Beslenme tanıtımındaki boy ve kilo cetvellerinin ölçüleri (prototip P2 "Boy: manken ve dikey cetvel", "Kilo: yatay cetvel").

export const HEIGHT_MIN_CM = 140;
export const HEIGHT_MAX_CM = 210;
/** Kilo 100 g biriminde tutulur (78,4 kg = 784). */
export const WEIGHT_MIN_DG = 400;
export const WEIGHT_MAX_DG = 1600;

/** Dikey cetvel: 6 px/cm. Yatay cetvel: 14 px/kg (0,1 kg = 1,4 px). Çark satırı 44 px. */
export const HEIGHT_PX_PER_CM = 6;
export const WEIGHT_PX_PER_DG = 1.4;
export const WHEEL_ROW_PX = 44;

/**
 * Boy görsel kutusu 340 px; figür 300 px ve ayak tabanı kutunun altından 8 px yukarıda (332 px). Kısa ekranda kutu
 * küçülür: cetvel aynı ölçekte (6 px/cm, okunur etiketler) daha dar bir aralık gösterir, figür kutuyla orantılı küçülür.
 */
export const HEIGHT_BOX_PX = 340;
const HEIGHT_FEET_INSET_PX = 8;
/** Figürün ayak tabanından başının tepesine (viewBox 300 px'te baş tepesi y=6). */
const FIGURE_HEAD_PX = 294;

/** Kutu yüksekliğine göre figürün ek ölçeği (340 px'te 1). */
export function heightBoxZoom(boxPx: number = HEIGHT_BOX_PX) {
  return boxPx / HEIGHT_BOX_PX;
}

export function clampHeightCm(value: number) {
  return Math.max(HEIGHT_MIN_CM, Math.min(HEIGHT_MAX_CM, Math.round(value)));
}

export function clampWeightDg(value: number) {
  return Math.max(WEIGHT_MIN_DG, Math.min(WEIGHT_MAX_DG, Math.round(value)));
}

/** Figür boyla 0,84–1,08 arasında ölçeklenir. */
export function figureScale(heightCm: number) {
  return 0.84 + ((heightCm - HEIGHT_MIN_CM) / (HEIGHT_MAX_CM - HEIGHT_MIN_CM)) * 0.24;
}

/** Okuma çizgisi figürün başının tepesinde (kutunun üstünden px). */
export function heightReadLine(heightCm: number, boxPx: number = HEIGHT_BOX_PX) {
  return Math.round(boxPx - HEIGHT_FEET_INSET_PX - FIGURE_HEAD_PX * heightBoxZoom(boxPx) * figureScale(heightCm));
}

/** Dikey cetvelin kayması: seçili değer okuma çizgisine gelir. */
export function heightRulerOffset(heightCm: number, boxPx: number = HEIGHT_BOX_PX) {
  return heightReadLine(heightCm, boxPx) - (HEIGHT_MAX_CM - heightCm) * HEIGHT_PX_PER_CM;
}

/** Yatay cetvelin kayması: seçili değer cetvelin ortasındaki ibreye gelir. */
export function weightRulerOffset(weightDg: number, rulerWidth: number) {
  return Math.round(rulerWidth / 2 - (weightDg / 10 - WEIGHT_MIN_DG / 10) * 14);
}

export function bodyMassIndex(weightKg: number, heightCm: number) {
  const meters = heightCm / 100;
  return meters > 0 ? weightKg / (meters * meters) : 0;
}

/** Kayıtlı ölçü yoksa cetvellerin başlangıç konumu (demo veri değil; kullanıcı kaydırıp ayarlar). */
export function defaultBodyFor(sex: "female" | "male" | null) {
  if (sex === "female") return { heightCm: 165, weightDg: 620 };
  if (sex === "male") return { heightCm: 177, weightDg: 780 };
  return { heightCm: 170, weightDg: 700 };
}

/** Sayaç animasyonu ilerlemesi: 0–1 aralığına kısılır (taşma olmasın), ease-out. */
export function countUpProgress(elapsedMs: number, durationMs: number) {
  if (durationMs <= 0) return 1;
  const t = Math.max(0, Math.min(1, elapsedMs / durationMs));
  return 1 - Math.pow(1 - t, 3);
}
