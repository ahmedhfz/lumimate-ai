// Açık bellek komutları (saf; istemci de içe aktarır): "Bunu hatırla: …", "Hatırla: …" ve "… unut". Bu komutlar sohbet
// modeline gitmez ve günlük AI hakkı harcamaz; doğrudan bellek revizyonundan geçer (memory/explicit.ts). İstemci
// günlük hak dolduğunda da komutun gönderilmesine izin verir.

export type MemoryCommand =
  | { kind: "none" }
  | { kind: "remember"; content: string | null }
  | { kind: "forget"; query: string | null };

function collapseWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function cleanContent(value: string | undefined) {
  const content = collapseWhitespace(value ?? "").replace(/^["'`]+|["'`]+$/g, "").trim();
  return content || null;
}

function normalizeForgetQuery(value: string) {
  const query = collapseWhitespace(value).replace(/^(?:bunu|şunu|sunu)\s+/i, "");
  const normalized = query.toLocaleLowerCase("tr-TR");
  if (!normalized || normalized === "bunu" || normalized === "şunu" || normalized === "sunu") return null;
  return cleanContent(query);
}

export function detectMemoryCommand(message: string): MemoryCommand {
  const cleaned = collapseWhitespace(message);
  if (!cleaned) return { kind: "none" };

  const remember =
    cleaned.match(/^(?:bunu|şunu|sunu)\s+hatırla\s*[:：-]\s*(.+)$/i) ?? cleaned.match(/^hatırla\s*[:：-]\s*(.+)$/i);
  if (remember) return { kind: "remember", content: cleanContent(remember[1]) };
  if (/^(?:bunu|şunu|sunu)?\s*hatırla\s*[:：-]?\s*$/i.test(cleaned)) return { kind: "remember", content: null };

  const forget = cleaned.match(/^(.+?)\s+unut[.!?]*$/i);
  if (forget && !/\bunutma\b/i.test(cleaned)) return { kind: "forget", query: normalizeForgetQuery(forget[1] ?? "") };
  if (/^(?:bunu|şunu|sunu)?\s*unut[.!?]*$/i.test(cleaned)) return { kind: "forget", query: null };

  return { kind: "none" };
}

export function isExplicitMemoryCommand(message: string) {
  return detectMemoryCommand(message).kind !== "none";
}
