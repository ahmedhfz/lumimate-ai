import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { addDaysToDateKey, getIstanbulDateKey, type Database } from "@lumimate/shared";
import type { Parsed } from "./capture";
import { IDEMPOTENCY_KEY_PATTERN, PERSONAL_API_LIMITS, isPersonalApiKey } from "./constants";

// Kişisel API route'larının (/api/v1/*) ortak sunucu kuralları: anahtarın okunması, gövde ve istek kimliği denetimi,
// cevap biçimi ve veritabanı hatalarının HTTP'ye çevrilmesi.
//
// Güvenlik: route'lar oturumsuzdur ve köken denetimi yapmaz (çerez taşımazlar; kimlik Authorization başlığındaki
// anahtardır, karşı site bu başlığı ekleyemez). Veritabanına oturumsuz anon istemciyle gidilir (service-role yok);
// anahtar dar RPC'lere olduğu gibi verilir, doğrulama ve hız sınırı veritabanındadır. Anahtar, istek gövdesi ve görev
// metni hiçbir yere loglanmaz; hata günlüğüne yalnız kapsam ve hata kodu yazılır.

export type PersonalApiScope = "tasks" | "water";

export type PersonalApiErrorCode =
  | "not_configured"
  | "unauthorized"
  | "invalid_body"
  | "payload_too_large"
  | "rate_limited"
  | "conflict"
  | "failed";

export type PersonalApiConfig = { supabaseUrl: string; supabaseAnonKey: string };

type DbError = { code?: string | null; details?: string | null } | null | undefined;

function clean(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Supabase adresi ve anon anahtarı (public env). Biri yoksa null: route 503 döner. */
export function readPersonalApiConfig(env: Record<string, string | undefined> = process.env): PersonalApiConfig | null {
  const supabaseUrl = clean(env.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseAnonKey = clean(env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return supabaseUrl && supabaseAnonKey ? { supabaseUrl, supabaseAnonKey } : null;
}

/** Oturumsuz anon istemci: çerez okumaz, oturum saklamaz. */
export function createPersonalApiClient(config: PersonalApiConfig): SupabaseClient<Database> {
  return createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** "Authorization: Bearer <anahtar>". Başlık yoksa ya da anahtar biçimi tutmuyorsa null (veritabanına gidilmez). */
export function readPersonalApiKey(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(header);
  const key = match?.[1];
  return key && isPersonalApiKey(key) ? key : null;
}

/** İsteğe bağlı "Idempotency-Key" başlığı. Yoksa null; biçimi bozuksa hata. */
export function readIdempotencyKey(header: string | null | undefined): Parsed<string | null> {
  if (header === null || header === undefined) return { ok: true, value: null };
  const value = header.trim();
  if (!IDEMPOTENCY_KEY_PATTERN.test(value)) {
    return {
      ok: false,
      message: "Idempotency-Key 8-128 karakter olmalı; yalnız harf, rakam, nokta, alt çizgi, iki nokta ve tire.",
    };
  }
  return { ok: true, value };
}

type BodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413; message: string };

/**
 * Gövdeyi JSON olarak okur (en çok 4 KB). Content-Type şart değildir: otomasyon uygulamaları farklı başlık
 * gönderebilir; kimlik başlıktaki anahtar olduğu için basit form isteği riski yoktur.
 */
export async function readJsonBody(request: Request): Promise<BodyResult> {
  const tooLarge = { ok: false as const, status: 413 as const, message: "Gövde çok büyük (en çok 4 KB)." };
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > PERSONAL_API_LIMITS.bodyMaxBytes) return tooLarge;

  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, status: 400, message: "Gövde okunamadı." };
  }
  if (new TextEncoder().encode(text).length > PERSONAL_API_LIMITS.bodyMaxBytes) return tooLarge;
  if (!text.trim()) return { ok: false, status: 400, message: "Gövde boş; JSON bekleniyor." };

  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, message: "Gövde geçerli JSON değil." };
  }
}

const NO_STORE = { "Cache-Control": "no-store" };

