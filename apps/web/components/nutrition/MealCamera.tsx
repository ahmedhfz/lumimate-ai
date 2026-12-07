"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import type { MealFatLevel, NutritionMeal } from "@lumimate/shared";
import { SolarIcon } from "@/components/icons/solar";
import { Button, useOverlayLayer } from "@/components/ui/glass";
import type { LabelParseResult } from "@/lib/ai/nutrition/label-parser";
import {
  composeAddLabel,
  composeSlotView,
  composeTotals,
  fromBarcodeProduct,
  fromLabel,
  fromParsedItem,
  parseGrams,
  slotAfterAdding,
  withAlternative,
  withFatLevel,
  type ComposeItem,
} from "@/lib/features/nutrition/meal-compose";
import { requestLabelParse, requestPlateParse } from "@/lib/features/nutrition/services/parse";
import { requestBarcodeLookup } from "@/lib/features/nutrition/services/search";
import { formatInteger, formatMacroGrams } from "@/lib/features/nutrition/view-model";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import { AnalyzingCard, AnalyzingFrame } from "./CameraAnalyzing";
import { createBarcodeReader, useCameraStream, type BarcodeReader } from "./camera-helpers";
import { prepareLabelImage } from "./label-image";
import { MacroSplitTube } from "./MacroSplitTube";
import { ComposeSlotPicker, StepError } from "./MealAddSteps";
import { MealComposeList } from "./MealComposeList";
import styles from "./nutrition.module.css";

export type CameraMode = "photo" | "barcode" | "label";

/** "save": taslakla birlikte hemen kaydet; "draft": taslağa ekle ve kutuya dön; "more": taslağa ekle, kamerada kal. */
export type CameraAddition = { items: ComposeItem[]; notes: string | null; action: "save" | "draft" | "more" };

type MealCameraProps = {
  mode: CameraMode | null;
  /**
   * Paylaş menüsünden gelen fotoğraf: kamera açılmadan (izin sorulmadan) donmuş kare olarak gösterilir ve analize gider.
   * Çevrimdışıyken bağlantı gelene kadar bekler. Her dosya bir kez kullanılır.
   */
  sharedPhoto?: File | null;
  /** Paneldeki öğün seçimi: kaydet düğmesi ve öğün çipleri panelle aynı hesaptan (gerçekten yazılacak öğün). */
  slot: NutritionMeal;
  slotExplicit: boolean;
  /** Panelde bekleyen taslak: "Kaydet" onunla birlikte yazar (etiket, toplam kalori ve kalem sayısı için). */
  draftItems: readonly ComposeItem[];
  /** Yağ sorusunun hafızası (yemek başına son seçim): tabak sonucundaki soru o seviyeyle açılır. */
  fatPreferences?: ReadonlyMap<string, MealFatLevel>;
  /** Sonuç kartında öğün elle seçildi (panelde de seçili olur, bütün kalemler o öğüne yazılır). */
  onSlotChange: (meal: NutritionMeal) => void;
  /** "Numarayı yaz": kamera kapanır, panelin kutusu barkod numarası için odaklanır. */
  onTypeBarcode: () => void;
  onModeChange: (mode: CameraMode) => void;
  onClose: () => void;
  onAdd: (addition: CameraAddition) => void;
};

type Phase =
  | { status: "live" }
  | { status: "waiting" }
  | { status: "busy"; steps: string[]; detail: string | null }
  | { status: "result"; items: ComposeItem[]; notes: string | null; label: LabelParseResult | null; barcode: string | null }
  | { status: "missing"; barcode: string; incomplete: boolean; name: string | null }
  | { status: "error"; error: string };

const MODES: { mode: CameraMode; label: string }[] = [
  { mode: "photo", label: "Fotoğraf" },
  { mode: "barcode", label: "Barkod" },
  { mode: "label", label: "Etiket" },
];

const HINTS: Record<CameraMode, string> = {
  photo: "Tabağın tamamı kadrajda olsun",
  barcode: "Barkodu çerçeveye hizala",
  label: "Besin değerleri tablosunu çerçeveye al",
};

