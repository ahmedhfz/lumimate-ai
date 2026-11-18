import { TASK_TIME_ZONE } from "@lumimate/shared";
import type { AIChatRouteType } from "../ai-logger.ts";
import type { ActionView } from "../tools/action-view.ts";
import { runToolCall } from "../tools/executor.ts";
import { MEMORY_TOOLS, MEMORY_TOOL_NAME } from "../tools/memory.ts";
import { createTurnState } from "../tools/policy.ts";
import { createToolRegistry } from "../tools/registry.ts";
import type { ToolDb } from "../tools/types.ts";
import { detectMemoryCommand } from "./commands.ts";

// Açık bellek komutları ("Bunu hatırla: …", "… unut"): sohbet modeline gitmez ve günlük AI hakkı harcamaz, ama artık
// satır eklemek yerine sohbet aracıyla AYNI yoldan geçer (revizyon + korumalar + sürüm + "Bellek güncellendi" kartı ve
// 24 saat "Geri al"). Kullanıcının kendi sözü olduğu için tur kirliliğinden bağımsızdır: ayrı ve temiz bir tur durumu
// kurulur, dayanak metni yalnız bu mesajdır. Revizyon modeli çağrılamazsa deterministik yol çalışır (service.ts).

const MEMORY_REGISTRY = createToolRegistry(MEMORY_TOOLS);

export type ExplicitMemoryResult =
  | { handled: false }
  | {
      handled: true;
      reply: string;
      status: "completed" | "clarification" | "rejected" | "failed";
      routeType: AIChatRouteType;
      /** Belleğe yazıldıysa (ya da sonucu bilinmiyorsa) kartı. */
      action: ActionView | null;
      changed: boolean;
    };

const REMEMBER_HELP = 'Ne hatırlamamı istediğini net yaz: "Bunu hatırla: kısa ve direkt cevap seviyorum."';
const FORGET_HELP = 'Hangi bilgiyi unutacağımı net yaz. Örnek: "Kısa cevap sevdiğimi unut."';
const FAILED_REPLY = "Bellek işlemini şu an tamamlayamadım. Biraz sonra tekrar dene.";

const REJECTED_REPLIES: Record<string, string> = {
  memory_secret: "Bunu belleğe kaydetmem doğru değil. Şifre, kart ya da kimlik numarası, API anahtarı gibi bilgileri hatırlamam.",
  memory_disabled: "Bellek kapalı. Ayarlar › AI › Lumi'nin belleği'nden açabilirsin.",
  memory_daily_limit: "Bugünkü bellek güncelleme sınırına ulaştın. Yarın yeniden deneyebilirsin.",
  memory_too_long: "Bellek dolu. Ayarlar › AI › Lumi'nin belleği'nden bazı satırları kısaltıp yeniden dene.",
  memory_rejected: "Bunu belleğe bu haliyle yazamıyorum. Kendinle ilgili kalıcı bir bilgi ya da tercih olarak yaz.",
  memory_unsupported: "Bunu belleğe bu haliyle yazamıyorum. Kendinle ilgili kalıcı bir bilgi ya da tercih olarak yaz.",
  invalid_input: "Bu bellek notu fazla uzun. 300 karakterden kısa ve kalıcı bir bilgi olarak yaz.",
};

type ToolPayload = { status?: unknown; error?: unknown; message?: unknown; result?: unknown };

function readPayload(content: unknown): ToolPayload {
  if (typeof content !== "string") return {};
  try {
    const value = JSON.parse(content) as unknown;
    return typeof value === "object" && value !== null ? (value as ToolPayload) : {};
  } catch {
    return {};
  }
}

function summaryOf(result: unknown) {
  const summary = typeof result === "object" && result !== null ? (result as { summary?: unknown }).summary : null;
  return typeof summary === "string" && summary.trim() ? summary.trim() : null;
}

export async function handleExplicitMemoryCommand(params: {
  supabase: ToolDb;
  userId: string;
  message: string;
  threadId: string;
  userMessageId: string | null;
  now?: Date;
}): Promise<ExplicitMemoryResult> {
  const command = detectMemoryCommand(params.message);
  if (command.kind === "none") return { handled: false };

  const remember = command.kind === "remember";
  const content = remember ? command.content : command.query;
  const routeType: AIChatRouteType = remember ? "memory_remember" : "memory_forget";
  const reply = (status: "completed" | "clarification" | "rejected" | "failed", text: string, extra: Partial<{ action: ActionView | null; changed: boolean; routeType: AIChatRouteType }> = {}) =>
    ({
      handled: true as const,
      status,
      reply: text,
      routeType:
        extra.routeType ??
        (status === "completed" ? routeType : status === "clarification" ? "memory_ambiguous" : status === "rejected" ? "memory_rejected" : "validation_error"),
      action: extra.action ?? null,
      changed: extra.changed ?? false,
    });

  if (!content) return reply("clarification", remember ? REMEMBER_HELP : FORGET_HELP);
  if (!params.userMessageId) return reply("failed", FAILED_REPLY);

  const turn = createTurnState({ userTexts: [params.message], memoryCommand: command.kind });
  const outcome = await runToolCall(
    {
      toolUseId: `explicit_memory_${params.userMessageId.slice(0, 8)}`,
      name: MEMORY_TOOL_NAME,
      input: { changes: [{ action: remember ? "remember" : "forget", note: content }] },
    },
    { db: params.supabase, userId: params.userId, now: params.now ?? new Date(), timeZone: TASK_TIME_ZONE, origin: "chat", turn },
    { threadId: params.threadId, userMessageId: params.userMessageId },
    { registry: MEMORY_REGISTRY },
  );

  const payload = readPayload(outcome.toolResult.content);
  const action = outcome.action;

  if (payload.status === "applied" || payload.status === "already_applied") {
    const summary = summaryOf(payload.result);
    const text = summary ?? (remember ? "Belleğime ekledim." : "Bunu bellekten çıkardım.");
    return reply("completed", text, { action, changed: payload.status === "applied" });
  }
  if (payload.status === "undone") return reply("completed", "Bu değişiklik daha önce geri alınmıştı.", { action });
  if (payload.status === "no_change") {
    return remember
      ? reply("completed", "Bunu zaten hatırlıyorum.")
      : reply("clarification", "Bellekte buna uyan bir bilgi bulamadım. Daha net yazarsan silebilirim.");
  }
  if (payload.status === "unknown") {
    return reply("failed", "Bellek işlemi zamanında tamamlanmadı; Ayarlar › AI › Lumi'nin belleği'nden kontrol et.", { action });
  }

  const code = typeof payload.error === "string" ? payload.error : "";
  const rejected = REJECTED_REPLIES[code];
  if (rejected) return reply("rejected", rejected, { action });
  return reply("failed", FAILED_REPLY, { action });
}
