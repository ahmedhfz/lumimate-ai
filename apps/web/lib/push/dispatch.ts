import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import webpush, { type PushSubscription, type RequestOptions } from "web-push";
import type { Database, Json } from "@lumimate/shared";
import {
  classifyPushStatus,
  isAllowedPushEndpoint,
  pushErrorStatus,
  pushSendOptions,
  type PushOutcome,
} from "./delivery";
import { buildPushPayload, isPushKind } from "./payload";

// Gönderici (yalnız sunucu): kuyruktan işi alır (claim_push_deliveries), web-push ile gönderir ve sonucu yazar
// (report_push_deliveries). Veritabanına oturumsuz anon istemciyle ve gönderici sırrıyla gidilir; service-role
// kullanılmaz. Çağıranlar: /api/push/dispatch (pg_cron tick'i) ve /api/push/test (deneme bildirimi).

export type PushDispatchConfig = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  dispatchSecret: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  vapidSubject: string;
};

export type PushDispatchSummary = {
  claimed: number;
  sent: number;
  gone: number;
  retry: number;
  failed: number;
};

export type PushDispatchErrorCode = "unauthorized" | "claim_failed" | "report_failed";

export class PushDispatchError extends Error {
  readonly code: PushDispatchErrorCode;

  constructor(code: PushDispatchErrorCode) {
    super(`push dispatch ${code}`);
    this.name = "PushDispatchError";
    this.code = code;
  }
}

export type PushSender = (
  subscription: PushSubscription,
  payload: string,
  options: RequestOptions,
) => Promise<{ statusCode: number }>;

type ClaimedDelivery = Database["public"]["Functions"]["claim_push_deliveries"]["Returns"][number];

type DeliveryResult = { id: number; outcome: PushOutcome; status: number | null };

const CLAIM_LIMIT = 50;
const MAX_ROUNDS = 5;
const SEND_CONCURRENCY = 10;
const SEND_TIMEOUT_MS = 10_000;
const TIME_BUDGET_MS = 20_000;
const MIN_SECRET_LENGTH = 32;

function clean(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Göndericinin env'i. Biri eksikse null (route 503 döner). VAPID subject `mailto:` ya da `https:` olmalıdır; kişisel
 * e-posta repoya yazılmaz, env'den gelir.
 */
export function readPushDispatchConfig(env: Record<string, string | undefined> = process.env): PushDispatchConfig | null {
  const supabaseUrl = clean(env.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseAnonKey = clean(env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const dispatchSecret = clean(env.PUSH_DISPATCH_SECRET);
  const vapidPublicKey = clean(env.NEXT_PUBLIC_VAPID_PUBLIC_KEY);
  const vapidPrivateKey = clean(env.VAPID_PRIVATE_KEY);
  const vapidSubject = clean(env.VAPID_SUBJECT);

  if (
    !supabaseUrl ||
    !supabaseAnonKey ||
    !dispatchSecret ||
    dispatchSecret.length < MIN_SECRET_LENGTH ||
    !vapidPublicKey ||
    !vapidPrivateKey ||
    !vapidSubject ||
    !/^(mailto:|https:\/\/)/.test(vapidSubject)
  ) {
    return null;
  }

  return { supabaseUrl, supabaseAnonKey, dispatchSecret, vapidPublicKey, vapidPrivateKey, vapidSubject };
}

function createDispatchClient(config: PushDispatchConfig) {
  return createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

async function deliver(row: ClaimedDelivery, config: PushDispatchConfig, send: PushSender): Promise<DeliveryResult> {
  const id = row.delivery_id;
  // Bilinmeyen servis, tür ya da olgu: gönderilmez, kalıcı hata sayılır.
  if (!isAllowedPushEndpoint(row.endpoint) || !isPushKind(row.kind)) return { id, outcome: "failed", status: null };
  const payload = buildPushPayload(row.kind, row.facts);
  if (!payload) return { id, outcome: "failed", status: null };

  try {
    const response = await send(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      JSON.stringify(payload),
      {
        ...pushSendOptions(row.kind, row.ttl_seconds),
        vapidDetails: {
          subject: config.vapidSubject,
          publicKey: config.vapidPublicKey,
          privateKey: config.vapidPrivateKey,
        },
        timeout: SEND_TIMEOUT_MS,
      },
    );
    return { id, outcome: classifyPushStatus(response.statusCode), status: response.statusCode };
  } catch (error) {
    const status = pushErrorStatus(error);
    return { id, outcome: classifyPushStatus(status), status };
  }
}

/**
 * Kuyruktaki işleri gönderir. Her turda en çok 50 iş alınır; tur doluysa ve süre kaldıysa bir tur daha. Endpoint ve
 * anahtarlar loglanmaz (yalnız sayılar ve durum kodları).
 */
export async function dispatchPendingPushes(
  config: PushDispatchConfig,
  deps: { client?: SupabaseClient<Database>; send?: PushSender; now?: () => number } = {},
): Promise<PushDispatchSummary> {
  const client = deps.client ?? createDispatchClient(config);
  const send = deps.send ?? webpush.sendNotification;
  const now = deps.now ?? Date.now;
  const deadline = now() + TIME_BUDGET_MS;
  const summary: PushDispatchSummary = { claimed: 0, sent: 0, gone: 0, retry: 0, failed: 0 };

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const { data, error } = await client.rpc("claim_push_deliveries", {
      p_secret: config.dispatchSecret,
      p_limit: CLAIM_LIMIT,
    });

    if (error) {
      throw new PushDispatchError(error.code === "42501" ? "unauthorized" : "claim_failed");
    }

    const rows = (data ?? []) as ClaimedDelivery[];
    if (rows.length === 0) break;
    summary.claimed += rows.length;

    const results = await mapWithConcurrency(rows, SEND_CONCURRENCY, (row) => deliver(row, config, send));
    const { error: reportError } = await client.rpc("report_push_deliveries", {
      p_secret: config.dispatchSecret,
      p_results: results as unknown as Json,
    });

    if (reportError) throw new PushDispatchError("report_failed");

    for (const result of results) {
      summary[result.outcome] += 1;
      if (result.outcome !== "sent") {
        console.warn("[push] delivery_not_sent", result.outcome, result.status ?? "no_status");
      }
    }

    if (rows.length < CLAIM_LIMIT || now() >= deadline) break;
  }

  return summary;
}
