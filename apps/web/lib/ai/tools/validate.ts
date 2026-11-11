// Elle yazılmış, bileşilebilir girdi doğrulayıcıları (bağımlılık yok). Her doğrulayıcı iki şey taşır:
//   - `parse(value, path)`: modelin ham değerini doğrular ve normalleştirir; hata `invalid_input` + kısa Türkçe mesaj.
//   - `schema`: aynı kuralın Anthropic `input_schema` karşılığı. Strict tool use'ta desteklenmeyen anahtarlar
//     (`minimum`, `maximum`, `minLength`, `maxLength`, `maxItems`, 1'den büyük `minItems`) ŞEMAYA YAZILMAZ; sınır
//     açıklamaya eklenir ("(en fazla 120 karakter)") ve sunucuda `parse` ile uygulanır. Böylece aynı tanım strict ve
//     strict olmayan araçta çalışır, şema ile doğrulama birbirinden kaymaz.
//
// Kullanım:
//   const input = object({
//     title: string({ max: 120, description: "Görev başlığı" }),
//     due: optional(dateKey({ description: "Tarih; yoksa bugün" })),
//     task: ref("task", { description: "Görevin takma kimliği (t1)" }),
//   });
//   const tool = { inputSchema: input.schema, validate: (raw: unknown) => input.parse(raw), ... };
//
// `object` bilinmeyen alanı reddeder. `optional` alan yoksa (ya da null gelirse) sonuçta hiç yer almaz. `nullable`
// null'u değer olarak taşır (ör. "saati kaldır"); strict bütçesinde birleşik tip sayılır, gerekmedikçe kullanmayın.

import { isTaskDateKey, type TaskDateKey } from "@lumimate/shared";
import { isRefAliasOf, normalizeRefAlias, refKindLabel, refSchemaPattern, REF_PREFIXES, type RefKind } from "./refs.ts";
import { fail, ok, type JsonSchema, type Result, type ToolInputSchema } from "./types.ts";

export type Validator<Out> = {
  readonly schema: JsonSchema;
  /** `object` içinde `required` listesine girmez. */
  readonly optional: boolean;
  readonly nullable: boolean;
  parse(value: unknown, path?: string): Result<Out>;
};

export type OptionalValidator<Out> = Validator<Out | undefined> & { readonly optional: true };

export type InferValidator<V> = V extends Validator<infer Out> ? Out : never;

type OptionalKeys<F> = { [K in keyof F]-?: F[K] extends { readonly optional: true } ? K : never }[keyof F];
type RequiredKeys<F> = Exclude<keyof F, OptionalKeys<F>>;
type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type ObjectOutput<F> = Simplify<
  { [K in RequiredKeys<F>]: InferValidator<F[K]> } & { [K in OptionalKeys<F>]?: Exclude<InferValidator<F[K]>, undefined> }
>;

export type ObjectValidator<Out> = Validator<Out> & { readonly schema: ToolInputSchema };

/** `invalid_input` hatası; yol varsa başa eklenir ("title: boş olamaz."). */
export function invalidInput(path: string | undefined, message: string) {
  return fail("invalid_input", path ? `${path}: ${message}` : message);
}

function describe(description: string | undefined, note: string | null) {
  const text = [description?.trim(), note].filter(Boolean).join(" ");
  return text ? { description: text } : {};
}

function make<Out>(schema: JsonSchema, parse: (value: unknown, path: string) => Result<Out>): Validator<Out> {
  return {
    schema,
    optional: false,
    nullable: false,
    parse: (value, path = "") => (value === undefined ? invalidInput(path, "zorunlu alan eksik.") : parse(value, path)),
  };
}

function hasNulChar(text: string) {
  return text.includes("\u0000");
}

// ---------------------------------------------------------------------------------------------------------------------
// Metin
// ---------------------------------------------------------------------------------------------------------------------

export type StringOptions = {
  /** Üst sınır zorunludur: sınırsız metin modele ve DB'ye açık kapı bırakır. */
  max: number;
  /** Varsayılan 1 (boş metin reddedilir). 0 verilirse boş metin "" olarak döner. */
  min?: number;
  description?: string;
  /** false (varsayılan): satır sonları ve art arda boşluklar tek boşluğa iner. true: satırlar korunur, uçlar kırpılır. */
  multiline?: boolean;
};

export function string(options: StringOptions): Validator<string> {
  const min = options.min ?? 1;
  const note = min > 1 ? `(${min}-${options.max} karakter)` : `(en fazla ${options.max} karakter)`;

  return make({ type: "string", ...describe(options.description, note) }, (value, path) => {
    if (typeof value !== "string") return invalidInput(path, "metin olmalı.");
    if (hasNulChar(value)) return invalidInput(path, "geçersiz karakter içeriyor.");

    const text = options.multiline ? value.replace(/\r\n?/g, "\n").trim() : value.replace(/\s+/g, " ").trim();

    if (text.length === 0 && min > 0) return invalidInput(path, "boş olamaz.");
    if (text.length < min) return invalidInput(path, `en az ${min} karakter olmalı.`);
    if (text.length > options.max) return invalidInput(path, `en fazla ${options.max} karakter olabilir.`);
    return ok(text);
  });
}

