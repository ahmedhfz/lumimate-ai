import { NextResponse } from "next/server";
import { getReferenceIndex } from "@/lib/nutrition-reference/dataset";
import { normalizeSearchQuery, searchFoods } from "@/lib/nutrition-reference/food-search";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session-user";

// "Ne yedin?" kutusunun araması: oturum sahibinin kütüphanesi (foods) ve besin referansı (USDA, Türkçe adlarla).
// AI çağırmaz, kota tüketmez, kayıt yapmaz.

const MAX_LIBRARY_ROWS = 200;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = normalizeSearchQuery(params.get("q"));
  // Tarif malzemesi araması (`raw=1`): malzeme pişmeden tartılır, referansta çiğ hâl öne geçer.
  const preferRaw = params.get("raw") === "1";

  if (!query) {
    return NextResponse.json({ error: "Arama metni 1-60 karakter olmalı." }, { status: 400 });
  }

  const supabase = await createClient();
  const { user } = await getSessionUser(supabase);

  if (!user) {
    return NextResponse.json({ error: "Oturum bulunamadı." }, { status: 401 });
  }

  // Kütüphane küçüktür (kişisel); Türkçe katlamalı eşleşme için satırlar sunucuda süzülür.
  const { data, error } = await supabase
    .from("foods")
    .select("id, name, aliases, serving_description, serving_grams, kcal, protein_g, carbs_g, fat_g, source, recipe_unit")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(MAX_LIBRARY_ROWS);

  if (error) {
    console.error("[api/nutrition/search] foods.select", error);
    return NextResponse.json({ error: "Kütüphane okunamadı. Tekrar dene." }, { status: 500 });
  }

  return NextResponse.json(searchFoods(query, data ?? [], getReferenceIndex(), { preferRaw }));
}
