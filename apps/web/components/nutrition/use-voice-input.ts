"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// "Sesle söyle": tarayıcının Web Speech API'si konuşmayı metne çevirir, metin öğün ayrıştırıcısına (kind "meal")
// gider. Ses kaydı uygulamaya gelmez. Tarayıcı desteklemiyorsa, sayfanın Permissions-Policy'si mikrofonu kapatıyorsa
// ya da mikrofon izni reddedilmişse yöntem gösterilmez (işlevsiz kontrol yok).

type RecognitionAlternative = { transcript: string };
type RecognitionResultList = ArrayLike<ArrayLike<RecognitionAlternative> & { isFinal: boolean }>;
type RecognitionEventLike = { resultIndex?: number; results: RecognitionResultList };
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

/** "finishing": kullanıcı bitirdi, tarayıcı son sonuçları veriyor (en çok FINISH_TIMEOUT_MS); metin hâlâ güncellenebilir. */
export type VoiceStatus = "idle" | "listening" | "finishing" | "done" | "error";

function errorMessage(code: string) {
  if (code === "not-allowed" || code === "service-not-allowed") return "Mikrofon izni verilmedi. Yazarak da ekleyebilirsin.";
  if (code === "audio-capture") return "Mikrofon bulunamadı. Yazarak da ekleyebilirsin.";
  if (code === "network") return "Ses tanıma için internet bağlantısı gerekiyor.";
  if (code === "no-speech") return "Ses duyulamadı. Tekrar dene.";
  return "Söylediğini anlayamadım. Tekrar dene.";
}

// ---------- Metin birleştirme (saf; tests/unit/nutrition-voice.test.mjs) ----------

/** Tanıma sonucunun metin için gereken kısmı (`result[0].transcript` ve `result.isFinal`). */
export type RecognitionSegment = { transcript: string; isFinal: boolean };

/** Bir tanıma oturumunun metni: kesinleşen parçalar sonuç sırasına göre (`null`: o sıra henüz kesinleşmedi) ve son
 *  olaydaki kesinleşmemiş (ara) parçalar. */
export type SessionTranscript = { finals: readonly (string | null)[]; interim: readonly string[] };

export const EMPTY_SESSION: SessionTranscript = { finals: [], interim: [] };