function foldCases(text: string) {
  const normalized = text.normalize("NFC").trim();
  // Türkçe (İ/ı) ve kök kurallar ayrı katlanır: "HIGH" → "high", "İŞ" → "iş" ikisi de eşleşsin.
  return [normalized.toLocaleLowerCase("tr-TR"), normalized.toLowerCase()];
}

export type EnumOptions = { description?: string; caseSensitive?: boolean };

/** Sabit değerlerden biri; varsayılan büyük/küçük harf duyarsız, sonuç her zaman kanonik değerdir. */
export function enumOf<const T extends readonly [string, ...string[]]>(values: T, options: EnumOptions = {}): Validator<T[number]> {
  return make({ type: "string", enum: [...values], ...describe(options.description, null) }, (value, path) => {
    if (typeof value === "string") {
      if ((values as readonly string[]).includes(value)) return ok(value as T[number]);
      if (!options.caseSensitive) {
        const [trInput, rootInput] = foldCases(value);
        const match = values.find((candidate) => {
          const [trCandidate, rootCandidate] = foldCases(candidate);
          return trCandidate === trInput || rootCandidate === rootInput;
        });
        if (match !== undefined) return ok(match as T[number]);
      }
    }
    return invalidInput(path, `şunlardan biri olmalı: ${values.join(", ")}.`);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Sayı ve mantıksal değer
// ---------------------------------------------------------------------------------------------------------------------

export type NumberOptions = { min: number; max: number; description?: string };

function readNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  // Strict olmayan araçta model sayıyı metin olarak yazabilir ("72,5").
  if (typeof value === "string" && /^\s*-?\d+(?:[.,]\d+)?\s*$/.test(value)) return Number(value.trim().replace(",", "."));
  return null;
}

export function integer(options: NumberOptions): Validator<number> {
  return make({ type: "integer", ...describe(options.description, `(${options.min}-${options.max} arası)`) }, (value, path) => {
    const number = readNumber(value);
    if (number === null || !Number.isInteger(number)) return invalidInput(path, "tam sayı olmalı.");
    if (number < options.min || number > options.max) {
      return invalidInput(path, `${options.min} ile ${options.max} arasında olmalı.`);
    }
    return ok(number);
  });
}

export function number(options: NumberOptions & { /** Ondalık basamak; sonuç buna yuvarlanır. */ decimals?: number }): Validator<number> {
  return make({ type: "number", ...describe(options.description, `(${options.min}-${options.max} arası)`) }, (value, path) => {
    const raw = readNumber(value);
    if (raw === null) return invalidInput(path, "sayı olmalı.");
    const factor = 10 ** (options.decimals ?? 2);
    const rounded = Math.round(raw * factor) / factor;
    if (rounded < options.min || rounded > options.max) {
      return invalidInput(path, `${options.min} ile ${options.max} arasında olmalı.`);
    }
    return ok(rounded);
  });
}

export function boolean(options: { description?: string } = {}): Validator<boolean> {
  return make({ type: "boolean", ...describe(options.description, null) }, (value, path) => {
    if (typeof value === "boolean") return ok(value);
    if (value === "true" || value === "false") return ok(value === "true");
    return invalidInput(path, "true ya da false olmalı.");
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Tarih, saat, takma kimlik
// ---------------------------------------------------------------------------------------------------------------------

/** Takvim günü `YYYY-MM-DD` (`isTaskDateKey`). Göreli tarihleri ("yarın") model `now`/bağlamdaki bugüne göre çevirir. */
export function dateKey(options: { description?: string } = {}): Validator<TaskDateKey> {
  return make({ type: "string", format: "date", ...describe(options.description, "(YYYY-MM-DD)") }, (value, path) => {
    if (typeof value !== "string" || !isTaskDateKey(value.trim())) {
      return invalidInput(path, "YYYY-MM-DD biçiminde geçerli bir tarih olmalı.");
    }
    return ok(value.trim() as TaskDateKey);
  });
}

const TIME_PATTERN = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

/** Günün saati `HH:MM` (24 saat). "9:05" ve "09:05:00" kabul edilir, "09:05" döner. */
export function timeOfDay(options: { description?: string } = {}): Validator<string> {
  return make(
    { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$", ...describe(options.description, "(SS:DD, 24 saat)") },
    (value, path) => {
      const match = typeof value === "string" ? TIME_PATTERN.exec(value.trim()) : null;
      if (!match) return invalidInput(path, "SS:DD biçiminde geçerli bir saat olmalı.");
      return ok(`${match[1].padStart(2, "0")}:${match[2]}`);
    },
  );
}

/** Tur içi takma kimlik (`t1`). Sonuç normalleştirilmiş addır; gerçek kimliğe `resolveRef` ile `prepare` içinde çevrilir. */
export function ref(kind: RefKind, options: { description?: string } = {}): Validator<string> {
  return make({ type: "string", pattern: refSchemaPattern(kind), ...describe(options.description, null) }, (value, path) => {
    if (typeof value !== "string" || !isRefAliasOf(kind, value)) {
      return invalidInput(path, `${REF_PREFIXES[kind]}1 gibi bir ${refKindLabel(kind)} takma kimliği olmalı.`);
    }
    return ok(normalizeRefAlias(value));
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Bileşikler
// ---------------------------------------------------------------------------------------------------------------------

export type ArrayOptions = { max: number; min?: number; description?: string };

export function arrayOf<Out>(item: Validator<Out>, options: ArrayOptions): Validator<Out[]> {
  const min = options.min ?? 0;
  const note = min > 1 ? `(${min}-${options.max} öğe)` : `(en fazla ${options.max} öğe)`;
  // Strict yalnız minItems 0/1'i destekler; daha büyük alt sınır açıklamada ve parse'ta kalır.
  const schema: JsonSchema = { type: "array", items: item.schema, ...(min === 1 ? { minItems: 1 } : {}), ...describe(options.description, note) };

  return make(schema, (value, path) => {
    if (!Array.isArray(value)) return invalidInput(path, "liste olmalı.");
    if (value.length < min) return invalidInput(path, `en az ${min} öğe olmalı.`);
    if (value.length > options.max) return invalidInput(path, `en fazla ${options.max} öğe olabilir.`);

    const items: Out[] = [];
    for (const [index, element] of value.entries()) {
      const parsed = item.parse(element, `${path}[${index}]`);
      if (!parsed.ok) return parsed;
      items.push(parsed.value);
    }
    return ok(items);
  });
}

/** Alan verilmeyebilir. Yoksa (ya da null gelirse ve iç doğrulayıcı null taşımıyorsa) sonuçta yer almaz. */
export function optional<Out>(inner: Validator<Out>): OptionalValidator<Out> {
  return {
    schema: inner.schema,
    optional: true,
    nullable: inner.nullable,
    parse: (value, path = "") => {
      if (value === undefined || (value === null && !inner.nullable)) return ok(undefined);
      return inner.parse(value, path);
    },
  };
}

/** null geçerli bir değerdir (ör. "başlangıç saatini kaldır"). Şemada `anyOf` olur: strict birleşik tip bütçesini harcar. */
export function nullable<Out>(inner: Validator<Out>): Validator<Out | null> {
  const { description, ...innerSchema } = inner.schema;
  const schema: JsonSchema = {
    anyOf: [innerSchema, { type: "null" }],
    ...(typeof description === "string" ? { description } : {}),
  };

  return {
    schema,
    optional: false,
    nullable: true,
    parse: (value, path = "") => {
      if (value === undefined) return invalidInput(path, "zorunlu alan eksik.");
      if (value === null) return ok(null);
      return inner.parse(value, path);
    },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Bilinmeyen alanı reddeden nesne. Kök girdi şeması olarak doğrudan `inputSchema`'ya verilebilir. */
export function object<F extends Record<string, Validator<unknown>>>(
  fields: F,
  options: { description?: string } = {},
): ObjectValidator<ObjectOutput<F>> {
  const keys = Object.keys(fields);
  const required = keys.filter((key) => !fields[key].optional);
  const schema: ToolInputSchema = {
    type: "object",
    properties: Object.fromEntries(keys.map((key) => [key, fields[key].schema])),
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
    ...describe(options.description, null),
  };

  const parse = (value: unknown, path = ""): Result<ObjectOutput<F>> => {
    if (value === undefined) return invalidInput(path, "zorunlu alan eksik.");
    if (!isPlainObject(value)) return invalidInput(path, "nesne olmalı.");

    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(fields, key)) return invalidInput(path, `bilinmeyen alan: ${key}.`);
    }

    const output: Record<string, unknown> = {};
    for (const key of keys) {
      const parsed = fields[key].parse(value[key], path ? `${path}.${key}` : key);
      if (!parsed.ok) return parsed;
      if (parsed.value !== undefined) output[key] = parsed.value;
    }
    return ok(output as ObjectOutput<F>);
  };

  return { schema, optional: false, nullable: false, parse };
}

// ---------------------------------------------------------------------------------------------------------------------
// Saklanan args için küçük okuyucular (parseArgs): DB'den gelen değer modelden değil, `prepare`'den gelir; burada amaç
// sürüm kayması ve bozuk satıra karşı savunmadır.
// ---------------------------------------------------------------------------------------------------------------------

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Gerçek kayıt kimliği (yalnız saklanan args'ta; modelden UUID kabul edilmez). */
export function uuid(): Validator<string> {
  return make({ type: "string", format: "uuid" }, (value, path) =>
    typeof value === "string" && UUID_PATTERN.test(value) ? ok(value.toLowerCase()) : invalidInput(path, "geçersiz kimlik."),
  );
}
