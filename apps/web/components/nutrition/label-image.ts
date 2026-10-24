"use client";

// Etiket fotoğrafını /api/nutrition/parse (kind "label") için hazırlar: tarayıcıda çözülür, uzun kenarı en fazla
// 1600 px olacak şekilde küçültülür ve JPEG'e çevrilir. Böylece telefon kamerasının büyük fotoğrafları da route'un
// ~4 MB base64 sınırına sığar; EXIF yönü uygulanır. Görsel yalnız ayrıştırma isteğinde gönderilir, saklanmaz.

export type PreparedLabelImage = {
  media_type: "image/jpeg";
  /** base64 (data: öneki olmadan). */
  data: string;
  /** Önizleme için data URL. */
  previewUrl: string;
};

const maxBase64Length = 3_900_000;
const maxInputBytes = 30 * 1024 * 1024;

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Aşağıdaki <img> yoluna düş.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function toJpegDataUrl(source: CanvasImageSource, width: number, height: number, maxSide: number, quality: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  // Saydam PNG/GIF zemini beyaz olsun (JPEG saydamlık taşımaz; siyah zemin tabloyu okunmaz yapar).
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

export async function prepareLabelImage(file: File): Promise<PreparedLabelImage> {
  if (!file.type.startsWith("image/")) throw new Error("Bir fotoğraf seç.");
  if (file.size > maxInputBytes) throw new Error("Fotoğraf çok büyük. Daha küçük bir fotoğraf seç.");

  let decoded: Awaited<ReturnType<typeof decode>>;
  try {
    decoded = await decode(file);
  } catch {
    throw new Error("Bu fotoğraf açılamadı. JPEG ya da PNG bir fotoğrafla tekrar dene.");
  }

  try {
    for (const [maxSide, quality] of [
      [1600, 0.85],
      [1200, 0.75],
      [900, 0.7],
    ] as const) {
      const dataUrl = toJpegDataUrl(decoded.source, decoded.width, decoded.height, maxSide, quality);
      const data = dataUrl.slice(dataUrl.indexOf(",") + 1);
      if (data.length <= maxBase64Length) return { media_type: "image/jpeg", data, previewUrl: dataUrl };
    }
  } catch {
    throw new Error("Bu fotoğraf hazırlanamadı. Başka bir fotoğrafla tekrar dene.");
  } finally {
    decoded.release();
  }

  throw new Error("Fotoğraf çok büyük. Daha küçük bir fotoğraf seç.");
}
