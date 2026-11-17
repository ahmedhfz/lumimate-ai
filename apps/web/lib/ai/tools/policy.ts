// Tur bütçesi ve yazma politikası (saf fonksiyonlar).
//
// Ürün kuralları:
//   - Küçük işler (görev ekle/tamamla/düzenle, su/öğün/kilo yaz) doğrudan yapılır, "geri al" sunulur.
//   - Silme, toplu değişiklik ve dışarı giden her şey (takvim yazmaları) onay kartı ister.
//   - Güvenilmeyen harici içerik (takvim, web araması sonucu) bir turda bağlama girdiyse o turun sonraki bütün yazmaları
//     onaya düşer. Web sonucu aynı yanıttaki istemci araçları çalışmadan önce taranır (loop.ts). Sohbet
//     geçmişi penceresindeki (son 10 mesaj) bir cevap böyle bir turda üretildiyse yeni tur kirli başlar; kirlilik
//     devralınınca cevap yeniden işaretlenmez (`externalRead`), etki işaretli cevap pencereden çıkınca biter.
//   - Bir turda en fazla 4 model isteği, 8 araç çağrısı, 5 doğrudan yazma; fazla yazma onaya düşer.
//   - Zamanlanmış işte (kullanıcı yok) her yazma onaya düşer.
//   - Bağlantı araçları (`effect: "client_link"`, WhatsApp taslağı) sunucuda bir şey yapmaz: onay kartına düşmez,
//     doğrudan yazma tavanına sayılmaz. Mesajı gönderen her zaman kullanıcıdır (bağlantıyı açar, WhatsApp'ta "gönder"e
//     basar); bu dokunuş onaydır, ayrıca "Onayla" kartı aynı kararı iki kez sorardı. Kirli turda kart ayrıca "metni ve
//     alıcıyı kontrol et" uyarısı taşır (`CLIENT_LINK_TAINT_NOTE`; yürütücü ekler).
//   - Bellek aracı (`effect: "memory"`, `update_memory`) kullanıcı kararıyla (2026-11-18) onaysız yazar ve doğrudan
//     yazma tavanına sayılmaz. Kirli turda onay kartı yerine hiç yazmaz (araç `memory_untrusted_context` döner); açık
//     "Bunu hatırla:" komutu modelden geçmediği için kirlilikten bağımsızdır.
//
// Döngü kullanımı:
//   const turn = createTurnState();            // geçmişte harici içerik varsa: createTurnState({ tainted: true })
//   while (tryBeginModelRequest(turn)) { ... } // son istekte (modelRequestsLeft(turn) === 0) tool_choice "none" önerilir

import { MAX_DIRECT_WRITES_PER_TURN, MAX_MODEL_REQUESTS_PER_TURN, MAX_TOOL_CALLS_PER_TURN } from "./constants.ts";
import { createRefTable } from "./refs.ts";
import type { ApprovalReason, ToolEffect, ToolOrigin, ToolRisk, TurnState } from "./types.ts";

/**
 * `tainted`: kirlilik geçmişten devralındı (yazmalar onaya düşer ama `externalRead` false kalır: cevap işaretlenmez).
 * `userTexts`: kullanıcının bu turda modele giden kendi mesaj metinleri (yalnız sohbet turunda; bkz. `TurnState`).
 */
export function createTurnState(
  options: { tainted?: boolean; userTexts?: readonly string[]; memoryCommand?: "remember" | "forget" } = {},
): TurnState {
  return {
    modelRequests: 0,
    toolCalls: 0,
    directWrites: 0,
    tainted: options.tainted ?? false,
    externalRead: false,
    refs: createRefTable(),
    writes: new Map(),
    availability: new Map(),
    userTexts: Object.freeze([...(options.userTexts ?? [])]),
    ...(options.memoryCommand ? { memoryCommand: options.memoryCommand } : {}),
  };
}

/** Bir model isteği başlatılabiliyorsa sayacı artırır ve true döner; bütçe dolduysa false (istek yapılmamalı). */
export function tryBeginModelRequest(turn: TurnState): boolean {
  if (turn.modelRequests >= MAX_MODEL_REQUESTS_PER_TURN) return false;
  turn.modelRequests += 1;
  return true;
}

