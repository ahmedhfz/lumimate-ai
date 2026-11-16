"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { MealEntryInput, MealFatLevel, MutationResult, NutritionMeal, TaskDateKey } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Button, Chip, IconButton, SectionCaption, Sheet, useToast } from "@/components/ui/glass";
import type { ReferenceOption } from "@/lib/ai/nutrition/grounding";
import { MAX_MEAL_TEXT_LENGTH } from "@/lib/ai/nutrition/limits";
import { getTodayDateKey } from "@/lib/features/date/today-key";
import {
  barcodeLibraryFood,
  composeAddLabel,
  composeDuplicates,
  composeMeals,
  composeSlotView,
  composeTotals,
  DRAFT_STORAGE_PREFIX,
  draftStorageKey,
  fromBarcodeProduct,
  fromLibraryHit,
  fromParsedItem,
  fromRecentFood,
  fromReferenceHit,
  homeSuggestionsView,
  itemMeal,
  looksLikeMealSentence,
  mergeComposeItems,
  parseGrams,
  parseStoredDraft,
  pickRecentFoods,
  pickRecentMeals,
  quickPortions,
  slotAfterAdding,
  toComposeEntries,
  validateCompose,
  withAlternative,
  withFatLevel,
  type ComposeDuplicate,
  type ComposeItem,
  type QuickPortion,
  type RecentMealCombo,
  type RecentMealRow,
  type StoredDraft,
} from "@/lib/features/nutrition/meal-compose";
import type { FoodSearchResult } from "@/lib/nutrition-reference/food-search";
import { BARCODE_PATTERN } from "@/lib/nutrition-reference/open-food-facts";
import { formatDateKey, MEAL_LABELS } from "@/lib/features/nutrition/labels";
import { libraryFocusAfterRemoval, withLibraryFood, withoutLibraryFood } from "@/lib/features/nutrition/library-foods";
import {
  deleteLibraryFood,
  fetchLibraryFoods,
  rememberBarcodeFood,
  restoreLibraryFood,
  type LibraryFoodRecord,
} from "@/lib/features/nutrition/services/client";
import { fetchFatPreferences } from "@/lib/features/nutrition/services/fat-preferences";
import { requestMealParse } from "@/lib/features/nutrition/services/parse";
import { fetchRecentMealRows, RECENT_MEAL_ROW_LIMIT } from "@/lib/features/nutrition/services/recent-meals";
import { requestBarcodeLookup, requestFoodSearch } from "@/lib/features/nutrition/services/search";
import { addedMessage, daysBeforeToday, formatInteger, formatMacroLine } from "@/lib/features/nutrition/view-model";
import { fitTextareaFallback } from "@/lib/field-sizing";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { AnalyzingCard } from "./CameraAnalyzing";
import { MacroSplitTube } from "./MacroSplitTube";
import { MealCamera, type CameraAddition, type CameraMode } from "./MealCamera";
import { MealComposeList } from "./MealComposeList";
import { ComposeSlotPicker, FoodName, LumiNote, StepError } from "./MealAddSteps";
import { useSpeechCapture } from "./use-voice-input";
import styles from "./nutrition.module.css";

/** Beslenme sayfasındaki yöntem kartları: panel bu yöntemle açılır (kamera açılır, dinleme başlar, kutuya ya da
 *  kayıtlı listeye odaklanır). Yoksa panel düz açılır ("+" ve öğün satırlarındaki ekle). */
export type MealAddMethod = "camera" | "voice" | "type" | "saved";

/** `photo`: paylaş menüsünden gelen fotoğraf; kamera onunla açılır ve fotoğraf hemen analize gider. */
export type MealAddRequest = { open: boolean; meal: NutritionMeal; explicit: boolean; method?: MealAddMethod; photo?: File };

/** Panelin dışına bildirilen taslak özeti (ana ekrandaki "Taslak: 3 kalem · 674 kcal" hapı); boşsa null. */
export type MealDraftSummary = { count: number; kcal: number };

type MealAddSheetProps = {
  request: MealAddRequest;
  voiceAvailable: boolean;
  onClose: () => void;
  onSaveEntries: (entries: MealEntryInput[], rawText: string) => Promise<MutationResult<void>>;
  /** Kayıt başarılı: sayfa paneli kapatır ve toast gösterir. */
  onDone: (message: string) => void;
  /** Seçili gün (YYYY-MM-DD): yazı ayrıştırmasında AI bağlamı bu günün kayıtlarından okunur. */
  dayKey: TaskDateKey;
  /** Seçili gün geçmişteyse panelde hangi güne ekleneceği ("Dün için ekleniyor"). */
  dayHint?: string | null;
  /**
   * Taslak değiştikçe çağrılır: kalem sayısı ve toplam kcal; taslak boşalınca ya da kaydedilince null. Panel kapalıyken
   * de (korunan ya da yenilemeden geri yüklenen taslak) bildirir.
   */
  onDraftChange?: (draft: MealDraftSummary | null) => void;
};

type SearchState =
  | { status: "idle" }
  | { status: "loading"; query: string }
  | { status: "ready"; query: string; result: FoodSearchResult }
  | { status: "error"; query: string; error: string };

type RecentMealView = RecentMealCombo & { title: string };

const SEARCH_DELAY_MS = 250;
/** "Kayıtlı öğünler" listesi: barkodla hatırlanan ürünler de burada birikir. */
const SAVED_LIMIT = 50;
const EXAMPLE = "3 haşlanmış yumurta, 100 g çiğ pirinç";
const VISIBLE_SAVED = 5;
// Lumi yazılan ya da söylenen metni ayrıştırırken kartta sırayla görünen adımlar; son adımda durulur.
const PARSE_STEPS = ["Lumi düşünüyor…", "Yiyecekler ayrılıyor…", "Kaloriler hesaplanıyor…"];
// 40 px görünen yuvarlak düğmenin vuruş alanı 44 px'e uzar (satır yüksekliği ve hizası değişmez; DESIGN_SYSTEM ≥44 px).
const HIT_44 = "relative before:absolute before:-inset-[2px] before:content-['']";

// ---------- Taslak saklama: sessionStorage (yalnız bu sekme), kullanıcı + gün anahtarı ----------

