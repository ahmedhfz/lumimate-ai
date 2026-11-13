// Lumi sohbetinin akış (SSE) sözleşmesi: /api/ai/chat cevabı `Accept: text/event-stream` isteyen istemciye olay olay
// gelir. Sunucu (route) olayları yazar, istemci (components/assistant) okur; ikisi de bu saf modülü kullanır.
//
// Eski istemciler bilinmeyen olay adlarını yok sayar; yeni olay eklemek geriye uyumludur.
// Olaylar:
// - start: istek kabul edildi (kota tüketildi, kullanıcı mesajı kaydedildi); sohbet ve kalan hak.
// - delta: cevabın yeni metin parçası (yalnız text block'ları; thinking gelmez).
// - tool_start: asistan bir araç çalıştırmaya başladı; `label` kullanıcıya gösterilecek kısa Türkçe durum
//   ("Görevlere bakıyor…", web araması için "Web'de arıyor…"). Yalnız bilgi amaçlıdır.
// - action: bir eylem kartı eklendi ya da güncellendi (uygulandı / onay bekliyor / başarısız). Aynı `action.id`
//   birden çok kez gelebilir; istemci id ile tekilleştirir.
// - done:  cevap kaydedildi; tam metin ve kaydın id'si. Akış bununla biter.
// - error: cevap üretilemedi ya da kaydedilemedi; kullanıcıya gösterilecek Türkçe metin ve HTTP karşılığı.
// Akış başlamadan önceki hatalar (401, 400, 429, 500, 502) JSON döner; akış yalnız sağlayıcı bağlandıktan sonra açılır.

import type { ActionView, ToolDomain } from "./tools/action-view.ts";
import type { WebSource } from "./web-sources.ts";

export const CHAT_SSE_CONTENT_TYPE = "text/event-stream";

export type ChatUsageSummary = {
  limit: number;
  used: number;
  remaining: number;
  /** Sonraki sıfırlanma (Europe/Istanbul gece yarısı), ISO. */
  resetsAt: string;
};

export type ChatThreadPayload = {
  id: string;
  title: string | null;
  threadDate: string;
  createdAt: string;
  updatedAt: string;
};

export type ChatStreamEventMap = {
  start: { threadId: string; thread: ChatThreadPayload; usage: ChatUsageSummary | null };
  delta: { text: string };
  tool_start: { id: string; label: string };
  action: { action: ActionView };
  done: {
    reply: string;
    threadId: string;
    thread: ChatThreadPayload;
    messageId: string | null;
    usage: ChatUsageSummary | null;
    /** Bu cevabın eylem kartları (son durumlarıyla). Eylem yoksa alan gelmez. */
    actions?: ActionView[];
    /** Bu turda verisi değişen ekranlar; istemci ilgili veriyi yeniler. */
    changed?: ToolDomain[];
    /** Cevap web aramasına dayanıyorsa kaynakları (cevabın altında "Kaynaklar"). Yoksa alan gelmez. */
    sources?: WebSource[];
  };
  error: { error: string; status: number };
};

export type ChatStreamEventName = keyof ChatStreamEventMap;

export type ChatStreamEvent = {
  [Name in ChatStreamEventName]: { event: Name; data: ChatStreamEventMap[Name] };
}[ChatStreamEventName];

/** Tek SSE olayı. `data` tek satır JSON'dur (JSON.stringify satır sonunu kaçışlar). */
export function encodeSseEvent<Name extends ChatStreamEventName>(event: Name, data: ChatStreamEventMap[Name]) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** Bağlantıyı canlı tutan yorum satırı (uzun düşünme süresinde ara katmanlar boşta bağlantıyı kesmesin). */
export const SSE_KEEPALIVE = ": ping\n\n";

const EVENT_NAMES = new Set<string>(["start", "delta", "tool_start", "action", "done", "error"]);

function toEvent(block: string): ChatStreamEvent | null {
  let name = "";
  const dataLines: string[] = [];

  for (const rawLine of block.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") name = value;
    else if (field === "data") dataLines.push(value);
  }

  if (!EVENT_NAMES.has(name) || dataLines.length === 0) return null;

  try {
    const data = JSON.parse(dataLines.join("\n")) as unknown;
    if (typeof data !== "object" || data === null) return null;
    return { event: name, data } as ChatStreamEvent;
  } catch {
    return null;
  }
}

/**
 * Parça parça gelen SSE metnini olaylara ayırır. Ağdan gelen parça olayın ortasında bölünebilir; eksik kalan blok bir
 * sonraki parçayla tamamlanır. Bilinmeyen olay, yorum ve bozuk JSON yok sayılır.
 */
export function createSseParser(onEvent: (event: ChatStreamEvent) => void) {
  let buffer = "";

  const drain = (final: boolean) => {
    buffer = buffer.replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const event = toEvent(block);
      if (event) onEvent(event);
      boundary = buffer.indexOf("\n\n");
    }
    if (final && buffer.trim()) {
      const event = toEvent(buffer);
      buffer = "";
      if (event) onEvent(event);
    }
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      drain(false);
    },
    /** Akış bittiğinde: sonunda boş satır olmayan son blok da işlenir. */
    flush() {
      drain(true);
    },
  };
}
