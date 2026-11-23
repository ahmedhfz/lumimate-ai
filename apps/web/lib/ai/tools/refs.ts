// Tur içi takma kimlikler: model kayıtlara gerçek UUID yerine kısa adlarla (`t1`, `m2`, `w1`, takvim için `e1`, Google
// hesabı için `a1`, Google görev listesi/görevi için `l1`/`g1`) başvurur.
//
// - Gerçek kimlik modele hiç verilmez; yalnız sunucuda (TurnState.refs) ve saklanan `args` içinde kalır.
// - Okuma aracı listelediği her kayıt için `aliasFor(ctx.turn.refs, "task", row.id)` çağırır ve sonuçta bunu gösterir.
//   Aynı kayıt aynı turda hep aynı takma adı alır.
// - Yazma aracı `prepare` içinde `resolveRef(ctx.turn.refs, "task", params.task)` ile çözer; bilinmeyen ya da başka türe
//   ait ad temiz bir `unknown_ref` hatası döner (model önce listelemesi gerektiğini öğrenir).
// - Model UUID uyduramaz: `ref(kind)` doğrulayıcısı yalnız bu biçimi kabul eder; çözülmeyen ad hiçbir kayda ulaşmaz.
// - Takma adlar tura özeldir. Saklanan sonuç sonraki bir turda (aynı mesaj için "Tekrar dene") yeniden modele verilirken
//   `collectRefBindings` / `rebindRefs` ile yeni turun adlarına çevrilir.

import { fail, ok, type Json, type Result } from "./types.ts";

/** Kayıt türü → takma ad öneki. Yeni tür eklenirken önek benzersiz kalmalı (test denetler). */
export const REF_PREFIXES = {
  task: "t",
  meal_entry: "m",
  water_log: "w",
  weight_log: "k",
  food: "f",
  calendar_event: "e",
  calendar: "c",
  google_account: "a",
  google_task_list: "l",
  google_task: "g",
} as const;

export type RefKind = keyof typeof REF_PREFIXES;

const KIND_LABELS: Record<RefKind, string> = {
  task: "görev",
  meal_entry: "öğün kalemi",
  water_log: "su kaydı",
  weight_log: "kilo kaydı",
  food: "kayıtlı öğün",
  calendar_event: "takvim etkinliği",
  calendar: "takvim",
  google_account: "Google hesabı",
  google_task_list: "Google görev listesi",
  google_task: "Google görevi",
};

/** Hata mesajları için türün Türkçe adı ("görev"). */
export function refKindLabel(kind: RefKind): string {
  return KIND_LABELS[kind];
}

/** Her türlü takma ad: 1-3 küçük harf önek + 1-6 haneli sıra (sıfırla başlamaz). */
export const REF_ALIAS_PATTERN = /^([a-z]{1,3})([1-9]\d{0,5})$/;

export type RefTarget = { kind: RefKind; id: string };
export type RefBinding = { alias: string; kind: RefKind; id: string };

export type RefTable = {
  byAlias: Map<string, RefTarget>;
  /** `${kind}:${id}` → takma ad. */
  byTarget: Map<string, string>;
  counters: Map<RefKind, number>;
};

export function createRefTable(): RefTable {
  return { byAlias: new Map(), byTarget: new Map(), counters: new Map() };
}

/** Modelin yazdığı adı karşılaştırılabilir biçime getirir ("T1 " → "t1"). */
export function normalizeRefAlias(value: string): string {
  return value.trim().toLowerCase();
}

/** JSON Schema `pattern` (strict şemada desteklenen basit regex). */
export function refSchemaPattern(kind: RefKind): string {
  return `^${REF_PREFIXES[kind]}[1-9][0-9]*$`;
}

/** Doğrulayıcı için: ad bu türün biçiminde mi (tabloya bakmaz). */
export function isRefAliasOf(kind: RefKind, value: string): boolean {
  const match = REF_ALIAS_PATTERN.exec(normalizeRefAlias(value));
  return match !== null && match[1] === REF_PREFIXES[kind];
}

/** Kaydın bu turdaki takma adı; yoksa sıradaki numarayla oluşturur. Aynı kayıt hep aynı adı alır. */
export function aliasFor(table: RefTable, kind: RefKind, id: string): string {
  const key = `${kind}:${id}`;
  const existing = table.byTarget.get(key);
  if (existing) return existing;

  const next = (table.counters.get(kind) ?? 0) + 1;
  const alias = `${REF_PREFIXES[kind]}${next}`;
  table.counters.set(kind, next);
  table.byAlias.set(alias, { kind, id });
  table.byTarget.set(key, alias);
  return alias;
}

/** Takma adı gerçek kimliğe çözer. Bilinmeyen ya da başka türe ait adda `unknown_ref` döner. */
export function resolveRef(table: RefTable, kind: RefKind, alias: string): Result<string> {
  const normalized = normalizeRefAlias(alias);
  const target = table.byAlias.get(normalized);

  if (!target) {
    return fail(
      "unknown_ref",
      `${normalized || "Kimlik"} bu konuşmada tanımlı değil; önce ilgili ${KIND_LABELS[kind]} kaydını listele.`,
    );
  }

  if (target.kind !== kind) {
    return fail("unknown_ref", `${normalized} bir ${KIND_LABELS[kind]} kimliği değil.`);
  }

  return ok(target.id);
}

/** Adın hedefi (tür + kimlik) ya da null. */
export function lookupRef(table: RefTable, alias: string): RefTarget | null {
  return table.byAlias.get(normalizeRefAlias(alias)) ?? null;
}

function walkStrings(value: Json | undefined, visit: (text: string) => string | void): Json | undefined {
  if (typeof value === "string") {
    const replaced = visit(value);
    return typeof replaced === "string" ? replaced : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => walkStrings(item, visit) as Json);
  }
  if (value && typeof value === "object") {
    const next: { [key: string]: Json | undefined } = {};
    for (const [key, item] of Object.entries(value)) {
      next[key] = walkStrings(item, visit);
    }
    return next;
  }
  return value;
}

/**
 * Sonuçta tek başına değer olarak geçen takma adların bağları (saklamak için). Cümle içinde geçen ad toplanmaz:
 * araçlar takma adı her zaman ayrı bir alan değeri olarak verir (`{ "id": "t1", "title": "..." }`).
 */
export function collectRefBindings(table: RefTable, value: Json): RefBinding[] {
  const bindings = new Map<string, RefBinding>();
  walkStrings(value, (text) => {
    const target = table.byAlias.get(text);
    if (target && !bindings.has(text)) bindings.set(text, { alias: text, ...target });
  });
  return [...bindings.values()];
}

/** Saklanan sonucu bu turun adlarına çevirir: her eski ad, aynı kaydın bu turdaki adıyla değiştirilir. */
export function rebindRefs(table: RefTable, value: Json, bindings: readonly RefBinding[]): Json {
  if (bindings.length === 0) return value;

  const mapping = new Map<string, string>();
  for (const binding of bindings) {
    if (binding.kind in REF_PREFIXES) {
      mapping.set(binding.alias, aliasFor(table, binding.kind, binding.id));
    }
  }

  return walkStrings(value, (text) => mapping.get(text)) as Json;
}

/** DB'den gelen bağ listesini savunmacı okur. */
export function parseRefBindings(value: unknown): RefBinding[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { alias, kind, id } = item as Record<string, unknown>;
    if (typeof alias !== "string" || typeof id !== "string" || typeof kind !== "string" || !(kind in REF_PREFIXES)) {
      return [];
    }
    return [{ alias, kind: kind as RefKind, id }];
  });
}
