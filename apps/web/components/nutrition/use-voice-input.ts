"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// "Sesle söyle": tarayıcının Web Speech API'si konuşmayı metne çevirir, metin öğün ayrıştırıcısına (kind "meal")
// gider. Ses kaydı uygulamaya gelmez. Tarayıcı desteklemiyorsa, sayfanın Permissions-Policy'si mikrofonu kapatıyorsa
// ya da mikrofon izni reddedilmişse yöntem gösterilmez (işlevsiz kontrol yok).

type RecognitionAlternative = { transcript: string };
type RecognitionResultList = ArrayLike<ArrayLike<RecognitionAlternative> & { isFinal: boolean }>;
type RecognitionEventLike = { results: RecognitionResultList };
type RecognitionErrorLike = { error: string };

type RecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: RecognitionErrorLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type RecognitionConstructor = new () => RecognitionLike;

type PolicyLike = { allowsFeature?: (feature: string) => boolean };

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  return typeof candidate === "function" ? (candidate as RecognitionConstructor) : null;
}

function microphoneAllowedByPolicy() {
  const doc = document as unknown as { permissionsPolicy?: PolicyLike; featurePolicy?: PolicyLike };
  const policy = doc.permissionsPolicy ?? doc.featurePolicy;
  // API yoksa (Safari, Firefox) izin denemede anlaşılır; reddedilirse yöntem hata mesajıyla yazmaya yönlendirir.
  if (!policy || typeof policy.allowsFeature !== "function") return true;
  try {
    return policy.allowsFeature("microphone");
  } catch {
    return true;
  }
}

// Mikrofon izni durumu (Permissions API): "denied" ise (sayfanın Permissions-Policy'si mikrofonu kapatıyor ya da
// kullanıcı reddetmiş) yöntem gösterilmez. API'yi desteklemeyen tarayıcıda "unsupported": yalnız eşzamanlı kontrol
// geçerlidir. Sorgu tek sefer yapılır, izin değişirse abone bileşenler güncellenir.
type MicPermission = "unknown" | "unsupported" | "granted" | "prompt" | "denied";

let micPermission: MicPermission = "unknown";
let micQueryStarted = false;
const micListeners = new Set<() => void>();

function setMicPermission(next: MicPermission) {
  micPermission = next;
  micListeners.forEach((listener) => listener());
}

function queryMicPermission() {
  if (micQueryStarted) return;
  micQueryStarted = true;
  const permissions = (navigator as Navigator & { permissions?: Permissions }).permissions;
  if (!permissions || typeof permissions.query !== "function") {
    setMicPermission("unsupported");
    return;
  }
  permissions
    .query({ name: "microphone" as PermissionName })
    .then((status) => {
      setMicPermission(status.state);
      status.addEventListener("change", () => setMicPermission(status.state));
    })
    .catch(() => setMicPermission("unsupported"));
}

function subscribeMicPermission(listener: () => void) {
  micListeners.add(listener);
  queryMicPermission();
  return () => {
    micListeners.delete(listener);
  };
}

function voiceAvailableSnapshot() {
  if (recognitionConstructor() === null || !microphoneAllowedByPolicy()) return false;
  // İzin sorgusu sonuçlanana kadar gizli (yöntem görünüp sonra kaybolmasın).
  return micPermission !== "unknown" && micPermission !== "denied";
}

/** Sesle ekleme bu tarayıcıda ve bu sayfada kullanılabilir mi (sunucuda ve hidrasyonda false). */
export function useVoiceInputAvailable() {
  return useSyncExternalStore(subscribeMicPermission, voiceAvailableSnapshot, () => false);
}

export type VoiceStatus = "idle" | "listening" | "done" | "error";

function errorMessage(code: string) {
  if (code === "not-allowed" || code === "service-not-allowed") return "Mikrofon izni verilmedi. Yazarak da ekleyebilirsin.";
  if (code === "audio-capture") return "Mikrofon bulunamadı. Yazarak da ekleyebilirsin.";
  if (code === "network") return "Ses tanıma için internet bağlantısı gerekiyor.";
  if (code === "no-speech") return "Ses duyulamadı. Tekrar dene.";
  return "Söylediğini anlayamadım. Tekrar dene.";
}

/** Tek seferlik dinleme: başlat → ara sonuçlar canlı yazılır → sessizlikte biter (done) ya da hata verir. */
export function useSpeechCapture() {
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const transcriptRef = useRef("");
  const failedRef = useRef(false);
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");

  const abort = useCallback(() => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (!recognition) return;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    try {
      recognition.abort();
    } catch {
      // Zaten durmuş.
    }
  }, []);

  useEffect(() => abort, [abort]);

  const start = useCallback(() => {
    abort();
    const Constructor = recognitionConstructor();
    transcriptRef.current = "";
    failedRef.current = false;
    setTranscript("");
    setError("");
    if (!Constructor) {
      setStatus("error");
      setError("Bu tarayıcı sesle eklemeyi desteklemiyor.");
      return;
    }

    const recognition = new Constructor();
    recognition.lang = "tr-TR";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const text = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      transcriptRef.current = text;
      setTranscript(text);
    };
    recognition.onerror = (event) => {
      if (event.error === "aborted") return;
      failedRef.current = true;
      setError(errorMessage(event.error));
      setStatus("error");
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      if (failedRef.current) return;
      if (transcriptRef.current) {
        setStatus("done");
      } else {
        setError(errorMessage("no-speech"));
        setStatus("error");
      }
    };
    recognitionRef.current = recognition;
    setStatus("listening");
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setError(errorMessage("start"));
      setStatus("error");
    }
  }, [abort]);

  /** Dinlemeyi bitir: o ana kadarki metinle sonuçlanır. */
  const finish = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Zaten durmuş.
    }
  }, []);

  return { status, transcript, error, start, finish, abort };
}