const FRAME_SIZE: Record<CameraMode, string> = {
  photo: "h-[min(92vw,420px)] w-[min(92vw,420px)]",
  barcode: "h-[150px] w-[min(78vw,320px)]",
  label: "h-[min(70vh,420px)] w-[min(70vw,300px)]",
};

// Analiz sürerken kartta sırayla görünen adımlar; son adımda durulur.
const BUSY_STEPS: Record<"photo" | "label", string[]> = {
  photo: ["Lumi tabağa bakıyor…", "Yiyecekler ayrılıyor…", "Porsiyonlar ölçülüyor…", "Kaloriler hesaplanıyor…"],
  label: ["Lumi etiketi okuyor…", "Değerler çıkarılıyor…", "Porsiyon hesaplanıyor…"],
};

const SCAN_INTERVAL_MS = 250;
const SAME_CODE_COOLDOWN_MS = 3000;

// Öğün kamerası (canvas "B"): tam ekran, arka kamera. Fotoğraf → Lumi tabaktaki kalemleri ayırır ve gram tahmin eder;
// Barkod → kütüphane, sonra Open Food Facts; Etiket → Lumi besin tablosunu okur. Sonuç aynı düzenlenebilir satırlarla
// gelir; doğrudan kaydedilir ya da taslağa eklenir. Kamera açılmazsa galeriden fotoğraf seçilir.
export function MealCamera({
  mode,
  sharedPhoto = null,
  slot,
  slotExplicit,
  draftItems,
  fatPreferences,
  onSlotChange,
  onTypeBarcode,
  onModeChange,
  onClose,
  onAdd,
}: MealCameraProps) {
  const open = mode !== null;
  // Analiz geri çağrısı tercihler değişince yeniden kurulmasın (paylaşılan fotoğraf effect'i ona bağlı): ref'ten okunur.
  const fatPreferencesRef = useRef(fatPreferences);
  useEffect(() => {
    fatPreferencesRef.current = fatPreferences;
  }, [fatPreferences]);
  const [phase, setPhase] = useState<Phase>({ status: "live" });
  const [gramsText, setGramsText] = useState<Record<string, string>>({});
  const [labelName, setLabelName] = useState("");
  // Çekilen ya da seçilen fotoğraf: analiz ve sonuç boyunca canlı görüntünün yerine donmuş kare olarak kalır.
  const [shot, setShot] = useState<string | null>(null);
  // Paylaşılan fotoğraf: tutulduğu sürece kamera açılmaz; "Tekrar çek" ya da kapanış bırakır. `started` analizin bir
  // kez başladığını söyler (bağlantı gidip gelince yeniden gönderilmez).
  const [seenShared, setSeenShared] = useState<File | null>(null);
  const [held, setHeld] = useState<{ file: File; started: boolean } | null>(null);
  if (sharedPhoto !== seenShared) {
    setSeenShared(sharedPhoto);
    if (sharedPhoto) setHeld({ file: sharedPhoto, started: false });
  }
  const canAnalyze = useCanWriteOnline();
  const { videoRef, status, capture } = useCameraStream(open && held === null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const keyRef = useRef(0);
  const readerRef = useRef<Promise<BarcodeReader> | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Son aranan barkod: "Bir tane daha" sonrası kadrajda kalan aynı kod hemen tekrar eklenmesin.
  const lastScanRef = useRef<{ code: string; at: number } | null>(null);
  // Bulunamayan ya da yanlış eşleşen barkod etiket moduna taşınır; okunan etiket bu barkodla kütüphaneye yazılır.
  const labelBarcodeRef = useRef<string | null>(null);
  // OFF ürünü tanıyıp değerleri eksikse ürün adı: etiketten ad okunamazsa bu kullanılır.
  const labelNameRef = useRef<string | null>(null);

  const nextKey = () => `c${(keyRef.current += 1)}`;

  const resetView = useCallback(() => {
    abortRef.current?.abort();
    setShot(null);
    // Barkod bulununca durdurulan görüntü yeniden akar.
    const video = videoRef.current;
    if (video?.paused && video.srcObject) void video.play().catch(() => undefined);
    setPhase({ status: "live" });
    setGramsText({});
  }, [videoRef]);

  // "Tekrar çek", iptal: paylaşılan fotoğraf da bırakılır, canlı kamera açılır.
  const reset = useCallback(() => {
    setHeld(null);
    resetView();
  }, [resetView]);

  useEffect(() => {
    if (!shot) return;
    return () => URL.revokeObjectURL(shot);
  }, [shot]);

  // Açılış ve mod değişimi canlı görüntüye döner; kapanışta istekler iptal edilir ve paylaşılan fotoğraf bırakılır.
  useEffect(() => {
    if (!open || mode !== "label") {
      labelBarcodeRef.current = null;
      labelNameRef.current = null;
    }
    if (!open) {
      abortRef.current?.abort();
      setHeld(null);
      return;
    }
    resetView();
    closeRef.current?.focus({ preventScroll: true });
  }, [open, mode, resetView]);

  // Kamera panel yığınına katılır: Esc arkadaki "Öğün ekle"yi değil yalnız kamerayı (ya da üstteki paneli) kapatır.
  useOverlayLayer(open, onClose, rootRef);

  const lookupBarcode = useCallback(async (code: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    // Bulunan kare donar: kullanıcı okutmanın gerçekleştiğini görür.
    videoRef.current?.pause();
    setPhase({ status: "busy", steps: ["Ürün aranıyor…"], detail: code });
    try {
      const result = await requestBarcodeLookup(code, controller.signal);
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setPhase({ status: "error", error: result.error });
        return;
      }
      if (result.data.status !== "found") {
        setPhase({
          status: "missing",
          barcode: code,
          incomplete: result.data.status === "incomplete",
          name: result.data.status === "incomplete" ? result.data.name : null,
        });
        return;
      }
      setPhase({ status: "result", items: [fromBarcodeProduct(result.data.product, nextKey())], notes: null, label: null, barcode: code });
    } catch {
      // İptal edildi.
    }
  }, [videoRef]);

  // Barkod modunda canlı görüntü taranır; bulunan ilk perakende barkodu aranır.
  useEffect(() => {
    if (mode !== "barcode" || status !== "live" || phase.status !== "live") return;
    let stopped = false;
    let timer = 0;
    readerRef.current ??= createBarcodeReader();
    const scan = async () => {
      const video = videoRef.current;
      const reader = await readerRef.current?.catch(() => null);
      if (stopped) return;
      if (!reader) {
        // Okuyucu yüklenemedi (ör. bağlantı koptu): "Tekrar dene" yeniden yükler.
        readerRef.current = null;
        setPhase({ status: "error", error: "Barkod okuyucu açılamadı. Bağlantını kontrol edip tekrar dene ya da etiketi çek." });
        return;
      }
      if (!video) return;
      const code = await reader.read(video).catch(() => null);
      if (stopped) return;
      const last = lastScanRef.current;
      if (code && !(last && last.code === code && Date.now() - last.at < SAME_CODE_COOLDOWN_MS)) {
        lastScanRef.current = { code, at: Date.now() };
        // Kısa titreşim: okutmanın gerçekleştiği elde hissedilir (desteklemeyen tarayıcıda, ör. iOS Safari, yok).
        navigator.vibrate?.(30);
        void lookupBarcode(code);
        return;
      }
      timer = window.setTimeout(scan, SCAN_INTERVAL_MS);
    };
    timer = window.setTimeout(scan, SCAN_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [mode, status, phase.status, videoRef, lookupBarcode]);

  const analyze = useCallback(
    async (file: File) => {
      if (mode !== "photo" && mode !== "label") return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setShot(URL.createObjectURL(file));
      setPhase({ status: "busy", steps: BUSY_STEPS[mode], detail: "Birkaç saniye sürer" });
      const nextItemKey = () => `c${(keyRef.current += 1)}`;

      try {
        const image = await prepareLabelImage(file);
        if (controller.signal.aborted) return;
        if (mode === "photo") {
          const result = await requestPlateParse({ media_type: image.media_type, data: image.data }, controller.signal);
          if (controller.signal.aborted) return;
          if (!result.ok) {
            setPhase({ status: "error", error: result.error });
          } else if (result.data.items.length === 0) {
            setPhase({ status: "error", error: result.data.notes || "Fotoğrafta yiyecek göremedim. Tabağı daha yakından çek." });
          } else {
            // Fotoğraftan gram her zaman tahmindir.
            const items = result.data.items.map((item) => ({
              ...fromParsedItem(item, nextItemKey(), fatPreferencesRef.current),
              gramsEstimated: true,
            }));
            setPhase({ status: "result", items, notes: result.data.notes, label: null, barcode: null });
          }
          return;
        }
        const result = await requestLabelParse({ media_type: image.media_type, data: image.data }, controller.signal);
        if (controller.signal.aborted) return;
        const name = result.ok ? (result.data.product_name ?? labelNameRef.current ?? "") : "";
        const item = result.ok ? fromLabel(result.data, nextItemKey(), name, labelBarcodeRef.current) : null;
        if (!result.ok || !item) {
          setPhase({ status: "error", error: result.ok ? "Etikette kalori değeri okunamadı. Daha net bir fotoğrafla dene." : result.error });
          return;
        }
        labelBarcodeRef.current = null;
        labelNameRef.current = null;
        setLabelName(name);
        setPhase({ status: "result", items: [item], notes: result.data.notes, label: result.data, barcode: null });
      } catch (error) {
        if (controller.signal.aborted) return;
        setPhase({ status: "error", error: error instanceof Error && error.message ? error.message : "Fotoğraf hazırlanamadı." });
      }
    },
    [mode],
  );

  // Paylaşılan fotoğraf: çevrimiçiyse hemen analize gider; değilse donmuş kare ve "İnternet gerekli" kartı kalır, bağlantı
  // gelince kendiliğinden gönderilir (fotoğraf kaybolmaz; kullanıcı vazgeçebilir).
  const waiting = phase.status === "waiting";
  useEffect(() => {
    if (!open || !held || held.started) return;
    if (!canAnalyze) {
      if (!waiting) {
        setShot(URL.createObjectURL(held.file));
        setPhase({ status: "waiting" });
      }
      return;
    }
    setHeld({ file: held.file, started: true });
    void analyze(held.file);
  }, [open, held, canAnalyze, waiting, analyze]);

  const readLabelFor = (barcode: string | null, name: string | null = null) => {
    labelBarcodeRef.current = barcode;
    labelNameRef.current = name;
    onModeChange("label");
  };

  const shoot = async () => {
    const file = await capture();
    if (file) void analyze(file);
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void analyze(file);
  };

  const resultItems = phase.status === "result" ? phase.items : [];
  const updateItems = (update: (items: ComposeItem[]) => ComposeItem[]) =>
    setPhase((current) => (current.status === "result" ? { ...current, items: update(current.items) } : current));

  const finish = (action: CameraAddition["action"]) => {
    if (phase.status !== "result") return;
    const items = phase.label && labelName.trim() ? phase.items.map((item) => ({ ...item, name: labelName.trim().slice(0, 120) })) : phase.items;
    onAdd({ items, notes: phase.notes, action });
    if (action === "more") reset();
  };

  const resultTotals = composeTotals(resultItems);
  const labelPer100 = phase.status === "result" && phase.label ? (phase.items[0]?.per100 ?? null) : null;
  const invalid = resultItems.some((item) => item.per100 !== null && item.grams === null);
  const draftCount = draftItems.length;
  const draftKcal = composeTotals(draftItems).kcal;
  // "Kaydet" taslakla birlikte yazar: etiket ve çipler kaydın gerçekte gideceği öğünlerden (panelle aynı kural; tek
  // öğünlü AI sonucu öğün elle seçilmediyse Lumi'nin seçimine geçer).
  const savedTogether = [...draftItems, ...resultItems];
  const targetSlot = slotAfterAdding(slot, slotExplicit, resultItems);
  const saveLabel = composeAddLabel(savedTogether, targetSlot, slotExplicit);
  const slotView = composeSlotView(savedTogether, targetSlot, slotExplicit);
  // Kamera açılırken (izin sorulurken ya da akış başlarken) boş siyah ekran yerine soluk kadraj ve "Kamera açılıyor…".
  const opening = (status === "idle" || status === "starting") && phase.status === "live" && !shot;
  const blocked = status === "denied" || status === "unavailable";

  if (mode === null || typeof document === "undefined") return null;

  return createPortal(
    <div ref={rootRef} role="dialog" aria-modal="true" aria-label="Öğün kamerası" className={styles.camera}>
      <video ref={videoRef} muted playsInline autoPlay aria-hidden="true" className={cn(styles.cameraVideo, status !== "live" && "opacity-0")} />
      {shot ? (
        <img src={shot} alt="" aria-hidden="true" className={styles.cameraVideo} />
      ) : null}
      {phase.status === "busy" ? <div aria-hidden="true" className={styles.analyzeDim} /> : null}

      {/* Kamera yoksa: galeriden fotoğraf ya da barkod numarası. Galeriden seçilen fotoğraf analiz edilirken ve sonuçta
          gizlenir (analiz görünümünün arkasında kalmasın). */}
      {blocked && phase.status === "live" ? (
        <div className="absolute inset-x-6 top-1/3 flex flex-col items-center gap-3 text-center">
          <SolarIcon name="camera" size={34} className="text-white/80" />
          <p className="text-lm-body font-medium">
            {status === "denied" ? "Kamera izni verilmedi." : "Kamera açılamadı."}{" "}
            {mode === "barcode" ? "Barkodun altındaki numarayı yazabilirsin." : "Fotoğrafı galeriden seçebilirsin."}
          </p>
          {mode !== "barcode" ? (
            <Button onClick={() => fileRef.current?.click()}>Fotoğraf seç</Button>
          ) : (
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={onTypeBarcode}>Numarayı yaz</Button>
              <button
                type="button"
                onClick={() => onModeChange("label")}
                className={cn(styles.camGlass, "lm-press h-[50px] rounded-[15px] px-5 text-lm-body font-medium")}
              >
                Etiketi fotoğrafla
              </button>
            </div>
          )}
        </div>
      ) : null}

      {(phase.status === "live" && status === "live") || opening ? (
        <div aria-hidden="true" className={cn(styles.camFrame, FRAME_SIZE[mode], opening && "opacity-40")}>
          <span />
          <span />
          <span />
          <span />
          {mode === "barcode" && !opening ? <span className={styles.scanLine} /> : null}
        </div>
      ) : null}

      <div className="absolute inset-x-4 top-[calc(16px+env(safe-area-inset-top,0px))] flex items-center gap-[10px]">
        <button ref={closeRef} type="button" aria-label="Kameradan çık" onClick={onClose} className={cn(styles.camGlass, "grid h-11 w-11 place-items-center rounded-full")}>
          <SolarIcon name="close" size={20} />
        </button>
        <span className="flex-1" />
        {draftCount > 0 ? (
          <button type="button" onClick={onClose} className={cn(styles.camGlass, "flex h-11 items-center gap-[6px] rounded-[14px] px-[14px] text-lm-footnote font-semibold")}>
            <SolarIcon name="chef-hat-minimalistic" size={18} />
            {`${draftCount} · ${formatInteger(draftKcal)} kcal`}
          </button>
        ) : null}
      </div>

      {(phase.status === "live" && status === "live") || opening ? (
        <p role="status" className={cn(styles.camGlass, "absolute left-1/2 top-[calc(76px+env(safe-area-inset-top,0px))] -translate-x-1/2 whitespace-nowrap rounded-full px-[14px] py-2 text-lm-footnote font-medium")}>
          {opening ? "Kamera açılıyor…" : HINTS[mode]}
        </p>
      ) : null}

      {phase.status === "busy" ? (
        <>
          <AnalyzingFrame className={FRAME_SIZE[mode]} />
          {/* Paylaşılan fotoğrafta "Vazgeç" kamerayı açmaz, paneli gösterir. */}
          <AnalyzingCard steps={phase.steps} detail={phase.detail} onCancel={held ? onClose : reset} />
        </>
      ) : null}

      {phase.status === "live" ? (
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-[18px] bg-gradient-to-b from-transparent to-black/65 px-5 pb-[calc(28px+env(safe-area-inset-bottom,0px))] pt-12">
          {/* Barkod okunmuyorsa (buruşuk, parlak paket) numara elle yazılır; kamera yokken bu yol yukarıdaki katmanda. */}
          {mode === "barcode" && !blocked ? (
            <button
              type="button"
              onClick={onTypeBarcode}
              className={cn(styles.camGlass, "flex h-11 items-center gap-2 rounded-[14px] px-4 text-lm-footnote font-medium")}
            >
              <SolarIcon name="barcode" size={18} />
              Numarayı yaz
            </button>
          ) : null}
          <div role="tablist" aria-label="Kamera modu" className="flex rounded-[14px] bg-black/45 p-[3px]">
            {MODES.map((item) => (
              <button
                key={item.mode}
                type="button"
                role="tab"
                aria-selected={mode === item.mode}
                onClick={() => onModeChange(item.mode)}
                className={`h-11 rounded-[11px] px-[16px] text-lm-footnote font-medium transition-colors duration-200 ${mode === item.mode ? "bg-white/20 text-white" : "text-white/70"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex w-full max-w-[420px] items-center justify-between">
            <button
              type="button"
              aria-label="Galeriden fotoğraf seç"
              onClick={() => fileRef.current?.click()}
              disabled={mode === "barcode"}
              className={cn(styles.camGlass, "grid h-[52px] w-[52px] place-items-center rounded-full disabled:opacity-40")}
            >
              <SolarIcon name="document-text" size={22} />
            </button>
            {mode === "barcode" ? (
              <span className="grid h-[78px] w-[78px] place-items-center rounded-full border-4 border-white/35 text-center text-lm-caption font-medium text-white/90">
                Otomatik
              </span>
            ) : (
              <button
                type="button"
                aria-label={mode === "photo" ? "Tabağın fotoğrafını çek" : "Etiketin fotoğrafını çek"}
                onClick={() => void shoot()}
                disabled={status !== "live"}
                className={styles.camShutter}
              >
                <span />
              </button>
            )}
            <button type="button" aria-label="Yazarak ya da sesle ekle" onClick={onClose} className={cn(styles.camGlass, "grid h-[52px] w-[52px] place-items-center rounded-full")}>
              <SolarIcon name="pen" size={22} />
            </button>
          </div>
        </div>
      ) : null}

      {/* Sonuç kartı açıkken görüntü karartılır: cam kart beyaz bir etikette ya da tabakta da okunur kalır. */}
      {phase.status === "result" || phase.status === "missing" || phase.status === "error" || phase.status === "waiting" ? (
        <div aria-hidden="true" className="absolute inset-0 bg-black/40" />
      ) : null}

      {phase.status === "result" || phase.status === "missing" || phase.status === "error" || phase.status === "waiting" ? (
        <section
          aria-label="Kamera sonucu"
          className="glass-card lm-glass-live lm-rise absolute inset-x-2 bottom-[calc(8px+env(safe-area-inset-bottom,0px))] mx-auto max-h-[78vh] max-w-[560px] overflow-y-auto overscroll-contain rounded-[28px] px-[18px] pb-5 pt-3 text-lm-ink"
        >
          {phase.status === "result" ? (
            <>
              <div className="flex items-center gap-[10px] pt-2">
                {/* Tahmini gramlar satırda "tahmini" diye işaretlidir; başlık altında ayrıca açıklama yazılmaz. */}
                <h2 className="lm-sheet-title">
                  {mode === "photo" ? `Lumi ${phase.items.length} kalem gördü` : mode === "barcode" ? "Ürün bulundu" : "Etiketten okundu"}
                </h2>
                <p className="flex-none text-lm-title3 font-semibold">
                  {formatInteger(resultTotals.kcal)} <span className="text-lm-footnote font-medium text-lm-ink2">kcal</span>
                </p>
              </div>

              {phase.label ? (
                <>
                  {/* Etiketin 100 g değerleri; okunamadıysa kutular tireyle değil hiç gösterilmez. */}
                  {labelPer100 ? (
                    <dl className="m-0 mt-3 grid grid-cols-4 border-y border-[var(--line)]">
                      {[
                        ["kcal", formatInteger(labelPer100.kcal)],
                        ["Protein", formatMacroGrams(labelPer100.protein_g)],
                        ["Karb.", formatMacroGrams(labelPer100.carbs_g)],
                        ["Yağ", formatMacroGrams(labelPer100.fat_g)],
                      ].map(([label, value], index) => (
                        <div key={label} className={cn("min-w-0 py-[10px]", index > 0 && "border-l border-[var(--line)] pl-[10px]")}>
                          <dt className="lm-mut text-lm-caption font-medium">{label}</dt>
                          <dd className="m-0 mt-px text-lm-body font-semibold">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  <label className="glass-tint mt-3 flex h-14 items-center gap-[10px] rounded-[15px] px-4 transition-[border-color,box-shadow] duration-200 focus-within:border-[var(--pri)] focus-within:shadow-[0_0_0_3px_rgba(109,74,255,0.14)]">
                    <span className="flex-none text-lm-footnote font-medium text-lm-ink2">Ürün adı</span>
                    <input
                      value={labelName}
                      maxLength={120}
                      placeholder="Paketli ürün"
                      onChange={(event) => setLabelName(event.target.value)}
                      className="min-w-0 flex-1 bg-transparent text-right text-lm-input text-lm-ink outline-none placeholder:text-lm-ink2 focus-visible:outline-none"
                    />
                  </label>
                </>
              ) : null}

              {/* Tabağın ya da ürünün makro dağılımı: üç sıvılı cam tüp ve gramlar (gram düzeltilince canlı). Etikette
                  100 g değerleri yukarıdaki tabloda yazar. */}
              {phase.label ? null : (
                <MacroSplitTube protein={resultTotals.protein_g} carbs={resultTotals.carbs_g} fat={resultTotals.fat_g} className="mt-3" />
              )}

              <div className="mt-3">
                <MealComposeList
                  items={phase.items}
                  gramsText={gramsText}
                  invalidKey={null}
                  onGrams={(key, text) => {
                    setGramsText((current) => ({ ...current, [key]: text }));
                    const grams = parseGrams(text);
                    updateItems((items) => items.map((item) => (item.key === key ? { ...item, grams, gramsEstimated: false } : item)));
                  }}
                  onRemove={(key) => {
                    // Son kalem de çıkarılırsa sonuç kartı boş kalmasın: canlı görüntüye dönülür.
                    if (phase.status === "result" && phase.items.every((item) => item.key === key)) reset();
                    else updateItems((items) => items.filter((item) => item.key !== key));
                  }}
                  onAlternative={(key, option) => updateItems((items) => items.map((item) => (item.key === key ? withAlternative(item, option) : item)))}
                  onFatLevel={(key, level) => updateItems((items) => items.map((item) => (item.key === key ? withFatLevel(item, level) : item)))}
                  onAddMore={() => finish("draft")}
                  elevated
                />
              </div>
              {phase.notes ? <p className="lm-sub mx-1 mt-2">{phase.notes}</p> : null}
              {draftCount > 0 ? (
                <p className="lm-mut mx-1 mt-2 text-lm-caption font-medium">
                  {`Taslaktaki ${draftCount} kalemle birlikte eklenir · toplam ${formatInteger(draftKcal + resultTotals.kcal)} kcal`}
                </p>
              ) : null}

              {/* Öğün seçimi ve kaydet kartın altına yapışık (öğün ekle panelindeki taslak çubuğu gibi): çok kalemli
                  tabakta kart kendi içinde kaysa da ana eylem ilk bakışta görünür. */}
              <div className={styles.resultDock}>
                {/* Öğün: seçili hap kaydın gideceği öğün, yıldız Lumi'nin seçimi; dokunmak bütün kalemleri o öğüne yazar. */}
                <ComposeSlotPicker selected={slotView.selected} lumi={slotView.lumi} onChange={onSlotChange} />

                {/* Kart parlak bir kamera görüntüsünün üstünde durabilir: ikincil düğme kontrol camıyla (kenarlıklı) çizilir. */}
                <div className="mt-3 flex gap-2">
                  {mode === "photo" ? (
                    <Button variant="secondary" size="lg" className="flex-none px-4" onClick={reset}>
                      Tekrar çek
                    </Button>
                  ) : (
                    <Button variant="secondary" size="lg" className="flex-none px-4" onClick={() => finish("more")} disabled={invalid || resultItems.length === 0}>
                      Bir tane daha
                    </Button>
                  )}
                  <Button className="min-w-0 flex-1 px-3" onClick={() => finish("save")} disabled={invalid || resultItems.length === 0}>
                    {saveLabel}
                  </Button>
                </div>
                {mode === "barcode" ? (
                  <button type="button" className="lm-link mt-1 w-full" onClick={() => readLabelFor(phase.barcode)}>
                    Yanlış ürün mü? Etiketi çek
                  </button>
                ) : null}
              </div>
            </>
          ) : null}

          {phase.status === "missing" ? (
            <div className="pt-2">
              <h2 className="lm-sheet-title">{phase.incomplete ? "Ürünün değerleri eksik" : "Bu barkod listede yok"}</h2>
              <p className="lm-sub mt-1">Besin değerleri tablosunu çekersen Lumi okur.</p>
              <div className="mt-4 flex gap-2">
                <Button variant="tint" size="lg" className="flex-1" onClick={reset}>
                  Tekrar okut
                </Button>
                <Button className="flex-1" onClick={() => readLabelFor(phase.barcode, phase.name)}>
                  Etiketi çek
                </Button>
              </div>
              {/* Ücretsiz ortak veritabanı büyüsün: ürün Open Food Facts'e eklenebilir (OFF hesabıyla, OFF sitesinde). */}
              <a
                href={`https://world.openfoodfacts.org/cgi/product.pl?type=search_or_add&action=process&code=${phase.barcode}`}
                target="_blank"
                rel="noopener noreferrer"
                className="lm-link mt-1 flex min-h-11 w-full items-center justify-center"
              >
                {phase.incomplete ? "Değerleri Open Food Facts'e ekle" : "Bu ürünü Open Food Facts'e ekle"}
              </a>
            </div>
          ) : null}

          {phase.status === "waiting" ? (
            <div className="pt-2" role="status">
              <h2 className="lm-sheet-title">İnternet gerekli</h2>
              <p className="lm-sub mt-1">Bağlantı gelince Lumi fotoğrafa bakar.</p>
              <Button variant="tint" size="lg" fullWidth className="mt-4" onClick={onClose}>
                Vazgeç
              </Button>
            </div>
          ) : null}

          {phase.status === "error" ? (
            <div className="pt-2">
              <h2 className="lm-sheet-title">Olmadı</h2>
              <StepError>{phase.error}</StepError>
              {/* Paylaşılan fotoğraf aynı fotoğrafla yeniden denenir (çevrimdışıysa bağlantıyı bekler). */}
              <Button fullWidth className="mt-4" onClick={held ? () => setHeld({ file: held.file, started: false }) : reset}>
                Tekrar dene
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}

      <input ref={fileRef} type="file" accept="image/*" tabIndex={-1} aria-hidden="true" className="sr-only" onChange={handleFile} />
    </div>,
    document.body,
  );
}