export function apiJson(body: Record<string, unknown>, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

export function apiError(error: PersonalApiErrorCode, message: string, status: number, headers: Record<string, string> = {}) {
  return apiJson({ ok: false, error, message }, status, headers);
}

const UNAUTHORIZED_MESSAGE = "Anahtar geçersiz ya da iptal edilmiş.";

export function unauthorized() {
  return apiError("unauthorized", UNAUTHORIZED_MESSAGE, 401, { "WWW-Authenticate": 'Bearer realm="lumimate"' });
}

/** İstanbul'da gece yarısına kalan saniye (Türkiye 2016'dan beri sabit UTC+3; veritabanı Europe/Istanbul kullanır). */
export function secondsUntilIstanbulMidnight(now: Date = new Date()) {
  const next = addDaysToDateKey(getIstanbulDateKey(now), 1);
  const midnight = Date.parse(`${next}T00:00:00+03:00`);
  return Math.max(1, Math.ceil((midnight - now.getTime()) / 1000));
}

/** RPC hatası → HTTP. Ham veritabanı mesajı dönmez ve loglanmaz; bilinmeyen hatada yalnız kod loglanır. */
export function apiErrorFromDb(scope: PersonalApiScope, error: DbError, now: Date = new Date()) {
  switch (error?.code) {
    case "42501":
      return unauthorized();
    case "54000":
      return error.details === "day"
        ? apiError("rate_limited", `Bugünlük istek sınırı doldu (${PERSONAL_API_LIMITS.requestsPerDay}).`, 429, {
            "Retry-After": String(secondsUntilIstanbulMidnight(now)),
          })
        : apiError("rate_limited", "Çok sık istek; bir dakika sonra tekrar dene.", 429, { "Retry-After": "60" });
    case "22023":
      return apiError("invalid_body", "Değerlerden biri geçersiz; kayıt yapılmadı.", 400);
    case "23505":
      return apiError("conflict", "Bu istek kimliği başka bir kayıtta kullanılmış.", 409);
    default:
      console.error(`[api/v1/${scope}] rpc_failed`, error?.code || "unknown");
      return apiError("failed", "Şu an kaydedilemedi; biraz sonra tekrar dene.", 502);
  }
}

type HandlerContext<T> = {
  client: SupabaseClient<Database>;
  key: string;
  value: T;
  idempotencyKey: string | null;
};

/**
 * Ortak akış: yapılandırma (503) → anahtar biçimi (401) → istek kimliği (400) → gövde (413/400) → iş. Gövde
 * denetimi veritabanından önce yapılır; geçersiz gövde hiçbir kayıt ve sayaç değiştirmez.
 */
export async function handlePersonalApiRequest<T>(
  request: Request,
  scope: PersonalApiScope,
  parse: (body: unknown) => Parsed<T>,
  run: (context: HandlerContext<T>) => Promise<NextResponse>,
) {
  const config = readPersonalApiConfig();
  if (!config) return apiError("not_configured", "Kişisel API şu an kullanılamıyor.", 503);

  const key = readPersonalApiKey(request.headers.get("authorization"));
  if (!key) return unauthorized();

  const idempotency = readIdempotencyKey(request.headers.get("idempotency-key"));
  if (!idempotency.ok) return apiError("invalid_body", idempotency.message, 400);

  const body = await readJsonBody(request);
  if (!body.ok) return apiError(body.status === 413 ? "payload_too_large" : "invalid_body", body.message, body.status);

  const parsed = parse(body.value);
  if (!parsed.ok) return apiError("invalid_body", parsed.message, 400);

  try {
    return await run({ client: createPersonalApiClient(config), key, value: parsed.value, idempotencyKey: idempotency.value });
  } catch (error) {
    // Hata nesnesi istek ayrıntısı taşıyabilir: yalnız adı loglanır.
    console.error(`[api/v1/${scope}] unexpected`, error instanceof Error ? error.name : "unknown");
    return apiError("failed", "Şu an kaydedilemedi; biraz sonra tekrar dene.", 502);
  }
}
