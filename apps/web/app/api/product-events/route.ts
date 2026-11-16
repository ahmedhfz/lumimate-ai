import { NextResponse } from "next/server";
import { rejectCrossOriginRequest } from "@/lib/security/same-origin";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Ürün olayları. Çerezli oturumla yazar: gövde ve oturumdan sonra, RPC'den önce aynı köken istenir (yoksa 403).

// İstemcinin bildirebileceği türler; track_product_event RPC'sinin kabul ettiği türlerin alt kümesidir.
const allowedEvents = new Set([
  "onboarding_completed",
  "onboarding_draft_submitted",
  "first_task_cta_shown",
  "first_task_cta_clicked",
  "first_task_cta_dismissed",
]);

const blockedMetadataKeys = new Set([
  "answer",
  "answers",
  "preview",
  "raw",
  "raw_answer",
  "raw_answers",
  "raw_message",
  "raw_prompt",
  "email",
  "phone",
  "full_name",
]);
const blockedMetadataKeyFragments = ["answer", "preview", "raw", "prompt", "email", "phone", "full_name", "fullname"];
const emailLikePattern = /[^\s@]+@[^\s@]+\.[^\s@]+/i;
const phoneLikePattern = /(?:\+?\d[\d\s().-]{7,}\d)/;

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasAllowedBodyKeys(value: Record<string, unknown>) {
  return Object.keys(value).every((key) => key === "eventType" || key === "metadata");
}

function isBlockedMetadataKey(key: string) {
  const normalizedKey = key.toLowerCase();
  return blockedMetadataKeys.has(normalizedKey) || blockedMetadataKeyFragments.some((fragment) => normalizedKey.includes(fragment));
}

function isUnsafeMetadataValue(value: string) {
  return emailLikePattern.test(value) || phoneLikePattern.test(value);
}

function sanitizeMetadata(value: unknown) {
  if (!isRecord(value)) {
    return {};
  }

  const metadata: Record<string, string | number | boolean | null> = {};

  for (const [key, rawValue] of Object.entries(value)) {
    const normalizedKey = key.toLowerCase();

    if (isBlockedMetadataKey(normalizedKey) || Object.keys(metadata).length >= 8) {
      continue;
    }

    if (
      typeof rawValue === "string" ||
      typeof rawValue === "number" ||
      typeof rawValue === "boolean" ||
      rawValue === null
    ) {
      if (typeof rawValue === "string" && isUnsafeMetadataValue(rawValue)) {
        continue;
      }

      if (typeof rawValue === "string") {
        metadata[normalizedKey.slice(0, 40)] = rawValue.slice(0, 120);
      } else if (typeof rawValue === "number" || typeof rawValue === "boolean" || rawValue === null) {
        const safeValue = rawValue as number | boolean | null;
        metadata[normalizedKey.slice(0, 40)] = safeValue;
      }
    }
  }

  return metadata;
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!isRecord(body) || !hasAllowedBodyKeys(body)) {
    return errorResponse("Event payload geçersiz.", 400);
  }

  const eventType = typeof body.eventType === "string" ? body.eventType : "";

  if (!allowedEvents.has(eventType)) {
    return errorResponse("Event tipi geçersiz.", 400);
  }

  const supabase = await createClient();
  const { user, error: userError } = await getSessionUser(supabase);

  if (userError || !user) {
    return errorResponse("Oturum bulunamadı.", 401);
  }

  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const { error } = await supabase.rpc("track_product_event", {
    p_event_type: eventType,
    p_metadata: sanitizeMetadata(body?.metadata),
    p_source_platform: "web",
  });

  if (error) {
    console.error("[api/product-events] rpc_failed", error);
    return errorResponse("Event kaydedilemedi.", 400);
  }

  return NextResponse.json({ ok: true });
}