function readStoredDraft(key: string) {
  try {
    return parseStoredDraft(window.sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStoredDraft(key: string, draft: StoredDraft | null) {
  try {
    if (draft) window.sessionStorage.setItem(key, JSON.stringify(draft));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Depolama kapalı ya da dolu: taslak yalnız bellekte kalır.
  }
}

/** Aynı sekmede başka hesapla açılmış oturumun taslakları silinir (sağlık verisi başka kullanıcıya kalmasın). */
function removeOtherUsersDrafts(userId: string) {
  try {
    const own = `${DRAFT_STORAGE_PREFIX}${userId}:`;
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(DRAFT_STORAGE_PREFIX) && !key.startsWith(own)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Depolama kapalı.
  }
}

function recentMealTitle(combo: RecentMealCombo, todayKey: string) {
  const back = daysBeforeToday(combo.day, todayKey);
  const day = back === 0 ? "Bugün" : back === 1 ? "Dün" : formatDateKey(combo.day);
  return `${day} · ${MEAL_LABELS[combo.meal]}`;
}

const omitKeys = <T,>(record: Record<string, T>, keys: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.has(key)));

// Öğün ekle (canvas "Öğün ekleme" A + T): tek kutu yazar, arar ve söyler; kamera tabak, barkod ve etiketi tanır.
// Her yöntem aynı taslağa kalem ekler; kalemler aynı ekranda gramla düzeltilir ve tek "…e ekle" ile kaydedilir.
// AI kayıt yapmaz; değerler sunucuda besin referansına bağlanmış gelir.
export function MealAddSheet({ request, voiceAvailable, onClose, onSaveEntries, onDone, dayKey, dayHint = null, onDraftChange }: MealAddSheetProps) {
  // Öğün analizi ve kaydı internet ister: çevrimdışıyken düğmeler devre dışı, nedeni panelde yazar (taslak korunur).
  const canWrite = useCanWriteOnline();
  const [slot, setSlot] = useState<NutritionMeal>(request.meal);
  const [slotExplicit, setSlotExplicit] = useState(request.explicit);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ComposeItem[]>([]);
  const [gramsText, setGramsText] = useState<Record<string, string>>({});
  const [sources, setSources] = useState<Record<string, string>>({});
  // "Son öğünler" kartından eklenen kalemler (kart kimliği → kalem anahtarları): kart ikinci dokunuşta hepsini çıkarır.
  const [combos, setCombos] = useState<Record<string, string[]>>({});
  // "Ayrı kalsın" denen mükerrer kalemler: uyarı yeniden çıkmaz.
  const [keptApart, setKeptApart] = useState<string[]>([]);
  const [notes, setNotes] = useState<string | null>(null);
  const [rawTexts, setRawTexts] = useState<string[]>([]);
  const [parsing, setParsing] = useState<string | null>(null);
  const [parseError, setParseError] = useState("");
  const [search, setSearch] = useState<SearchState>({ status: "idle" });
  const [saved, setSaved] = useState<LibraryFoodRecord[]>([]);
  const [recents, setRecents] = useState<RecentMealRow[]>([]);
  const [recentMeals, setRecentMeals] = useState<RecentMealView[]>([]);
  // Yağ sorusunun hafızası: yemek başına son seçim (yeni soru o seviyeyle açılır). Okunamazsa soru normalden başlar.
  const [fatPreferences, setFatPreferences] = useState<ReadonlyMap<string, MealFatLevel>>(() => new Map());
  const [showAllSaved, setShowAllSaved] = useState(false);
  // "Kayıtlı öğünler" düzenleme kipi: satırlar eklemez, her satırda sil düğmesi çıkar (yanlışlıkla silme olmasın).
  const [editingSaved, setEditingSaved] = useState(false);
  const [savedError, setSavedError] = useState("");
  const [savedLoaded, setSavedLoaded] = useState(false);
  // Açılış yöntemi (kart): yan etkisi (dinleme, odak, kaydırma) panel çizildikten sonra bir kez uygulanır.
  const [pendingMethod, setPendingMethod] = useState<MealAddMethod | null>(null);
  // "Yaz" (ya da ses desteklenmezken "Söyle"): panelin ilk odağı kutudur (Sheet initialFocusRef).
  const [focusInputOnOpen, setFocusInputOnOpen] = useState(false);
  const [focusSaved, setFocusSaved] = useState(false);
  // Kameradan "Numarayı yaz": kutu barkod numarası için sayısal klavyeyle açılır (odak kutudan çıkınca normale döner).
  const [numericEntry, setNumericEntry] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [camera, setCamera] = useState<CameraMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalidKey, setInvalidKey] = useState<string | null>(null);
  // Taslak saklama: oturum sahibinin kimliği ve geri yüklemenin yapıldığı anahtar (yüklemeden önce boş taslak yazılmasın).
  const [userId, setUserId] = useState<string | null>(null);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const keyRef = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Alan panel içeriğiyle birlikte, panelin açılışından bir commit sonra kurulur; açılış effect'i onu henüz bulamaz.
  // Yedek ölçüm bu yüzden alan kurulduğu an da çalışır: taslakla yeniden açılan panelde kutu tek satırda kalmaz.
  const setInputNode = useCallback((node: HTMLTextAreaElement | null) => {
    inputRef.current = node;
    if (node) fitTextareaFallback(node);
  }, []);
  // Ayrıştırma sürerken öğün elle değişirse dönen cevap seçimi ezmesin (async kapanış eski değeri görür).
  const slotExplicitRef = useRef(request.explicit);
  // Ayrıştırma ya da "Gözden geçir" düğmesi kaybolunca odak body'ye değil taslak başlığına gider.
  const draftHeadingRef = useRef<HTMLDivElement>(null);
  const parseAbortRef = useRef<AbortController | null>(null);
  // Barkod numarası araması: istek sürerken ikinci Enter aynı ürünü ikinci kez eklemesin; panel kapanınca iptal edilir.
  const barcodeAbortRef = useRef<AbortController | null>(null);
  // Bu oturumda silinen kayıtlı öğünler: silmeden önce başlamış bir liste okuması onları geri getirmesin.
  const deletedSavedRef = useRef(new Set<string>());
  // Silinen satırın düğmesi kalkınca odak sıradaki satırın sil düğmesine, liste boşaldıysa "Bitti"ye gider.
  const savedDeleteButtonsRef = useRef(new Map<string, HTMLButtonElement>());
  const savedToggleRef = useRef<HTMLButtonElement>(null);
  const onDraftChangeRef = useRef(onDraftChange);
  const { showToast } = useToast();
  const speech = useSpeechCapture();
  const { start: startSpeech, finish: finishSpeech, abort: abortSpeech } = speech;
  const voiceFailed = speech.status === "error";
  // Ses görünümünde odak mikrofon düğmesine gelir (kutudaki küçük mikrofon kalkınca odak body'ye düşmesin).
  const micButtonRef = useRef<HTMLButtonElement>(null);

  const nextKey = () => `k${(keyRef.current += 1)}`;

  // Her açılışta öğün isteğe göre ayarlanır; korunan taslak varken genel "+" (öğünsüz istek) taslağın öğününü bozmaz,
  // öğün satırındaki "+" (elle öğün) her zaman kazanır. Kaydedilmeden kapanan panelin taslağı ve yazısı korunur
  // (yanlışlıkla kapatınca geri gelir); başarılı kayıtta temizlenir. Kapanışta iptal edilen ayrıştırma ve dinleme durumu
  // sıfırlanır, yazı kutuda kaldığı için yeniden gönderilebilir.
  const [seen, setSeen] = useState(request);
  if (seen !== request) {
    setSeen(request);
    // Panel kapanınca kamera da kapanır (kayıt bitince açık kalmasın).
    if (!request.open) setCamera(null);
    if (request.open && !seen.open) {
      if (request.explicit || items.length === 0) {
        setSlot(request.meal);
        setSlotExplicit(request.explicit);
      }
      setError("");
      setParseError("");
      setShowAllSaved(false);
      setEditingSaved(false);
      setSavedError("");
      setParsing(null);
      setVoiceActive(false);
      setNumericEntry(false);
      setFocusSaved(request.method === "saved");
      if (request.method === "saved") {
        setShowAllSaved(true);
        // Kutuda kalan yazı arama görünümüne geçirip kayıtlı listeyi gizlemesin; korunan taslak ise kalır (liste altında).
        setQuery("");
      }
      // Kamera panelin yerine açılır; kapanınca panel (kutu ve taslak) görünür.
      if (request.method === "camera") setCamera("photo");
      const listen = request.method === "voice" && voiceAvailable;
      setPendingMethod(listen ? "voice" : null);
      setFocusInputOnOpen(request.method === "type" || (request.method === "voice" && !listen));
    }
  }

  // Kayıtlı öğünler ve son yenenler (son kalemler ve son öğünler) açılışta okunur (salt okunur, RLS).
  useEffect(() => {
    if (!request.open) {
      parseAbortRef.current?.abort();
      barcodeAbortRef.current?.abort();
      abortSpeech();
      return;
    }
    let cancelled = false;
    const supabase = createClient();
    void fetchFatPreferences(supabase).then((preferences) => {
      if (!cancelled && preferences.status === "ready") setFatPreferences(preferences.data);
    });
    void Promise.all([fetchLibraryFoods(supabase, SAVED_LIMIT), fetchRecentMealRows(supabase)]).then(([library, recent]) => {
      if (cancelled) return;
      if (library.status === "ready") setSaved(library.data.filter((food) => !deletedSavedRef.current.has(food.id)));
      if (recent.status === "ready") {
        const todayKey = getTodayDateKey();
        setRecents(pickRecentFoods(recent.data));
        setRecentMeals(
          pickRecentMeals(recent.data, { excludeDay: dayKey, truncated: recent.data.length >= RECENT_MEAL_ROW_LIMIT }).map((combo) => ({
            ...combo,
            title: recentMealTitle(combo, todayKey),
          })),
        );
      }
      setSavedLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [request.open, abortSpeech, dayKey]);

  useEffect(
    () => () => {
      parseAbortRef.current?.abort();
      barcodeAbortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    slotExplicitRef.current = slotExplicit;
  }, [slotExplicit]);

  // ---------- Taslak saklama ----------
  // Oturum sahibi yerel oturumdan okunur (ağ isteği yok); başka hesabın taslakları temizlenir.
  useEffect(() => {
    let cancelled = false;
    createClient()
      .auth.getSession()
      .then(({ data }) => {
        const id = data.session?.user.id ?? null;
        if (cancelled || !id) return;
        removeOtherUsersDrafts(id);
        setUserId(id);
      })
      .catch(() => {
        // Oturum okunamadı: taslak yalnız bellekte kalır.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const storageKey = userId ? draftStorageKey(userId, dayKey) : null;
  const draftEmpty = items.length === 0;

  // Anahtar (kullanıcı ya da gün) değişince: bellekte taslak yoksa o günün saklanan taslağı geri yüklenir; varsa taslak
  // yeni güne taşınır (gün değişse de taslak korunur, kayıt seçili güne yazılır) ve eski anahtar silinir.
  useEffect(() => {
    if (!storageKey || hydratedKey === storageKey) return;
    if (draftEmpty) {
      const stored = readStoredDraft(storageKey);
      if (stored) {
        keyRef.current = Math.max(keyRef.current, stored.seq);
        setItems(stored.items);
        setGramsText(stored.gramsText);
        setSources(stored.sources);
        setCombos(stored.combos);
        setNotes(stored.notes);
        setRawTexts(stored.rawTexts);
        setSlot(stored.slot);
        setSlotExplicit(stored.slotExplicit);
        setKeptApart(stored.keptApart);
      }
    } else if (hydratedKey) {
      writeStoredDraft(hydratedKey, null);
    }
    setHydratedKey(storageKey);
  }, [storageKey, hydratedKey, draftEmpty]);

  useEffect(() => {
    if (!storageKey || hydratedKey !== storageKey) return;
    writeStoredDraft(
      storageKey,
      items.length === 0
        ? null
        : { v: 1, items, gramsText, sources, combos, notes, rawTexts, slot, slotExplicit, keptApart, seq: keyRef.current },
    );
  }, [storageKey, hydratedKey, items, gramsText, sources, combos, notes, rawTexts, slot, slotExplicit, keptApart]);

  const trimmed = query.trim();
  const sentence = looksLikeMealSentence(trimmed);
  // Barkodun altındaki numara (kamerasız masaüstü ya da okunmayan barkod): kutudan aranır.
  const barcodeNumber = BARCODE_PATTERN.test(trimmed);
  // "Lumi düşünüyor": metin ayrıştırılıyor ya da mikrofona dokunulup bitirildi ve tarayıcı son sonuçları veriyor
  // (ayrıştırma bunun hemen ardından başlar; arada boş an olmasın diye kart dokunuşla açılır). Metin yokken bitirmek
  // "Ses duyulamadı" ile biter; o arada ses görünümü kalır. Kart iki aşamada aynı yerde kalır (adımlar baştan başlamaz).
  const voiceFinishing = voiceActive && (speech.status === "done" || (speech.status === "finishing" && speech.transcript.trim() !== ""));
  const thinking = parsing !== null || voiceFinishing;
  const mode: "voice" | "home" | "barcode" | "sentence" | "search" = voiceActive && !voiceFinishing
    ? "voice"
    : !trimmed || thinking
      ? "home"
      : barcodeNumber
        ? "barcode"
        : sentence
          ? "sentence"
          : "search";

  // Kutu yazıya göre büyür (en fazla 110 px: masaüstünde 5 satır, mobil panelde satır 24 px olduğu için ~4,5 satır;
  // sonrası içinde kayar); ayrıştırma sonrası boşalınca tek satıra döner.
  // Destekleyen tarayıcıda bunu CSS yapar (field-sizing: content, sınırlar alanın sınıflarında). Desteklemeyende ortak
  // yedek ölçüm çalışır: yazı değişince ve düşünürken (temizle düğmesi kalkıp kutu genişler) burada, alan kurulunca
  // (sesten dönüş, panelin açılışı) ref'te ölçülür; boş satır kalmaz.
  useLayoutEffect(() => {
    if (inputRef.current) fitTextareaFallback(inputRef.current);
  }, [query, thinking]);

  // Arama: tek sözcük/öbek yazılırken gecikmeli; yeni yazı eski isteği iptal eder.
  useEffect(() => {
    if (mode !== "search" || trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearch({ status: "loading", query: trimmed });
      requestFoodSearch(trimmed, controller.signal)
        .then((result) =>
          setSearch(result.ok ? { status: "ready", query: trimmed, result: result.data } : { status: "error", query: trimmed, error: result.error }),
        )
        .catch(() => {
          // Yeni yazı ya da kapanış iptal etti.
        });
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mode, trimmed]);

  const appendItems = useCallback((next: ComposeItem[], sourceId?: string) => {
    setItems((current) => [...current, ...next]);
    if (sourceId && next[0]) setSources((current) => ({ ...current, [sourceId]: next[0].key }));
    setError("");
    setInvalidKey(null);
  }, []);

  const removeItems = (keys: readonly string[]) => {
    const gone = new Set(keys);
    setItems((current) => current.filter((item) => !gone.has(item.key)));
    setGramsText((current) => omitKeys(current, gone));
    setSources((current) => Object.fromEntries(Object.entries(current).filter(([, value]) => !gone.has(value))));
    setCombos((current) =>
      Object.fromEntries(
        Object.entries(current)
          .map(([id, comboKeys]) => [id, comboKeys.filter((key) => !gone.has(key))] as const)
          .filter(([, comboKeys]) => comboKeys.length > 0),
      ),
    );
    setKeptApart((current) => current.filter((key) => !gone.has(key)));
    setInvalidKey((current) => (current && gone.has(current) ? null : current));
    // Taslak boşalınca eski ayrıştırma metni ve notu da gider (kayda yanlış raw_input gitmesin).
    if (items.every((item) => gone.has(item.key))) {
      setRawTexts([]);
      setNotes(null);
    }
  };

  const removeItem = (key: string) => removeItems([key]);

  const focusDraft = () => window.requestAnimationFrame(() => draftHeadingRef.current?.focus({ preventScroll: true }));

  // Kutuya odak, imleç metnin sonunda (iptal ya da hatadan sonra metin düzenlenmeye hazır). onlyIfLost: odak başka
  // bir kontroldeyse (ör. ayrıştırma sürerken öğün seçildi) yerinde kalır; yalnız kalkan "Vazgeç"le body'ye düştüyse taşınır.
  const focusInputEnd = (onlyIfLost = false) =>
    window.requestAnimationFrame(() => {
      const area = inputRef.current;
      const active = document.activeElement;
      if (!area || (onlyIfLost && active && active !== document.body)) return;
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    });

  const toggleSource = (sourceId: string, create: () => ComposeItem) => {
    const existing = sources[sourceId];
    if (existing && items.some((item) => item.key === existing)) {
      removeItem(existing);
      return;
    }
    appendItems([create()], sourceId);
  };

  // "Son öğünler" kartı: öğünün bütün kalemleri aynı miktarlarla taslağa eklenir (seçili öğüne); ikinci dokunuş çıkarır.
  const toggleRecentMeal = (combo: RecentMealView) => {
    const present = (combos[combo.id] ?? []).filter((key) => items.some((item) => item.key === key));
    if (present.length > 0) {
      removeItems(present);
      return;
    }
    const added = combo.foods.map((food) => fromRecentFood(food, nextKey()));
    appendItems(added);
    setCombos((current) => ({ ...current, [combo.id]: added.map((item) => item.key) }));
  };

  const chooseSlot = (meal: NutritionMeal) => {
    setSlot(meal);
    setSlotExplicit(true);
  };

  const parseText = async (text: string) => {
    const clean = text.trim().slice(0, MAX_MEAL_TEXT_LENGTH);
    if (!clean) return;
    parseAbortRef.current?.abort();
    const controller = new AbortController();
    parseAbortRef.current = controller;
    setParsing(clean);
    setParseError("");
    // Ayrıştırılan metin kutuda (salt okunur, sönük) görünür kalır; sesle eklemede söylenen metin kutuya yazılır.
    // Başarıda kutu boşalır; hata ya da "Vazgeç"te metin kutuda düzenlenmeye hazırdır.
    setQuery((current) => (current.trim() === clean ? current : clean));

    try {
      const result = await requestMealParse(clean, dayKey, controller.signal);
      if (controller.signal.aborted) return;
      setParsing(null);
      if (!result.ok || result.data.items.length === 0) {
        setParseError(result.ok ? result.data.notes || "Eklenecek yiyecek bulamadım. Biraz daha açık yazar mısın?" : result.error);
        setQuery((current) => current || clean);
        // "Vazgeç" kartla kalktı: odak body'ye düşmesin, metni düzeltmek için kutuya gelir.
        focusInputEnd(true);
        return;
      }
      const added = result.data.items.map((item) => fromParsedItem(item, nextKey(), fatPreferences));
      // Tek öğünlü cevap seçili öğünü Lumi'nin seçimine çeker (çipte işaretli); karışık cevapta kalemler kendi öğünlerine
      // yazılır. Öğün elle seçildiyse (ayrıştırma sürerken de) değişmez.
      setSlot((current) => slotAfterAdding(current, slotExplicitRef.current, added));
      appendItems(added);
      setNotes(result.data.notes);
      setRawTexts((current) => [...current, clean]);
      // Ayrıştırılan metin kutudan kalkar; kutu bir sonraki ekleme için boşalır.
      setQuery((current) => (current.trim() === clean ? "" : current));
      focusDraft();
    } catch {
      // Panel kapandı ya da yeni bir ayrıştırma başladı.
    }
  };

  // Ses: kullanıcı mikrofona dokunup bitirince metin doğrudan ayrıştırılır (tek adım). Sessizlik dinlemeyi bitirmez
  // (use-voice-input). Hata olursa panel yazmaya yönlendirir.
  useEffect(() => {
    if (!voiceActive || speech.status !== "done") return;
    setVoiceActive(false);
    void parseText(speech.transcript);
    // parseText her render'da yeniden oluşur; yalnız dinleme sonucuna tepki verilir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceActive, speech.status, speech.transcript]);

  // Ses görünümü açılınca (ya da bitirme sonuçsuz kalıp düşünme kartından geri dönünce) odak mikrofona gelir.
  const voiceView = mode === "voice";
  useEffect(() => {
    if (voiceView) micButtonRef.current?.focus({ preventScroll: true });
  }, [voiceView]);

  const startVoice = () => {
    setParseError("");
    setVoiceActive(true);
    startSpeech();
  };

  // "Söyle" kartı dinlemeyi açılışta bir kez başlatır. Kartın dokunuşundan hemen sonra çalışır; tarayıcı mikrofon
  // iznini bu dokunuşa bağlar.
  useEffect(() => {
    if (!request.open || pendingMethod !== "voice") return;
    setPendingMethod(null);
    startVoice();
    // startVoice her render'da yeniden oluşur; yalnız açılış yöntemine tepki verilir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.open, pendingMethod]);

  const cancelVoice = (text = "") => {
    abortSpeech();
    setVoiceActive(false);
    if (text) setQuery(text);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  // Düşünme kartındaki "Vazgeç": ayrıştırma isteği iptal edilir (yanıt taslağa düşmez), metin kutuda düzenlenmeye hazır
  // kalır. Ses bitirilirken basılırsa dinleme bırakılır ve o ana kadarki metin kutuya yazılır (ayrıştırma başlamaz).
  const cancelThinking = () => {
    if (parsing === null) {
      abortSpeech();
      setVoiceActive(false);
      if (speech.transcript) setQuery(speech.transcript);
    } else {
      const text = parsing;
      parseAbortRef.current?.abort();
      parseAbortRef.current = null;
      setParsing(null);
      setQuery((current) => (current.trim() ? current : text));
    }
    focusInputEnd();
  };

  const focusInput = () => {
    setQuery("");
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  };

  // Kameradan "Numarayı yaz" (barkod okunmadı ya da kamera izni yok): panel döner, kutu barkod numarası için odaklanır.
  const typeBarcode = () => {
    setCamera(null);
    setQuery("");
    setParseError("");
    setNumericEntry(true);
    setFocusInputOnOpen(true);
  };

  const lookupBarcodeNumber = async (code: string) => {
    // Tek istek: sürerken gelen ikinci Enter (düğme zaten yükleniyor) yok sayılır.
    if (barcodeAbortRef.current) return;
    const controller = new AbortController();
    barcodeAbortRef.current = controller;
    setBarcodeBusy(true);
    setParseError("");
    try {
      const result = await requestBarcodeLookup(code, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setParseError(result.error);
        return;
      }
      if (result.data.status !== "found") {
        setParseError(
          result.data.status === "incomplete"
            ? "Ürün bulundu ama kalori bilgisi yok. Besin değerleri tablosunu kamerayla çekersen Lumi okur."
            : "Bu barkod listede yok. Besin değerleri tablosunu kamerayla çekersen Lumi okur.",
        );
        return;
      }
      appendItems([fromBarcodeProduct(result.data.product, nextKey())]);
      setQuery("");
      setNumericEntry(false);
      focusDraft();
    } catch {
      // Panel kapandı: cevap korunan taslağa eklenmez.
    } finally {
      if (barcodeAbortRef.current === controller) barcodeAbortRef.current = null;
      setBarcodeBusy(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // IME bileşimi (ör. aksan seçimi) sürerken Enter metni onaylar, göndermez. Safari bileşimi bitiren Enter'da
    // isComposing'i false verir; keyCode 229 bunu yakalar.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    // Ayrıştırma sürerken kutu salt okunurdur; Enter aynı isteği iptal edip yeniden göndermez.
    if (thinking) return;
    if (barcodeNumber) void lookupBarcodeNumber(trimmed);
    else if (trimmed) void parseText(trimmed);
  };

  const setGrams = (key: string, text: string) => {
    setGramsText((current) => ({ ...current, [key]: text }));
    const grams = parseGrams(text);
    // Kullanıcının yazdığı gram artık tahmin değildir.
    setItems((current) => current.map((item) => (item.key === key ? { ...item, grams, gramsEstimated: false } : item)));
    setInvalidKey((current) => (current === key ? null : current));
    setError("");
  };

  const chooseAlternative = (key: string, option: ReferenceOption) =>
    setItems((current) => current.map((item) => (item.key === key ? withAlternative(item, option) : item)));

  // Yağ sorusunun cevabı: kalemin kalorisi ve yağı hemen değişir (satır, toplam ve kaydet düğmesi).
  const chooseFatLevel = (key: string, level: MealFatLevel) =>
    setItems((current) => current.map((item) => (item.key === key ? withFatLevel(item, level) : item)));

  // Mükerrer kalem: "Birleştir" ikinciyi ilkine katar (gramlar ya da porsiyonlar toplanır); arama ve "Son öğünler"
  // bağları birleşen kaleme geçer. "Ayrı kalsın" uyarıyı o kalem için kapatır.
  const mergeDuplicate = (duplicate: ComposeDuplicate) => {
    const first = items.find((item) => item.key === duplicate.of);
    const second = items.find((item) => item.key === duplicate.key);
    if (!first || !second) return;
    const merged = mergeComposeItems(first, second);
    setItems((current) => current.flatMap((item) => (item.key === first.key ? [merged] : item.key === second.key ? [] : [item])));
    setGramsText((current) => omitKeys(current, new Set([first.key, second.key])));
    setSources((current) => Object.fromEntries(Object.entries(current).map(([id, key]) => [id, key === second.key ? first.key : key])));
    setCombos((current) =>
      Object.fromEntries(
        Object.entries(current).map(([id, keys]) => [id, [...new Set(keys.map((key) => (key === second.key ? first.key : key)))]]),
      ),
    );
    setInvalidKey((current) => (current === second.key ? null : current));
  };

  const keepApart = (key: string) => setKeptApart((current) => (current.includes(key) ? current : [...current, key]));

  // Kameradan gelen kalemler: "save" taslakla birlikte hemen kaydeder, "draft" taslağa ekleyip kutuya döner,
  // "more" taslağa ekler ve kamerada kalır. Lumi'nin öğün seçimi panelle aynı kuralla uygulanır (slotAfterAdding).
  const addFromCamera = (addition: CameraAddition) => {
    const added = addition.items.map((item) => ({ ...item, key: nextKey() }));
    if (addition.notes) setNotes(addition.notes);
    const target = slotAfterAdding(slot, slotExplicit, added);
    if (target !== slot) setSlot(target);
    if (addition.action === "save") {
      setCamera(null);
      void confirm(added, target);
      return;
    }
    appendItems(added);
    if (addition.action === "draft") {
      setCamera(null);
      focusInput();
    }
  };

  const confirm = async (extra: ComposeItem[] = [], targetSlot: NutritionMeal = slot) => {
    const all = [...items, ...extra];
    // Kameradan gelenler kayıt başarısız olsa ya da başka kayıt sürse de kaybolmasın: önce taslağa eklenir.
    if (extra.length > 0) appendItems(extra);
    if (saving || all.length === 0) return;
    const validation = validateCompose(all);
    if (!validation.ok) {
      setInvalidKey(validation.key);
      setError(validation.error);
      return;
    }
    setSaving(true);
    setError("");
    const entries = toComposeEntries(all, targetSlot, slotExplicit);
    const result = await onSaveEntries(entries, rawTexts.join("\n"));
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Okutulan paketler (ve barkodu bulunamayıp etiketi okunanlar) kütüphaneye barkoduyla eklenir; sonraki okutma
    // anında gelir. Bu kayıt hata verse de öğün kalır.
    const supabase = createClient();
    for (const item of all) {
      const food = barcodeLibraryFood(item);
      if (food) void rememberBarcodeFood(supabase, food);
    }
    const message = addedMessage(
      entries.map((entry) => entry.name),
      entries.map((entry) => entry.meal),
    );
    // Yalnız kaydedilenler çıkar: kayıt sürerken eklenen kalem taslakta kalır.
    const savedKeys = new Set(all.map((item) => item.key));
    setItems((current) => current.filter((item) => !savedKeys.has(item.key)));
    setGramsText((current) => omitKeys(current, savedKeys));
    setSources((current) => Object.fromEntries(Object.entries(current).filter(([, key]) => !savedKeys.has(key))));
    setCombos((current) =>
      Object.fromEntries(
        Object.entries(current)
          .map(([id, keys]) => [id, keys.filter((key) => !savedKeys.has(key))] as const)
          .filter(([, keys]) => keys.length > 0),
      ),
    );
    setKeptApart((current) => current.filter((key) => !savedKeys.has(key)));
    setNotes(null);
    setRawTexts([]);
    setQuery("");
    onDone(message);
  };

  // Kayıtlı öğün silme: satır hemen kalkar, kayıt da hemen silinir. Öğün kalemi silmesi gibi "Geri al" süresince
  // ertelenmez: yanlış okunmuş barkodlu ürün hemen yeniden okutulduğunda, aramada ve Lumi ayrıştırmasında sunucu
  // kütüphanesinden gelmemeli. Hata olursa satır eski yerine döner. "Geri al" ürünü aynı değerlerle yeniden yazar.
  const deleteSaved = async (food: LibraryFoodRecord) => {
    const index = saved.findIndex((item) => item.id === food.id);
    if (index < 0) return;
    const focusId = libraryFocusAfterRemoval(saved, food.id);
    deletedSavedRef.current.add(food.id);
    setSavedError("");
    setSaved((current) => withoutLibraryFood(current, food.id));
    window.requestAnimationFrame(() => {
      const target = (focusId ? savedDeleteButtonsRef.current.get(focusId) : undefined) ?? savedToggleRef.current;
      target?.focus();
    });

    const result = await deleteLibraryFood(createClient(), food.id);
    if (!result.ok) {
      deletedSavedRef.current.delete(food.id);
      setSaved((current) => withLibraryFood(current, food, index));
      setSavedError(result.error);
      return;
    }
    showToast({
      text: `${food.name} kayıtlı öğünlerden silindi`,
      kind: "delete",
      onUndo: () => void restoreSaved(food, index),
    });
  };

  const restoreSaved = async (food: LibraryFoodRecord, index: number) => {
    const result = await restoreLibraryFood(createClient(), food);
    if (!result.ok) {
      showToast({ text: result.error, kind: "info" });
      return;
    }
    setSaved((current) => withLibraryFood(current, result.data, index));
  };

  const toggleSavedEditing = () => {
    setSavedError("");
    setEditingSaved((value) => !value);
    // Liste boşken "Bitti" bölümle birlikte kalkar; odak body'ye değil yazı kutusuna gider.
    if (editingSaved && saved.length === 0) window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const totals = composeTotals(items);
  const meals = composeMeals(items, slot, slotExplicit);
  const mixedMeals = meals.length > 1;
  // Çip, kaydet düğmesi ve kamera düğmesi aynı hesaptan: kalemler gerçekte hangi öğüne yazılacaksa o.
  const slotView = composeSlotView(items, slot, slotExplicit);
  const addLabel = composeAddLabel(items, slot, slotExplicit);
  const duplicates = composeDuplicates(items, slot, slotExplicit, new Set(keptApart));
  const lastDuplicate = duplicates.at(-1) ?? null;
  const lastDuplicateName = lastDuplicate ? (items.find((item) => item.key === lastDuplicate.key)?.name ?? "") : "";
  const searchReady = search.status === "ready" && search.query === trimmed ? search.result : null;
  const searchLoading = mode === "search" && (search.status === "loading" || (search.status !== "ready" && trimmed.length >= 2) || (search.status === "ready" && search.query !== trimmed));
  const visibleSaved = showAllSaved ? saved : saved.slice(0, VISIBLE_SAVED);
  const suggestions = homeSuggestionsView(items.length, thinking, focusSaved);
  const listening = voiceActive && !thinking;
  const draftKcal = totals.kcal;
  const draftCount = items.length;

  // Taslak özeti dışarıya (ana ekrandaki "Taslak" hapı): her değişimde; boşalınca ya da kaydedilince null.
  useEffect(() => {
    onDraftChangeRef.current = onDraftChange;
  }, [onDraftChange]);
  useEffect(() => {
    onDraftChangeRef.current?.(draftCount > 0 ? { count: draftCount, kcal: draftKcal } : null);
  }, [draftCount, draftKcal]);

  // Kalem eklenince taslak sayacı kısa bir "pop" yapar (yeniden bağlanan span animasyonu baştan oynatır).
  const [countSeen, setCountSeen] = useState(draftCount);
  const [popTick, setPopTick] = useState(0);
  if (countSeen !== draftCount) {
    setCountSeen(draftCount);
    if (draftCount > countSeen) setPopTick((tick) => tick + 1);
  }
  const popClass = popTick > 0 ? styles.draftPop : undefined;

  return (
    <>
      <Sheet
        open={request.open && camera === null}
        onClose={onClose}
        title="Öğün ekle"
        ariaLabel="Öğün ekle"
        description={dayHint ?? undefined}
        size="lg"
        initialFocusRef={focusInputOnOpen ? inputRef : undefined}
      >
        <ComposeSlotPicker selected={slotView.selected} lumi={slotView.lumi} onChange={chooseSlot} />

        {/* Tek kutu: yaz (cümle → Lumi ayrıştırır), ara (tek sözcük), söyle, kamera. */}
        <div
          className={cn(
            "relative mt-3 flex items-start gap-2 rounded-[16px] border border-[var(--line)] bg-[var(--tint)] py-2 pl-[14px] pr-2 transition-[border-color,box-shadow] duration-200 focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.14)]",
            listening && "border-[var(--pri)] shadow-[0_0_0_1px_var(--pri)]",
          )}
        >
          <span
            aria-hidden="true"
            className={cn("grid h-10 flex-none place-items-center", listening || thinking ? "text-lm-pri-text" : "text-lm-ink2")}
          >
            {thinking ? (
              <SolarIcon name="stars" variant="duotone" size={20} />
            ) : listening ? (
              <SolarIcon name="microphone" variant="bold" size={20} />
            ) : numericEntry ? (
              <SolarIcon name="barcode" size={20} />
            ) : (
              <SolarIcon name="magnifier" size={20} />
            )}
          </span>
          <label className="min-w-0 flex-1 py-[9px]">
            <span className="sr-only">{numericEntry ? "Barkod numarası" : "Ne yedin? Yaz ya da ara"}</span>
            {voiceActive ? (
              <p aria-live="polite" className={cn("min-h-[22px] text-lm-input [overflow-wrap:anywhere]", thinking && "text-lm-ink2")}>
                {speech.transcript || <span className="text-lm-ink2">{voiceFailed ? "Dinleme durdu" : "Dinliyorum…"}</span>}
              </p>
            ) : (
              <textarea
                ref={setInputNode}
                rows={1}
                value={query}
                maxLength={MAX_MEAL_TEXT_LENGTH}
                enterKeyHint={numericEntry ? "search" : "send"}
                inputMode={numericEntry ? "numeric" : undefined}
                autoComplete="off"
                placeholder={numericEntry ? "Barkod numarası" : "Ne yedin? Yaz ya da ara"}
                readOnly={thinking}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setParseError("");
                }}
                onBlur={() => setNumericEntry(false)}
                onKeyDown={handleKeyDown}
                // En az 1 satır, en çok 110 px (sonrası içte kayar). Genişlik w-full'dan gelir (içerikle oynamaz).
                className={cn(
                  "block max-h-[110px] min-h-[1lh] w-full resize-none overflow-y-auto bg-transparent text-lm-input outline-none [field-sizing:content] placeholder:text-lm-ink2 focus-visible:outline-none",
                  thinking ? "text-lm-ink2" : "text-lm-ink",
                )}
              />
            )}
          </label>
          {!voiceActive && query && !thinking ? (
            <button
              type="button"
              aria-label="Yazdığını temizle"
              onClick={() => {
                setQuery("");
                setParseError("");
                inputRef.current?.focus();
              }}
              className={cn(HIT_44, "grid h-10 w-10 flex-none place-items-center rounded-full text-lm-ink2")}
            >
              <SolarIcon name="close" size={18} />
            </button>
          ) : null}
          {!voiceActive && !query ? (
            <>
              {voiceAvailable ? (
                <button
                  type="button"
                  aria-label="Sesle söyle"
                  onClick={startVoice}
                  className={cn(HIT_44, "lm-press grid h-10 w-10 flex-none place-items-center rounded-full text-lm-ink2")}
                >
                  <SolarIcon name="microphone" size={20} />
                </button>
              ) : null}
              <button
                type="button"
                aria-label="Kamera: tabak fotoğrafı, barkod ya da besin etiketi"
                onClick={() => setCamera("photo")}
                disabled={saving || thinking || !canWrite}
                // Sıvı dolu küçük cam küre: ana ekrandaki Kamera küresiyle aynı (panelin en zengin yolu). Küre taşanı
                // kırptığı için 44 px vuruş alanı düğmede, küre içteki span'de.
                className={cn(HIT_44, "lm-press grid h-10 w-10 flex-none place-items-center rounded-full disabled:opacity-50")}
              >
                <span aria-hidden="true" className={cn("lm-vessel", styles.orb, styles.orbSm, styles.orbFull)}>
                  <SolarIcon name="camera" variant="bold" size={20} />
                </span>
              </button>
            </>
          ) : null}
        </div>
        {parseError ? <StepError>{parseError}</StepError> : null}
        {/* Arama, Lumi analizi, kamera ve kayıt sunucuya gider: çevrimdışıyken devre dışıdır, taslak korunur. */}
        {!canWrite ? <OnlineRequiredNote className="mt-[10px]" text="Öğün analizi ve kayıt için internet gerekli" /> : null}

        <div className="mt-[14px]">
          {mode === "voice" ? (
            <div className="flex flex-col items-center gap-[14px] pt-3">
              {/* Mikrofonun kendisi düğmedir: dinlerken dokunmak o ana kadarki metinle bitirir, hatada yeniden dinler. */}
              <button
                ref={micButtonRef}
                type="button"
                aria-label={voiceFailed ? "Tekrar dinle" : "Dinlemeyi bitir"}
                onClick={voiceFailed ? startVoice : finishSpeech}
                className={cn(styles.micWrap, "lm-press")}
              >
                {speech.status === "listening" ? (
                  <>
                    <span aria-hidden="true" className={styles.micRipple} />
                    <span aria-hidden="true" className={styles.micRipple} />
                  </>
                ) : null}
                <span aria-hidden="true" className={styles.micCore}>
                  <SolarIcon name="microphone" variant="bold" size={30} />
                </span>
              </button>
              <span aria-hidden="true" className={cn(styles.voiceBars, speech.status !== "listening" && styles.voiceIdle)}>
                {Array.from({ length: 7 }, (_, index) => (
                  <span key={index} />
                ))}
              </span>
              {voiceFailed ? (
                <>
                  <StepError>{speech.error}</StepError>
                  <p className="lm-cap text-center">Tekrar dinlemek için mikrofona dokun</p>
                  <Button variant="tint" onClick={() => cancelVoice(speech.transcript)}>
                    Yazarak ekle
                  </Button>
                </>
              ) : (
                <>
                  {/* "Dinliyorum…" kutuda görünür; burada yalnız ekran okuyucuya duyurulur. */}
                  <p role="status" className="sr-only">
                    Dinliyorum…
                  </p>
                  <p className="lm-cap text-center">Bitirince mikrofona dokun</p>
                  <Button variant="ghost" className="-my-[6px]" onClick={() => cancelVoice()}>
                    Vazgeç
                  </Button>
                </>
              )}
            </div>
          ) : null}

          {mode === "barcode" ? (
            <Button fullWidth onClick={() => void lookupBarcodeNumber(trimmed)} loading={barcodeBusy} disabled={!canWrite}>
              <SolarIcon name="barcode" size={20} />
              Barkodu ara
            </Button>
          ) : null}

          {mode === "sentence" ? (
            <Button fullWidth onClick={() => void parseText(trimmed)} disabled={!canWrite}>
              <SolarIcon name="stars" variant="duotone" size={20} />
              Lumi ile ayrıştır
            </Button>
          ) : null}

          {mode === "search" ? (
            <SearchResults
              query={trimmed}
              result={searchReady}
              loading={searchLoading}
              error={search.status === "error" && search.query === trimmed ? search.error : ""}
              sources={sources}
              items={items}
              onParse={() => void parseText(trimmed)}
              onToggleLibrary={(hit) => toggleSource(`lib:${hit.id}`, () => fromLibraryHit(hit, nextKey()))}
              onToggleReference={(hit) => toggleSource(`ref:${hit.id}`, () => fromReferenceHit(hit, nextKey()))}
              onPortion={(key, grams) => setGrams(key, String(grams))}
              onBarcode={() => setCamera("barcode")}
            />
          ) : null}

          {mode === "home" ? (
            <>
              {/* Ana sinyal kart; taslak boşsa altında kalemlerin düşeceği yerin iskeleti. Taslak doluyken yeni kalemler
                  listenin sonuna eklenir, iskelet listenin üstünde yanıltırdı: yalnız kart görünür. */}
              {thinking ? (
                <div className="mb-3 flex flex-col gap-2">
                  <AnalyzingCard tone="light" steps={PARSE_STEPS} detail={null} onCancel={cancelThinking} />
                  {items.length === 0
                    ? [0, 1].map((row) => (
                        // Taslak satırının iskeleti (ad, alt satır, kcal); yalnız yükleme süresince parlar.
                        <div
                          key={row}
                          aria-hidden="true"
                          className={cn("flex min-h-16 items-center gap-3", row > 0 && "border-t border-[var(--line)]")}
                        >
                          <span className="flex min-w-0 flex-1 flex-col gap-2">
                            <span className={cn(styles.skeletonLine, "h-3", row === 0 ? "w-[58%]" : "w-[44%]")} />
                            <span className={cn(styles.skeletonLine, "h-[10px] w-[28%]")} />
                          </span>
                          <span className={cn(styles.skeletonLine, "h-3 w-11 flex-none")} />
                        </div>
                      ))
                    : null}
                </div>
              ) : null}

              {items.length > 0 ? (
                <>
                  {/* Toplam kalori ekle butonunda yazar; başlıkta kalem sayısı ve makrolar. */}
                  <div ref={draftHeadingRef} tabIndex={-1} className="mb-2 flex items-baseline justify-between gap-3 rounded-[8px] px-[2px] outline-none">
                    <SectionCaption>{`${items.length} kalem`}</SectionCaption>
                    <span className="lm-mut text-lm-footnote font-medium">
                      {formatMacroLine(totals.protein_g, totals.carbs_g, totals.fat_g)}
                    </span>
                  </div>
                  {/* Taslağın makro dağılımı: üç sıvılı cam tüp (gramlar üstteki satırda yazar). */}
                  <MacroSplitTube protein={totals.protein_g} carbs={totals.carbs_g} fat={totals.fat_g} legend={false} className="mb-1" />
                  <MealComposeList
                    items={items}
                    gramsText={gramsText}
                    invalidKey={invalidKey}
                    onGrams={setGrams}
                    onRemove={removeItem}
                    onAlternative={chooseAlternative}
                    onFatLevel={chooseFatLevel}
                    onAddMore={focusInput}
                    mealLabel={mixedMeals ? (item) => MEAL_LABELS[itemMeal(item, slot, slotExplicit)] : undefined}
                    duplicates={duplicates}
                    onMerge={mergeDuplicate}
                    onKeepApart={keepApart}
                  />
                  {notes ? <LumiNote text={notes} /> : null}
                </>
              ) : null}
            </>
          ) : null}

          {error ? <StepError>{error}</StepError> : null}

          {/* Kutunun ana görünümündeki öneriler. "Kayıtlı" kartıyla açıldıysa kayıtlı öğünler taslak doluyken de taslağın
              altında kalır; hep aynı yerde render edilir, ilk seçimde liste yeniden kurulmaz (kaydırma yinelenmez). */}
          {mode === "home" && suggestions ? (
            <HomeSuggestions
              savedOnly={suggestions === "saved"}
              recents={recents}
              recentMeals={recentMeals}
              combos={combos}
              saved={visibleSaved}
              savedTotal={saved.length}
              showAllSaved={showAllSaved}
              sources={sources}
              items={items}
              onExample={() => {
                setQuery(EXAMPLE);
                window.requestAnimationFrame(() => inputRef.current?.focus());
              }}
              onRecent={(recent) => toggleSource(`rec:${recent.name}`, () => fromRecentFood(recent, nextKey()))}
              onRecentMeal={toggleRecentMeal}
              onSaved={(food) => toggleSource(`lib:${food.id}`, () => fromLibraryHit(food, nextKey()))}
              onToggleSaved={() => setShowAllSaved((value) => !value)}
              onScanBarcode={() => setCamera("barcode")}
              editing={editingSaved}
              focusSaved={focusSaved}
              savedLoaded={savedLoaded}
              savedError={savedError}
              toggleRef={savedToggleRef}
              deleteButtonsRef={savedDeleteButtonsRef}
              onToggleEditing={toggleSavedEditing}
              onDeleteSaved={(food) => void deleteSaved(food)}
            />
          ) : null}

          {/* Taslak çubuğu ve kaydet düğmesi panelin altına yapışık: aramada ya da uzun taslakta ekran dışında kalmaz. */}
          {items.length > 0 && (mode === "home" || mode === "search" || mode === "sentence") ? (
            <div className={styles.draftDock}>
              {mode === "home" ? (
                <Button fullWidth onClick={() => void confirm()} loading={saving} disabled={thinking || !canWrite}>
                  <span>
                    {`${addLabel} · `}
                    <span key={popTick} className={popClass}>
                      {`${formatInteger(totals.kcal)} kcal`}
                    </span>
                  </span>
                </Button>
              ) : (
                <>
                  {lastDuplicate ? (
                    <div className="-mt-1 mb-2 flex items-center gap-2">
                      <span className="flex min-w-0 flex-1 items-center gap-[6px] text-lm-footnote font-medium text-lm-warn-text">
                        <SolarIcon name="danger-triangle" size={16} className="flex-none" />
                        <span className="min-w-0 truncate">{`${lastDuplicateName} taslakta zaten var`}</span>
                      </span>
                      {lastDuplicate.mergeable ? (
                        <button type="button" className="lm-link -mr-[6px] flex-none" onClick={() => mergeDuplicate(lastDuplicate)}>
                          Birleştir
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      {/* Dar ekranda satır yalnız "·"dan sonra kırılır ("570 / kcal" bölünmez). */}
                      <span key={popTick} className={cn("block text-lm-body font-semibold", popClass)}>
                        <span className="whitespace-nowrap">{`${items.length} kalem ·`}</span>{" "}
                        <span className="whitespace-nowrap">{`${formatInteger(totals.kcal)} kcal`}</span>
                      </span>
                      <span className="lm-mut block truncate text-lm-caption">{items.map((item) => item.name).join(", ")}</span>
                    </span>
                    <Button
                      className="h-12 flex-none px-[18px] max-[359px]:px-4"
                      onClick={() => {
                        setQuery("");
                        focusDraft();
                      }}
                    >
                      Gözden geçir
                    </Button>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {/* Mükerrer kalem eklenince ekran okuyucuya bir kez duyurulur (bölge hep var, metni değişir). */}
          <p role="status" className="sr-only">
            {lastDuplicate ? `${lastDuplicateName} taslakta zaten var` : ""}
          </p>
        </div>
      </Sheet>

      <MealCamera
        mode={camera}
        sharedPhoto={request.open ? (request.photo ?? null) : null}
        slot={slot}
        slotExplicit={slotExplicit}
        draftItems={items}
        fatPreferences={fatPreferences}
        onSlotChange={chooseSlot}
        onTypeBarcode={typeBarcode}
        onModeChange={setCamera}
        onClose={() => setCamera(null)}
        onAdd={addFromCamera}
      />
    </>
  );
}

type SearchResultsProps = {
  query: string;
  result: FoodSearchResult | null;
  loading: boolean;
  error: string;
  sources: Record<string, string>;
  items: ComposeItem[];
  onParse: () => void;
  onToggleLibrary: (hit: FoodSearchResult["library"][number]) => void;
  onToggleReference: (hit: FoodSearchResult["reference"][number]) => void;
  /** Eklenen kalemin hızlı porsiyon çipi: kalemin gramını yazar. */
  onPortion: (key: string, grams: number) => void;
  onBarcode: () => void;
};

function addedItem(sources: Record<string, string>, items: ComposeItem[], sourceId: string) {
  const key = sources[sourceId];
  return key ? (items.find((item) => item.key === key) ?? null) : null;
}

function isAdded(sources: Record<string, string>, items: ComposeItem[], sourceId: string) {
  return addedItem(sources, items, sourceId) !== null;
}

function SearchResults({ query, result, loading, error, sources, items, onParse, onToggleLibrary, onToggleReference, onPortion, onBarcode }: SearchResultsProps) {
  const empty = result !== null && result.library.length === 0 && result.reference.length === 0;

  return (
    <div className="flex flex-col gap-2" aria-busy={loading || undefined}>
      <button
        type="button"
        onClick={onParse}
        className="lm-press flex min-h-[52px] w-full items-center gap-[10px] rounded-[14px] bg-lm-pri-soft px-[14px] py-2 text-left text-lm-ink"
      >
        <SolarIcon name="stars" variant="duotone" size={20} className="flex-none text-lm-pri-text" />
        <span className="min-w-0 flex-1 text-lm-body font-semibold">Lumi ile ekle</span>
        <SolarIcon name="alt-arrow-right" size={16} className="flex-none text-lm-pri-text" />
      </button>

      {loading && !result ? (
        <div aria-hidden="true" className="flex flex-col gap-[6px]">
          {[0, 1, 2].map((index) => (
            <span key={index} className={cn(styles.shimmer, "h-[52px] rounded-[12px]")} style={{ animationDelay: `${index * 100}ms` }} />
          ))}
        </div>
      ) : null}
      {error ? <StepError>{error}</StepError> : null}

      {result && result.library.length > 0 ? (
        <section aria-label="Kütüphanen">
          <SectionCaption className="mb-2 mt-2">Kütüphanen</SectionCaption>
          <ul className="m-0 flex list-none flex-col p-0">
            {result.library.map((hit) => (
              <ResultRow
                key={hit.id}
                name={hit.name}
                sub={hit.serving_description ?? (hit.serving_grams ? `${formatInteger(hit.serving_grams)} g` : "1 porsiyon")}
                kcal={hit.kcal}
                item={addedItem(sources, items, `lib:${hit.id}`)}
                onToggle={() => onToggleLibrary(hit)}
                onPortion={onPortion}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {result && result.reference.length > 0 ? (
        <section aria-label="Genel besinler">
          <div className="mb-2 mt-2 flex items-baseline justify-between gap-3">
            <SectionCaption>Genel besinler</SectionCaption>
            <span className="lm-mut text-lm-footnote font-medium">100 g için</span>
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {result.reference.map((hit) => (
              <ResultRow
                key={hit.id}
                name={hit.name}
                sub=""
                kcal={hit.per100.kcal}
                item={addedItem(sources, items, `ref:${hit.id}`)}
                onToggle={() => onToggleReference(hit)}
                onPortion={onPortion}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {empty ? (
        <p className="mx-1 py-1 text-lm-footnote text-lm-ink2">{`“${query}” listede yok.`}</p>
      ) : null}

      <button
        type="button"
        onClick={onBarcode}
        className="glass-tint lm-press lm-hv mt-1 flex min-h-[52px] w-full items-center gap-[10px] rounded-[14px] px-[14px] py-2 text-left text-lm-ink"
      >
        <SolarIcon name="barcode" size={20} className="flex-none text-lm-ink2" />
        <span className="min-w-0 flex-1 text-lm-body font-medium">Barkodu okut</span>
      </button>
    </div>
  );
}

/** Hızlı porsiyon çipinin metni: sabit miktar "150 g", porsiyon "1 bardak · 158 g". */
function portionLabel(portion: QuickPortion, unit: string) {
  return portion.label === `${portion.grams} ${unit}` ? portion.label : `${portion.label} · ${formatInteger(portion.grams)} ${unit}`;
}

type ResultRowProps = {
  name: string;
  sub: string;
  kcal: number;
  /** Bu sonuçtan taslağa eklenen kalem (yoksa null): eklendiyse altında hızlı porsiyon çipleri çıkar. */
  item: ComposeItem | null;
  onToggle: () => void;
  onPortion: (key: string, grams: number) => void;
};

function ResultRow({ name, sub, kcal, item, onToggle, onPortion }: ResultRowProps) {
  const added = item !== null;
  const portions = item ? quickPortions(item) : [];
  return (
    <li className="py-[6px] [&:not(:first-child)]:border-t [&:not(:first-child)]:border-[var(--line)]">
      <div className="flex min-h-11 items-center gap-[10px]">
        <span className="min-w-0 flex-1">
          <span className="block text-lm-body font-medium [overflow-wrap:anywhere]">
            <FoodName name={name} />
          </span>
          {sub ? <span className="lm-mut block text-lm-caption">{sub}</span> : null}
        </span>
        <span className="flex-none text-right">
          <span className="block text-lm-body font-semibold">{formatInteger(kcal)}</span>
          <span className="lm-mut block text-lm-caption font-medium">kcal</span>
        </span>
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={added}
          aria-label={added ? `${name} eklendi, çıkar` : `${name} ekle`}
          className={cn(
            HIT_44,
            "lm-press grid h-10 w-10 flex-none place-items-center rounded-full",
            // Eklendi: yumuşak yeşil zeminde koyu yeşil tik (beyaz tik --ok üstünde 3:1'in altında kalıyordu; iki temada da okunur).
            added ? "bg-lm-ok-soft text-lm-ok-text" : "bg-lm-pri-soft text-lm-pri-text",
          )}
        >
          <SolarIcon name={added ? "check" : "add"} size={18} />
        </button>
      </div>
      {item && portions.length > 0 ? (
        // Eklenince miktar burada tek dokunuşla seçilir (varsayılan 100 g ya da kütüphane porsiyonu); gram taslakta da yazılır.
        <div role="group" aria-label={`${name} miktarı`} className="mt-1 flex gap-[6px] overflow-x-auto pb-[6px] [scrollbar-width:none]">
          {portions.map((portion) => (
            <Chip
              key={`${portion.label}-${portion.grams}`}
              selected={item.grams !== null && Math.abs(item.grams - portion.grams) < 0.5}
              onClick={() => onPortion(item.key, portion.grams)}
              className="flex-none"
            >
              {portionLabel(portion, item.unit)}
            </Chip>
          ))}
        </div>
      ) : null}
    </li>
  );
}

type HomeSuggestionsProps = {
  /** Yalnız kayıtlı öğünler (taslak doluyken "Kayıtlı" kartıyla açılan panel): örnek ve son yenenler gösterilmez. */
  savedOnly: boolean;
  recents: RecentMealRow[];
  recentMeals: RecentMealView[];
  combos: Record<string, string[]>;
  saved: LibraryFoodRecord[];
  savedTotal: number;
  showAllSaved: boolean;
  sources: Record<string, string>;
  items: ComposeItem[];
  onExample: () => void;
  onRecent: (recent: RecentMealRow) => void;
  onRecentMeal: (combo: RecentMealView) => void;
  onSaved: (food: LibraryFoodRecord) => void;
  onToggleSaved: () => void;
  /** Kayıtlı öğün yokken yol gösteren eylem: barkod kamerası. */
  onScanBarcode: () => void;
  /** Düzenleme kipi: satırlar taslağa eklemez, her satırda sil düğmesi vardır. */
  editing: boolean;
  /** "Kayıtlı" kartıyla açıldı: liste gelince ona kaydırılır; liste boşsa ne birikeceği söylenir. */
  focusSaved: boolean;
  savedLoaded: boolean;
  savedError: string;
  toggleRef: RefObject<HTMLButtonElement | null>;
  deleteButtonsRef: RefObject<Map<string, HTMLButtonElement>>;
  onToggleEditing: () => void;
  onDeleteSaved: (food: LibraryFoodRecord) => void;
};

function recentLabel(recent: RecentMealRow) {
  if (recent.quantity !== null && recent.unit) return `${recent.name} · ${formatInteger(recent.quantity)} ${recent.unit}`;
  return recent.grams !== null ? `${recent.name} · ${formatInteger(recent.grams)} g` : recent.name;
}

function HomeSuggestions({
  savedOnly,
  recents,
  recentMeals,
  combos,
  saved,
  savedTotal,
  showAllSaved,
  sources,
  items,
  onExample,
  onRecent,
  onRecentMeal,
  onSaved,
  onToggleSaved,
  onScanBarcode,
  editing,
  focusSaved,
  savedLoaded,
  savedError,
  toggleRef,
  deleteButtonsRef,
  onToggleEditing,
  onDeleteSaved,
}: HomeSuggestionsProps) {
  const savedHeadingId = useId();
  const recentMealsHeadingId = useId();
  const savedRef = useRef<HTMLDivElement>(null);
  const scrolledRef = useRef(false);

  useEffect(() => {
    if (!focusSaved) {
      scrolledRef.current = false;
      return;
    }
    if (!savedLoaded || scrolledRef.current) return;
    scrolledRef.current = true;
    window.requestAnimationFrame(() => savedRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }, [focusSaved, savedLoaded]);

  return (
    <>
      {savedOnly ? null : (
        <button
          type="button"
          onClick={onExample}
          className="glass-tint lm-press lm-hv flex min-h-12 w-full items-center gap-[10px] rounded-[14px] px-[14px] py-[10px] text-left text-lm-footnote font-medium text-lm-ink2"
        >
          <SolarIcon name="stars" variant="duotone" size={20} className="flex-none text-lm-pri-text" />
          <span className="flex-1">
            Örnek: <span className="text-lm-ink">{`“${EXAMPLE}”`}</span>
          </span>
        </button>
      )}

      {recents.length > 0 && !savedOnly ? (
        <>
          <SectionCaption className="mt-[18px]">Son yediklerin</SectionCaption>
          <div className="-mx-[18px] mt-2 flex gap-[6px] overflow-x-auto px-[18px] [scrollbar-width:none]">
            {recents.map((recent) => {
              const added = isAdded(sources, items, `rec:${recent.name}`);
              const label = recentLabel(recent);
              return (
                <button
                  key={recent.name}
                  type="button"
                  aria-pressed={added}
                  aria-label={added ? `${label} eklendi, çıkar` : `${label} ekle`}
                  onClick={() => onRecent(recent)}
                  className="lm-chip glass-tint lm-hv flex flex-none items-center gap-[6px]"
                >
                  <SolarIcon name={added ? "check" : "add"} size={16} className={added ? "text-lm-ok-text" : "text-lm-pri-text"} />
                  {label}
                </button>
              );
            })}
          </div>
        </>
      ) : null}

      {/* Son günlerin öğünleri: tek dokunuşla bütün kalemler aynı miktarlarla taslağa (seçili öğüne) eklenir. */}
      {recentMeals.length > 0 && !savedOnly ? (
        <>
          <SectionCaption id={recentMealsHeadingId} className="mt-[18px]">
            Son öğünler
          </SectionCaption>
          <ul aria-labelledby={recentMealsHeadingId} className="m-0 mt-1 flex list-none flex-col p-0">
            {recentMeals.map((combo) => {
              const added = (combos[combo.id] ?? []).some((key) => items.some((item) => item.key === key));
              const names = combo.foods.map((food) => food.name).join(", ");
              return (
                <li key={combo.id} className="[&:not(:first-child)]:border-t [&:not(:first-child)]:border-[var(--line)]">
                  <button
                    type="button"
                    aria-pressed={added}
                    aria-label={`${combo.title}: ${names}, ${formatInteger(combo.kcal)} kcal. ${added ? "Eklendi, çıkar" : "Ekle"}`}
                    onClick={() => onRecentMeal(combo)}
                    className="lm-press flex min-h-[56px] w-full items-center gap-[10px] py-2 text-left text-lm-ink"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-lm-body font-medium">{combo.title}</span>
                      <span className="lm-mut truncate text-lm-caption">{names}</span>
                    </span>
                    <span className="flex-none whitespace-nowrap text-lm-footnote font-semibold">{formatInteger(combo.kcal)} kcal</span>
                    <span aria-hidden="true" className="-mr-[6px] grid h-[34px] w-[34px] flex-none place-items-center rounded-full">
                      {added ? (
                        <SolarIcon name="check-circle" variant="bold" size={22} className="text-lm-ok-text" />
                      ) : (
                        <SolarIcon name="add-circle" size={22} className="text-lm-pri-text" />
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      {focusSaved && savedLoaded && savedTotal === 0 && !editing ? (
        <div ref={savedRef} className="mt-[18px] scroll-mt-4">
          <SectionCaption>Kayıtlı öğünler</SectionCaption>
          <p className="lm-mut mt-1 text-lm-footnote">Barkodunu okuttuğun paketli ürünler burada birikir, sonra tek dokunuşla eklenir.</p>
          <Button variant="tint" className="mt-3" onClick={onScanBarcode}>
            <SolarIcon name="barcode" size={20} />
            Barkod okut
          </Button>
        </div>
      ) : null}

      {savedTotal > 0 || editing ? (
        <>
          {/* Başlık satırı 44 px: "Düzenle"nin vuruş alanı listedeki ilk satırın üstüne taşmaz (yanlış dokunuş olmasın). */}
          <div ref={savedRef} className="mt-1 flex min-h-11 scroll-mt-4 items-center justify-between gap-3">
            <SectionCaption id={savedHeadingId}>Kayıtlı öğünler</SectionCaption>
            <button ref={toggleRef} type="button" aria-describedby={savedHeadingId} onClick={onToggleEditing} className="lm-link -mr-[6px]">
              {editing ? "Bitti" : "Düzenle"}
            </button>
          </div>
          {savedTotal === 0 ? <p className="lm-mut mx-1 text-lm-footnote">Kayıtlı öğün kalmadı.</p> : null}
          {saved.length > 0 ? (
            <ul aria-labelledby={savedHeadingId} className="m-0 flex list-none flex-col p-0">
              {saved.map((food) => {
                const added = isAdded(sources, items, `lib:${food.id}`);
                const summary = (
                  <>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-lm-body font-medium [overflow-wrap:anywhere]">{food.name}</span>
                      {food.serving_description ? (
                        <span className="lm-mut truncate text-lm-caption">{food.serving_description}</span>
                      ) : null}
                    </span>
                    <span className="flex-none whitespace-nowrap text-lm-footnote font-semibold">{formatInteger(food.kcal)} kcal</span>
                  </>
                );
                return (
                  <li key={food.id} className="[&:not(:first-child)]:border-t [&:not(:first-child)]:border-[var(--line)]">
                    {editing ? (
                      // Düzenlerken satır eklemez; tek eylem sil (sağdaki düğme, ekle simgesiyle aynı yerde).
                      <div className="flex min-h-[56px] w-full items-center gap-[10px] py-1 text-lm-ink">
                        {summary}
                        <IconButton
                          ref={(node: HTMLButtonElement | null) => {
                            if (node) deleteButtonsRef.current.set(food.id, node);
                            else deleteButtonsRef.current.delete(food.id);
                          }}
                          variant="plain"
                          label={`${food.name} kaydını sil`}
                          onClick={() => onDeleteSaved(food)}
                          className="-mr-[10px] flex-none text-lm-rose-text"
                        >
                          <SolarIcon name="trash-bin-minimalistic" size={19} />
                        </IconButton>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-pressed={added}
                        aria-label={`${food.name}, ${formatInteger(food.kcal)} kcal. ${added ? "Eklendi, çıkar" : "Ekle"}`}
                        onClick={() => onSaved(food)}
                        className="lm-press flex min-h-[56px] w-full items-center gap-[10px] py-2 text-left text-lm-ink"
                      >
                        {summary}
                        <span aria-hidden="true" className="-mr-[6px] grid h-[34px] w-[34px] flex-none place-items-center rounded-full">
                          {added ? (
                            <SolarIcon name="check-circle" variant="bold" size={22} className="text-lm-ok-text" />
                          ) : (
                            <SolarIcon name="add-circle" size={22} className="text-lm-pri-text" />
                          )}
                        </span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {savedError ? <StepError>{savedError}</StepError> : null}
          {savedTotal > VISIBLE_SAVED ? (
            <Button variant="ghost" className="mt-1" onClick={onToggleSaved}>
              {showAllSaved ? "Daha az göster" : `Tümünü göster (${savedTotal})`}
            </Button>
          ) : null}
        </>
      ) : null}
    </>
  );
}
