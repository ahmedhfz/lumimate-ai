"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Öğün kamerasının tarayıcı parçaları: canlı arka kamera akışı, kareden fotoğraf ve barkod okuma.
// Barkod: tarayıcının BarcodeDetector'ı (Android Chrome) varsa o; yoksa (iOS Safari) saf JavaScript ZXing.
// ZXing yalnız barkod modunda yüklenir; WebAssembly kullanmaz (CSP'de wasm-unsafe-eval gerekmez).

export type CameraStatus = "idle" | "starting" | "live" | "denied" | "unavailable";

export function useCameraStream(active: boolean) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>("idle");

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const video = videoRef.current;

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("unavailable");
      return;
    }

    setStatus("starting");
    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        setStatus("live");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const name = error instanceof DOMException ? error.name : "";
        setStatus(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
      });

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (video) video.srcObject = null;
      setStatus("idle");
    };
  }, [active]);

  /** Görünen kareyi JPEG dosyasına çevirir (uzun kenar en fazla 1600 px); kare yoksa null. */
  const capture = useCallback(async (): Promise<File | null> => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    return blob ? new File([blob], "kamera.jpg", { type: "image/jpeg" }) : null;
  }, []);

  return { videoRef, status, capture };
}

type DetectedCode = { rawValue: string };
type NativeDetector = { detect(source: CanvasImageSource): Promise<DetectedCode[]> };
type NativeDetectorConstructor = {
  new (options: { formats: string[] }): NativeDetector;
  getSupportedFormats?: () => Promise<string[]>;
};

export type BarcodeReader = { read(video: HTMLVideoElement): Promise<string | null> };

const RETAIL_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];
const isRetailCode = (value: string) => /^[0-9]{8,14}$/.test(value);

export async function createBarcodeReader(): Promise<BarcodeReader> {
  const Native = (window as unknown as { BarcodeDetector?: NativeDetectorConstructor }).BarcodeDetector;
  if (Native) {
    try {
      const supported = (await Native.getSupportedFormats?.()) ?? RETAIL_FORMATS;
      const formats = RETAIL_FORMATS.filter((format) => supported.includes(format));
      if (formats.length > 0) {
        const detector = new Native({ formats });
        return {
          async read(video) {
            const codes = await detector.detect(video);
            return codes.map((code) => code.rawValue).find(isRetailCode) ?? null;
          },
        };
      }
    } catch {
      // Desteklenmiyor: ZXing'e düş.
    }
  }

  const zxing = await import("@zxing/library");
  const hints = new Map();
  hints.set(zxing.DecodeHintType.POSSIBLE_FORMATS, [
    zxing.BarcodeFormat.EAN_13,
    zxing.BarcodeFormat.EAN_8,
    zxing.BarcodeFormat.UPC_A,
    zxing.BarcodeFormat.UPC_E,
  ]);
  hints.set(zxing.DecodeHintType.TRY_HARDER, true);
  const reader = new zxing.MultiFormatReader();
  reader.setHints(hints);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  return {
    async read(video) {
      if (!context || !video.videoWidth || !video.videoHeight) return null;
      // Ortadaki yatay bant (barkod çerçevesi) küçültülerek okunur; tam kareden hızlıdır.
      const bandHeight = Math.round(video.videoHeight * 0.45);
      const scale = Math.min(1, 1000 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(bandHeight * scale);
      context.drawImage(video, 0, (video.videoHeight - bandHeight) / 2, video.videoWidth, bandHeight, 0, 0, canvas.width, canvas.height);
      try {
        const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(new zxing.HTMLCanvasElementLuminanceSource(canvas)));
        const text = reader.decodeWithState(bitmap).getText();
        return isRetailCode(text) ? text : null;
      } catch {
        return null;
      } finally {
        reader.reset();
      }
    },
  };
}
