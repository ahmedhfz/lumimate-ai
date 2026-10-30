// Besin referansında (USDA FoodData Central, Türkçe adlarla) arama ve eşleştirme. Saf fonksiyonlardır;
// veri `dataset.ts` üzerinden yalnız sunucuda yüklenir. Değerler 100 g (içeceklerde ≈100 ml) başınadır.

export type ReferencePortion = { label: string; grams: number };

export type ReferenceFood = {
  id: string;
  /** USDA İngilizce adı; eşleştirmede kullanılır, kullanıcıya gösterilmez. */
  en: string;
  /** Türkçe ad; yalnız Türkçe aramada görünen gıdalarda vardır. */
  tr: string | null;
  aliases: string[];
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  portions: ReferencePortion[];
};

/** foods.json satırı: [id, en, tr, aliases, kcal, protein, carbs, fat, [[etiket, gram], ...]]. */
export type ReferenceRow = [string, string, string | null, string[], number, number, number, number, [string, number][]];

type IndexedFood = {
  food: ReferenceFood;
  /** Türkçe ad ve takma adların katlanmış belirteçleri (arama için). */
  trName: string[];
  /** Türkçe adın ilk virgül bölümü, katlanmış ("Pirinç, beyaz, çiğ" → "pirinc"). */
  trHead: string;
  trAll: Set<string>;
  trPhrases: string[];
  /** İngilizce adın belirteçleri, ilk virgül bölümü (baş sözcük) ayrı. */
  en: Set<string>;
  enHead: string[];
  enCount: number;
};

export type ReferenceIndex = { foods: IndexedFood[]; byId: Map<string, ReferenceFood> };