/** Bu istekten sonra kalan model isteği. 0 ise model araç çağırsa bile sonucu yeni istekle işlenemez. */
export function modelRequestsLeft(turn: TurnState): number {
  return Math.max(0, MAX_MODEL_REQUESTS_PER_TURN - turn.modelRequests);
}

/** Araç çağrısı sayacını artırır; tavan aşıldıysa false (çağrı çalıştırılmaz, modele `turn_limit_reached` döner). */
export function tryBeginToolCall(turn: TurnState): boolean {
  turn.toolCalls += 1;
  return turn.toolCalls <= MAX_TOOL_CALLS_PER_TURN;
}

export type WriteModeInput = {
  /** Aracın beyan ettiği risk. */
  risk: ToolRisk;
  effect: ToolEffect;
  /** `prepare` bu çağrı için onay istedi (toplu değişiklik vb.). */
  requiresApproval: boolean;
  origin: ToolOrigin;
  tainted: boolean;
  /** Bu turda şimdiye kadar doğrudan uygulanmaya karar verilen yazma sayısı. */
  directWrites: number;
};

export type WriteDecision = { mode: "direct" } | { mode: "approval"; reason: ApprovalReason };

/**
 * Bir yazma çağrısı doğrudan mı uygulanır, onay kartına mı düşer. Sıra önemlidir: ilk eşleşen neden raporlanır.
 * Yürütücü kararı ve `directWrites` artışını aynı senkron adımda yapar (paralel çağrılar tavanı aşamaz).
 */
export function decideWriteMode(input: WriteModeInput): WriteDecision {
  if (input.origin === "scheduled") return { mode: "approval", reason: "scheduled_origin" };
  // Sunucuda yan etki yok; kullanıcının kendi dokunuşu onaydır. Kirlilik ve tavan burada onay istemez (bkz. üst not).
  if (input.effect === "client_link") return { mode: "direct" };
  // Bellek: kullanıcı kararıyla sormadan yazılır (kart + 24 saat geri al). Kirli turda araç yazmayı kendisi reddeder.
  if (input.effect === "memory") return { mode: "direct" };
  if (input.effect === "external") return { mode: "approval", reason: "external_effect" };
  if (input.risk === "approval") return { mode: "approval", reason: "tool_risk" };
  if (input.requiresApproval) return { mode: "approval", reason: "call_risk" };
  if (input.tainted) return { mode: "approval", reason: "untrusted_context" };
  if (input.directWrites >= MAX_DIRECT_WRITES_PER_TURN) return { mode: "approval", reason: "direct_write_limit" };
  return { mode: "direct" };
}

const APPROVAL_REASON_NOTES: Record<ApprovalReason, string> = {
  scheduled_origin: "Zamanlanmış işte her değişiklik onayla yapılır.",
  external_effect: "Uygulama dışına giden değişiklik onayla yapılır.",
  tool_risk: "Bu tür değişiklik onayla yapılır.",
  call_risk: "Toplu ya da geniş kapsamlı değişiklik onayla yapılır.",
  // Kirlilik bu turdan da geçmişten de gelebilir: metin ikisinde de doğru kalır ("bu sohbette yakın zamanda").
  untrusted_context:
    "Bu sohbette yakın zamanda takvim ya da web araması gibi harici bir kaynaktan içerik okunduğu için değişiklikler onayla yapılır.",
  direct_write_limit: "Bu mesajda çok sayıda değişiklik yapıldığı için kalanlar onayla yapılır.",
};

/** Kartta uyarı ve modele açıklama olarak kullanılan kısa Türkçe gerekçe. */
export function approvalReasonNote(reason: ApprovalReason): string {
  return APPROVAL_REASON_NOTES[reason];
}

/**
 * Kirli turda (harici içerik bu turda okundu ya da geçmişten devralındı) hazırlanan bağlantı kartının uyarısı: taslak
 * onaya düşmez ama kullanıcı göndermeden önce metni ve alıcıyı kontrol etmeli (harici metin modeli yönlendirmiş olabilir).
 */
export const CLIENT_LINK_TAINT_NOTE =
  "Bu taslak, sohbette takvim ya da web araması gibi harici içerik okunduktan sonra hazırlandı; göndermeden önce metni ve alıcıyı kontrol et.";
