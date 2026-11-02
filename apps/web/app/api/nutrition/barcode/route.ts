import { NextResponse } from "next/server";
import { BARCODE_PATTERN, OPEN_FOOD_FACTS_FIELDS, toBarcodeProduct, type BarcodeProduct } from "@/lib/nutrition-reference/open-food-facts";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// Barkod: önce oturum sahibinin kütüphanesi (aynı barkodlu kalem), sonra Open Food Facts. AI çağırmaz, kayıt yapmaz.
// OFF ürün okumada IP başına dakikada ~15 istek sınırı uygular ve tanımlayıcı User-Agent ister.

const OFF_TIMEOUT_MS = 6000;
const OFF_USER_AGENT = "LumiMate/1.0 (https://lumimateai.com)";

type LibraryBarcodeRow = {
  id: string;
  name: string;
  serving_description: string | null;
  serving_grams: number | string | null;
  kcal: number | string;
  protein_g: number | string | null;
  carbs_g: number | string | null;
  fat_g: number | string | null;
};

function fromLibrary(barcode: string, row: LibraryBarcodeRow): BarcodeProduct | null {
  const grams = Number(row.serving_grams);
  if (!Number.isFinite(grams) || grams <= 0) return null;
  const per100 = (value: number | string | null) => Math.round((Number(value ?? 0) * 100 * 10) / grams) / 10;
  const serving = Math.round(grams);
  return {
    barcode,
    name: row.name,
    brand: null,
    // Kütüphanede birim sütunu yok; okutulan içecek "100 ml" porsiyonla saklanır.
    unit: /\bml\b/i.test(row.serving_description ?? "") ? "ml" : "g",
    per100: { kcal: Math.round((Number(row.kcal) * 100) / grams), protein_g: per100(row.protein_g), carbs_g: per100(row.carbs_g), fat_g: per100(row.fat_g) },
    packageAmount: null,
    servingAmount: serving > 0 ? serving : null,
    libraryFoodId: row.id,
  };
}

function offProductName(product: unknown) {
  if (typeof product !== "object" || product === null) return null;
  const record = product as Record<string, unknown>;
  const name = [record.product_name_tr, record.product_name].find((value) => typeof value === "string" && value.trim());
  return typeof name === "string" ? name.trim().slice(0, 120) : null;
}

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code")?.trim() ?? "";

  if (!BARCODE_PATTERN.test(code)) {
    return NextResponse.json({ error: "Barkod 8-14 rakam olmalı." }, { status: 400 });
  }

  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);

  if (!user) {
    return NextResponse.json({ error: "Oturum bulunamadı." }, { status: 401 });
  }

  const { data: libraryRow, error } = await supabase
    .from("foods")
    .select("id, name, serving_description, serving_grams, kcal, protein_g, carbs_g, fat_g")
    .eq("user_id", user.id)
    .eq("barcode", code)
    .maybeSingle();

  if (error) {
    console.error("[api/nutrition/barcode] foods.select", error);
  } else if (libraryRow) {
    const product = fromLibrary(code, libraryRow);
    if (product) return NextResponse.json({ status: "found", product });
  }

  try {
    const response = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OPEN_FOOD_FACTS_FIELDS}`,
      { headers: { "User-Agent": OFF_USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(OFF_TIMEOUT_MS), cache: "no-store" },
    );

    if (response.status === 404) return NextResponse.json({ status: "not_found" });
    if (response.status === 429) {
      return NextResponse.json({ error: "Ürün veritabanı şu an yoğun. Birkaç saniye sonra tekrar dene." }, { status: 503 });
    }
    if (!response.ok) {
      console.error("[api/nutrition/barcode] open_food_facts", response.status);
      return NextResponse.json({ error: "Ürün bilgisi alınamadı. Tekrar dene." }, { status: 502 });
    }

    const body = (await response.json().catch(() => null)) as { status?: number; product?: unknown } | null;
    const offProduct = body?.status === 1 ? toBarcodeProduct(code, body.product) : null;
    // Porsiyonu olmayan kütüphane kalemi OFF değerleriyle gösterilir ama ona bağlanır; istemci kalemi ezmez.
    const product = offProduct && libraryRow ? { ...offProduct, libraryFoodId: libraryRow.id } : offProduct;
    if (product) return NextResponse.json({ status: "found", product });
    // "Listede yok" ile "değerleri eksik" ayrı loglanır (yalnız sonuç; hangisinin baskın olduğu görülsün). Ürün OFF'ta
    // varsa adı döner: etiket okunurken ad ön dolu gelir.
    const status = body?.status === 1 ? "incomplete" : "not_found";
    console.info("[api/nutrition/barcode] miss", status);
    const name = status === "incomplete" ? offProductName(body?.product) : null;
    return NextResponse.json(name ? { status, name } : { status });
  } catch (fetchError) {
    console.error("[api/nutrition/barcode] open_food_facts fetch", fetchError instanceof Error ? fetchError.name : "unknown");
    return NextResponse.json({ error: "Ürün bilgisi alınamadı. Bağlantını kontrol edip tekrar dene." }, { status: 502 });
  }
}