const TR_FOLD: Record<string, string> = { ç: "c", ğ: "g", ı: "i", i̇: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

/** Küçük harf, Türkçe karakterleri ASCII'ye katlar, harf/rakam dışını boşluğa çevirir: "Pirinç, çiğ" → "pirinc cig". */
export function foldText(text: string) {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/i̇|[çğıöşüâîû]/g, (char) => TR_FOLD[char] ?? char)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const tokens = (text: string) => foldText(text).split(" ").filter(Boolean);

// İngilizce eşleştirmede çoğul ekleri, bağlaçlar ve besin değerini değiştirmeyen USDA ekleri (zenginleştirme, tuz,
// "commercially prepared", "NFS") atılır ("eggs" → "egg"). "made with X"te anlam X'tedir, "made" atılır. "without"
// anlam taşır ("without skin", "without added fat"), yalnız ardından anlamlı sözcük gelmiyorsa ("without added salt")
// atılır.
const EN_STOP = new Set([
  "and", "or", "w", "of", "the", "a", "in", "to", "as", "ns", "nfs", "type", "prepared", "from",
  "enriched", "unenriched", "added", "salt", "commercially", "made",
]);
// Sorgudaki "with" bileşik yemeği işaret eder ("Egg, scrambled, with tomatoes and peppers"): yalnız ardındaki malzeme
// gıdada varsa eşleşmiş sayılır. Yalnız ana malzemeyi içeren gıda kolayca kabul edilmez; "made with egg" de "with oil"e
// puan almaz.
const COMPOUND = "with";

function stemEn(token: string) {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 4 && /(ches|shes|sses|oes)$/.test(token)) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

function enTokens(text: string) {
  const raw = tokens(text);
  return raw
    .filter((token, position) => !EN_STOP.has(token) && !(token === "without" && raw.slice(position + 1).every((next) => EN_STOP.has(next))))
    .map(stemEn);
}
// Sorguda yoksa ayrı bir gıdayı işaret eden sözcükler ("Pizza, no cheese", "Meatballs, meatless"). Eşdeğer sözcük
// sorguda varsa ceza yoktur: "Milk, nonfat" ↔ "... (fat free or skim)", "Cola, diet" ↔ "sugar free".
const NEGATIONS: Record<string, string[]> = {
  no: [],
  meatless: [],
  nonfat: ["skim", "free"],
  free: ["nonfat", "skim", "diet", "sugarless", "lowfat"],
};
// "with X"te X gıdada yoksa (ör. "Egg, fried, with sausage" ↔ "Egg, fried") bileşik yemeğin bir parçası eksiktir.
const MISSING_WITH_PENALTY = 0.3;

// Sorgu "without X" / "no X" diyorsa X'i (ya da karşılığını) içeren gıda başka bir gıdadır: "Salad, tomato and cucumber,
// without dressing" ↔ "... salad made with tomato, cucumber, oil, and vinegar". Türkçe ad tam tutsa da kabul edilmez
// (yağ ayrı kalem olarak yazılmışken iki kez sayılmasın).
const EXCLUDED_INGREDIENTS: Record<string, string[]> = {
  dressing: ["dressing", "oil", "vinegar", "mayonnaise", "vinaigrette"],
  oil: ["oil", "fried", "dressing"],
  fat: ["fat", "oil", "butter", "margarine", "fried"],
  butter: ["butter", "margarine"],
  sugar: ["sugar", "sweetened", "syrup", "honey"],
  sauce: ["sauce", "gravy"],
  cheese: ["cheese"],
  skin: ["skin"],
};

function excludedTokens(query: readonly string[]) {
  const excluded: string[] = [];
  query.forEach((token, position) => {
    const next = query[position + 1];
    if ((token === "without" || token === "no") && next && EXCLUDED_INGREDIENTS[next]) excluded.push(...EXCLUDED_INGREDIENTS[next]);
  });
  return excluded;
}

export function toReferenceFood(row: ReferenceRow): ReferenceFood {
  const [id, en, tr, aliases, kcal, protein, carbs, fat, portions] = row;
  return { id, en, tr, aliases, kcal, protein, carbs, fat, portions: portions.map(([label, grams]) => ({ label, grams })) };
}

export function buildReferenceIndex(rows: readonly ReferenceRow[]): ReferenceIndex {
  const foods = rows.map((row) => {
    const food = toReferenceFood(row);
    const trName = food.tr ? tokens(food.tr) : [];
    const trPhrases = food.tr ? [food.tr, ...food.aliases].map(foldText) : [];
    const en = enTokens(food.en).filter((token) => token !== COMPOUND);

    return {
      food,
      trName,
      trHead: food.tr ? foldText(food.tr.split(",")[0] ?? "") : "",
      trAll: new Set(trPhrases.flatMap((phrase) => phrase.split(" "))),
      trPhrases,
      en: new Set(en),
      enHead: enTokens(food.en.split(",")[0] ?? ""),
      enCount: en.length,
    };
  });

  return { foods, byId: new Map(foods.map((entry) => [entry.food.id, entry.food])) };
}

/**
 * Türkçe arama: her sorgu belirteci Türkçe adın ya da bir takma adın bir sözcüğünün başıyla eşleşmeli ("yum" → "yumurta").
 * Önce adın kendisi, kısa ve sorgunun ilk sözcüğüyle başlayan adlar gelir. Türkçe adı olmayan gıdalar aramada görünmez.
 */
export function searchReference(index: ReferenceIndex, query: string, limit = 8): ReferenceFood[] {
  const queryTokens = tokens(query);
  if (queryTokens.length === 0) return [];
  const folded = queryTokens.join(" ");
  const scored: { food: ReferenceFood; score: number }[] = [];

  for (const entry of index.foods) {
    if (entry.trName.length === 0) continue;
    const words = [...entry.trAll];
    if (!queryTokens.every((token) => words.some((word) => word.startsWith(token)))) continue;

    let score = 0;
    if (entry.trPhrases.includes(folded)) score += 6;
    // "Pirinç, beyaz, çiğ" gibi temel gıda (ilk virgül bölümü sorgunun kendisi) "Pirinç cipsi" gibi bileşik addan önce.
    if (entry.trHead === folded) score += 4;
    if (entry.trName[0] === queryTokens[0]) score += 1;
    if (entry.trName[0]?.startsWith(queryTokens[0])) score += 3;
    else if (entry.trPhrases.some((phrase) => phrase.startsWith(queryTokens[0]))) score += 2;
    score += queryTokens.filter((token) => entry.trName.some((word) => word.startsWith(token))).length;
    score -= entry.trName.length * 0.15;
    scored.push({ food: entry.food, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || (a.food.tr ?? "").localeCompare(b.food.tr ?? "", "tr"))
    .slice(0, limit)
    .map((item) => item.food);
}

/** score sıralama içindir; coverage sorgunun İngilizce belirteçlerinden kaçının gıdada geçtiği (0-1), trExact Türkçe adın tam tutması. */
export type ReferenceMatch = { food: ReferenceFood; score: number; coverage: number; trExact: boolean };

// Eşit puanda önce Foundation (güncel laboratuvar verisi), sonra SR Legacy, sonra FNDDS.
const DATASET_RANK: Record<string, number> = { fd: 0, sr: 1, fn: 2 };
const datasetRank = (food: ReferenceFood) => DATASET_RANK[food.id.slice(0, 2)] ?? 3;

/**
 * AI'ın verdiği USDA tarzı İngilizce tarif ("Egg, whole, cooked, hard-boiled") ve Türkçe adla en yakın gıdaları bulur.
 * Puan: sorgu belirteçlerinin kapsanma oranı ağırlıklı, gıdanın fazladan belirteçleri hafif ceza. Baş sözcük (ilk virgül
 * bölümü) birebir tutarsa ek puan, gıdanın baş sözcüğü başka bir şeyle başlıyorsa ("Sweet potato" ↔ "Potatoes") ceza.
 * Türkçe adı ya da takma adı tam tutan gıdaya güçlü ek puan verilir.
 */
export function matchReference(
  index: ReferenceIndex,
  { queryEn, nameTr }: { queryEn: string; nameTr?: string | null },
  limit = 3,
): ReferenceMatch[] {
  const query = enTokens(queryEn);
  const head = enTokens(queryEn.split(",")[0] ?? "");
  const headKey = head.join(" ");
  const trFolded = nameTr ? foldText(nameTr) : "";
  const trTokens = trFolded ? trFolded.split(" ") : [];
  if (query.length === 0 && !trFolded) return [];
  const excluded = excludedTokens(query);
  const scored: ReferenceMatch[] = [];

  for (const entry of index.foods) {
    const trExact = trFolded !== "" && entry.trPhrases.includes(trFolded);
    // Kısmi Türkçe eşleşme: AI'ın adındaki her sözcük gıdanın Türkçe adında/takma adında bir sözcüğün başı.
    const trWords = [...entry.trAll];
    const trPartial =
      !trExact && trTokens.length > 0 && trTokens.every((token) => trWords.some((word) => word.startsWith(token)));
    const headHit = head.length > 0 && head.every((token) => entry.en.has(token));
    if (!trExact && !trPartial && !headHit) continue;

    const matched = query.filter((token, position) =>
      token === COMPOUND ? entry.en.has(query[position + 1] ?? "") : entry.en.has(token),
    ).length;
    const coverage = query.length ? matched / query.length : 0;
    const precision = entry.enCount ? matched / entry.enCount : 0;
    let score = coverage * 0.75 + precision * 0.25;
    // Sorguda olmayan olumsuzlama ("Pizza, no cheese" ↔ "Pizza, cheese") ayrı bir gıdadır.
    const unexplained = Object.entries(NEGATIONS).some(
      ([token, equivalents]) => entry.en.has(token) && !query.includes(token) && !equivalents.some((equivalent) => query.includes(equivalent)),
    );
    if (unexplained) score -= 0.15;
    const missingWith = query.filter((token, position) => token === COMPOUND && query[position + 1] && !entry.en.has(query[position + 1])).length;
    score -= missingWith * MISSING_WITH_PENALTY;
    if (headKey && entry.enHead.join(" ") === headKey) score += 0.08;
    else if (head.length > 0 && entry.enHead[0] !== head[0] && entry.enHead.includes(head[0])) score -= 0.1;
    if (trExact) score += 0.5;
    // Gıdanın Türkçe adının ne kadarını kapsadığına göre: "Makarna" → "Makarna, haşlanmış" (1/2) > "Makarna salatası, mayonezli" (1/3).
    else if (trPartial) score += 0.3 * Math.min(1, trTokens.length / Math.max(1, entry.trName.length));
    if (entry.food.tr) score += 0.04;
    // Gıda kendisi "no/without" demiyorsa ve sorgunun dışladığı malzemeyi içeriyorsa Türkçe ad bonusunu da siler.
    if (excluded.length > 0 && !entry.en.has("no") && !entry.en.has("without") && excluded.some((token) => entry.en.has(token))) {
      score -= 0.6;
    }
    scored.push({ food: entry.food, score: Math.round(score * 1000) / 1000, coverage, trExact });
  }

  return scored
    .sort((a, b) => b.score - a.score || datasetRank(a.food) - datasetRank(b.food) || a.food.en.length - b.food.en.length)
    .slice(0, limit);
}

/** Otomatik kabul eşiği: altında kalan eşleşme kullanılmaz, kalem AI tahmini olarak kalır. */
export const REFERENCE_MATCH_THRESHOLD = 0.72;
/** Türkçe ad tam tutmuyorsa İngilizce tarifin en az bu kadarı gıdada geçmeli (kısmi Türkçe ad tek başına yetmez). */
export const REFERENCE_MIN_COVERAGE = 0.6;
/**
 * Türkçe ad tam tutsa da İngilizce tarifin en az bu kadarı gıdada geçmeli: "Balık" + "Fish, mackerel, cooked" genel
 * "Fish, NFS"e, "Kola" + "cola, sugar-free" şekerli kolaya bağlanmasın.
 */
export const REFERENCE_MIN_COVERAGE_TR_EXACT = 0.4;

export function isAcceptedMatch(match: ReferenceMatch | undefined): match is ReferenceMatch {
  if (!match || match.score < REFERENCE_MATCH_THRESHOLD) return false;
  return match.coverage >= (match.trExact ? REFERENCE_MIN_COVERAGE_TR_EXACT : REFERENCE_MIN_COVERAGE);
}

export function per100(food: ReferenceFood) {
  return { kcal: food.kcal, protein_g: food.protein, carbs_g: food.carbs, fat_g: food.fat };
}

/** Gram ve 100 g değerinden kalem toplamı; DB hassasiyetine yuvarlanır (kcal tam sayı, makrolar 0,1 g). */
export function totalsFor(values: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }, grams: number) {
  const ratio = grams / 100;
  const round1 = (value: number) => Math.round(value * ratio * 10) / 10;
  return {
    kcal: Math.round(values.kcal * ratio),
    protein_g: round1(values.protein_g),
    carbs_g: round1(values.carbs_g),
    fat_g: round1(values.fat_g),
  };
}