function cleanText(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

// Karşılaştırma anahtarı: Türkçe büyük/küçük harf, noktalama ve boşluk farkı yok sayılır.
function compareKey(text: string) {
  return cleanText(text.toLocaleLowerCase("tr-TR").replace(/[.,!?;:…"“”]/g, " "));
}

function startsWithWords(text: string, prefix: string) {
  return text === prefix || text.startsWith(`${prefix} `);
}

/**
 * Bir sonuç olayını oturuma işler. `resultIndex`'ten önceki sonuçlar değişmemiş ve kesinleşmiştir: yeniden yazılmaz.
 * Sonrakiler kendi sırasına yazılır; aynı sıradaki kesin sonuç yeniden gelirse eskisinin yerine geçer (iki kez
 * sayılmaz). Kesinleşmemişler ara metindir ve her olayda yeniden hesaplanır.
 */
export function applyRecognitionResults(
  session: SessionTranscript,
  resultIndex: number,
  results: ArrayLike<RecognitionSegment>,
): SessionTranscript {
  const from = Number.isInteger(resultIndex) && resultIndex > 0 ? resultIndex : 0;
  const finals: (string | null)[] = Array.from(session.finals);
  const interim: string[] = [];
  for (let index = 0; index < results.length; index += 1) {
    if (index < from && typeof finals[index] === "string") continue;
    const { transcript, isFinal } = results[index];
    if (isFinal) {
      finals[index] = transcript;
    } else {
      finals[index] = null;
      interim.push(transcript);
    }
  }
  return { finals: Array.from(finals, (part) => part ?? null), interim };
}

/**
 * Parçaları sırayla birleştirir. Android Chrome'da (continuous + interimResults) kesinleşen parça listede başka bir
 * sırada yeniden gelebilir ya da sonraki parça öncekileri de içerebilir (birikimli). Bu yüzden:
 * - o ana kadarki metnin tamamıyla ya da son parçayla (sözcük sınırında) başlayan parça onların yerine geçer,
 * - metnin sonunu aynen tekrarlayan parça atlanır,
 * - diğerleri boşlukla eklenir.
 * Bedeli: aynı oturumda aynı ifadeyi art arda iki kez söylemek tek kez yazılır.
 */
export function mergeSegments(parts: readonly string[]) {
  const merged: string[] = [];
  for (const raw of parts) {
    const part = cleanText(raw);
    const key = compareKey(part);
    if (!key) continue;
    const allKey = compareKey(merged.join(" "));
    const lastKey = merged.length > 0 ? compareKey(merged[merged.length - 1]) : "";
    if (allKey && startsWithWords(key, allKey)) {
      merged.splice(0, merged.length, part);
    } else if (lastKey && startsWithWords(key, lastKey)) {
      merged[merged.length - 1] = part;
    } else if (!allKey.endsWith(` ${key}`)) {
      merged.push(part);
    }
  }
  return merged.join(" ");
}

/** Oturumun görünen metni: kesin parçalar sonra ara metin, tekrarları ayıklanmış. */
export function sessionText(session: SessionTranscript) {
  const finals = session.finals.filter((part): part is string => part !== null);
  return mergeSegments([...finals, ...session.interim]);
}

/** Biten oturumların metnine yeni oturumun metnini ekler (oturumlar arası tekrar ayıklanmaz; her oturum yeni başlar). */
export function joinTranscript(...parts: readonly string[]) {
  return parts.map(cleanText).filter(Boolean).join(" ");
}

function toSegments(results: RecognitionResultList): RecognitionSegment[] {
  return Array.from(results, (result) => ({ transcript: result[0]?.transcript ?? "", isFinal: result.isFinal }));
}

// ---------- Sürekli dinleme ----------

/** Güvenlik tavanı: dinleme en çok 2 dk sürer, sonra eldeki metinle biter. */
const MAX_LISTEN_MS = 120_000;
/** Art arda bu kadar oturum başarısız olursa (start() hata atar ya da oturum FAILED_SESSION_MS içinde sonuçsuz biter)
 *  yeniden başlatma durur ve eldeki metinle biter. Normal sessizlik bitişi saniyeler sürer, sayılmaz. */
const MAX_FAILED_SESSIONS = 3;
const FAILED_SESSION_MS = 1_000;
const RETRY_DELAY_MS = 300;
/** Bitir'den sonra tarayıcı son sonuçları verip onend atmazsa bu sürede eldeki metinle biter. */
const FINISH_TIMEOUT_MS = 2_000;
/** Oturumu bitiren ama dinlemeyi bitirmeyen hatalar: onend yeni oturum açar. Diğerleri (izin, mikrofon, ağ, dil)
 *  dinlemeyi hatayla bitirir; yeniden başlatma döngüsüne girmez. */
const RESTARTABLE_ERRORS = new Set(["no-speech", "aborted"]);

type Capture = { finish: () => void; release: () => void };

function detachRecognition(recognition: RecognitionLike, abort: boolean) {
  recognition.onresult = null;
  recognition.onerror = null;
  recognition.onend = null;
  if (!abort) return;
  try {
    recognition.abort();
  } catch {
    // Zaten durmuş.
  }
}

/**
 * Sürekli dinleme: başlat → ara sonuçlar canlı yazılır → kullanıcı bitirince (finish) o ana kadarki metinle sonuçlanır
 * (done) ya da hata verir. Sessizlik dinlemeyi bitirmez: tarayıcı oturumu kendisi kapatırsa (Chrome masaüstü ve
 * Android uzun sessizlikte ya da süre dolunca onend atar) yeni oturum açılır, önceki oturumların metni korunur.
 */
export function useSpeechCapture() {
  const captureRef = useRef<Capture | null>(null);
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState("");

  const abort = useCallback(() => {
    const capture = captureRef.current;
    captureRef.current = null;
    capture?.release();
  }, []);

  useEffect(() => abort, [abort]);

  const start = useCallback(() => {
    abort();
    setTranscript("");
    setError("");
    const Recognition = recognitionConstructor();
    if (!Recognition) {
      setStatus("error");
      setError("Bu tarayıcı sesle eklemeyi desteklemiyor.");
      return;
    }

    let recognition: RecognitionLike | null = null;
    // Biten oturumların metni ve süren oturum.
    let committed = "";
    let session = EMPTY_SESSION;
    let sessionStartedAt = 0;
    let heard = false;
    let sessions = 0;
    let failures = 0;
    let stopping = false;
    let limitTimer = 0;
    let retryTimer = 0;
    let finishTimer = 0;

    const isCurrent = () => captureRef.current === capture;
    const currentText = () => joinTranscript(committed, sessionText(session));

    const release = () => {
      window.clearTimeout(limitTimer);
      window.clearTimeout(retryTimer);
      window.clearTimeout(finishTimer);
      const active = recognition;
      recognition = null;
      if (active) detachRecognition(active, true);
    };

    // Son: metin varsa sonuç (done), yoksa "Ses duyulamadı".
    const conclude = () => {
      if (!isCurrent()) return;
      const text = currentText();
      captureRef.current = null;
      release();
      if (text) {
        setTranscript(text);
        setStatus("done");
      } else {
        setError(errorMessage("no-speech"));
        setStatus("error");
      }
    };

    // Kritik hata: dinleme biter, o ana kadarki metin kutuda kalır ("Yazarak ekle" onu yazı kutusuna taşır).
    const fail = (code: string) => {
      if (!isCurrent()) return;
      captureRef.current = null;
      release();
      setError(errorMessage(code));
      setStatus("error");
    };

    const sessionEnded = (failed: boolean) => {
      failures = failed ? failures + 1 : 0;
      if (stopping || failures >= MAX_FAILED_SESSIONS) {
        conclude();
        return;
      }
      // Başarısız oturumdan sonra kısa ara: tarayıcı oturumu hemen kapatıyorsa döngü sıkışmasın.
      if (failed) retryTimer = window.setTimeout(listen, RETRY_DELAY_MS);
      else listen();
    };

    const listen = () => {
      if (!isCurrent()) return;
      const next = new Recognition();
      next.lang = "tr-TR";
      next.interimResults = true;
      next.continuous = true;
      next.maxAlternatives = 1;
      const first = sessions === 0;
      sessions += 1;
      session = EMPTY_SESSION;
      heard = false;
      sessionStartedAt = Date.now();
      next.onresult = (event) => {
        if (recognition !== next) return;
        session = applyRecognitionResults(session, event.resultIndex ?? 0, toSegments(event.results));
        if (sessionText(session)) heard = true;
        setTranscript(currentText());
      };
      next.onerror = (event) => {
        if (recognition !== next || RESTARTABLE_ERRORS.has(event.error)) return;
        fail(event.error);
      };
      next.onend = () => {
        if (recognition !== next) return;
        recognition = null;
        committed = currentText();
        session = EMPTY_SESSION;
        sessionEnded(!heard && Date.now() - sessionStartedAt < FAILED_SESSION_MS);
      };
      recognition = next;
      try {
        next.start();
      } catch {
        recognition = null;
        detachRecognition(next, false);
        if (first) fail("start");
        else sessionEnded(true);
      }
    };

    const finish = () => {
      if (!isCurrent() || stopping) return;
      stopping = true;
      window.clearTimeout(retryTimer);
      // Bitirme dokunuşu hemen görünür (panel "Lumi düşünüyor" durumuna geçer); sonuç aynı turda gelirse onun yerine geçer.
      setStatus("finishing");
      // Oturumlar arasında (yeniden başlatma beklerken) metin hazırdır.
      if (!recognition) {
        conclude();
        return;
      }
      try {
        recognition.stop();
      } catch {
        conclude();
        return;
      }
      // stop() son sonuçları verir ve onend atar; gelmezse eldeki metinle biter.
      finishTimer = window.setTimeout(conclude, FINISH_TIMEOUT_MS);
    };

    const capture: Capture = { finish, release };
    captureRef.current = capture;
    setStatus("listening");
    limitTimer = window.setTimeout(finish, MAX_LISTEN_MS);
    listen();
  }, [abort]);

  /** Dinlemeyi bitir: o ana kadarki metinle sonuçlanır (metin yoksa "Ses duyulamadı"). */
  const finish = useCallback(() => captureRef.current?.finish(), []);

  return { status, transcript, error, start, finish, abort };
}
