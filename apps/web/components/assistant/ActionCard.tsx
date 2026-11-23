"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { BrandLogo } from "@/components/icons/brand";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { Button, buttonClassName } from "@/components/ui/glass";
import type { ActionView } from "@/lib/ai/tools/action-view";
import { cn } from "@/lib/utils";
import styles from "./assistant.module.css";
import {
  actionCardModel,
  groupActionRuns,
  nextActionChangeAt,
  type ActionBrand,
  type ActionButtonModel,
  type ActionCardModel,
  type ActionGlyph,
  type ActionLinkModel,
  type ActionMemoryModel,
  type ActionOp,
  type ActionTone,
} from "./action-model";
import type { AssistantActionsState } from "./use-assistant-actions";

// Lumi cevabının altındaki eylem kartları (görev ekledi, su yazdı, onayını bekliyor…). Art arda doğrudan uygulanan
// eylemler tek kartta ince çizgili satırlardır; onay isteyen her eylem ve her taslak (WhatsApp) kendi kartındadır, onay
// bekleyen kart yumuşak lila yıkamayla ayrılır. Kart yüzeyi Lumi balonuyla aynı katmandır: mobilde cam kart, ≥1024
// sohbet kartının içinde tint (cam içinde cam yok). Durum ve metinler action-model.ts'te (saf); istekler
// use-assistant-actions.ts'te.

const MAX_TIMER_MS = 2_147_000_000;
const COPY_FEEDBACK_MS = 2_000;
const readClock = () => Date.now();

/** Kartın saati: onay süresi ya da geri alma penceresi bitince (ve sekmeye dönünce) kart yeniden çizilir. */
function useActionClock(view: ActionView) {
  const [now, setNow] = useState(readClock);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const at = nextActionChangeAt(view, new Date(now));
    const timer = at === null ? 0 : window.setTimeout(tick, Math.min(Math.max(0, at - Date.now()) + 200, MAX_TIMER_MS));
    const handleVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [view, now]);

  return now;
}

const TONE_CLASS: Record<ActionTone, string> = {
  ok: "bg-lm-ok-soft text-lm-ok-text",
  pri: "bg-lm-pri-soft text-lm-pri-text",
  rose: "bg-lm-rose-soft text-lm-rose-text",
  muted: "bg-lm-track text-lm-ink2",
};

const GLYPH_ICON = {
  check: "check",
  clock: "clock-circle",
  alert: "danger-triangle",
  close: "close",
  undo: "undo-left-round",
  draft: "pen-new-square",
} as const;

function Glyph({ glyph, tone }: { glyph: ActionGlyph; tone: ActionTone }) {
  return (
    <span aria-hidden="true" className={cn("relative grid size-[28px] place-items-center rounded-full", TONE_CLASS[tone])}>
      {glyph === "spinner" ? (
        <span className="lm-spin size-[14px] border-2" />
      ) : (
        <SolarIcon name={GLYPH_ICON[glyph]} size={glyph === "close" ? 14 : 16} />
      )}
    </span>
  );
}

function Spinner() {
  return <span aria-hidden="true" className="lm-spin size-[14px] border-2" />;
}

/**
 * Yapıldı satırının sağındaki "Geri al" (metin düğme; 44 px vuruş alanı satırı büyütmesin diye negatif pay). Alt payı
 * ayrıntı satırının üstüne taşar: düğme ondan sonra gelen satırın üstünde çizilir (z), yoksa alt 8 px'i ayrıntı satırına
 * düşerdi. 375 px'ten dar ekranda yalnız ikon (44 px): başlık sütunu "Geri al" yazısı yüzünden 3 satıra sıkışmasın; ad
 * aria-label'da.
 */
function UndoButton({ button, onPress }: { button: ActionButtonModel; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={button.name}
      aria-busy={button.busy || undefined}
      aria-disabled={button.disabled || undefined}
      title={button.label}
      onClick={() => {
        if (!button.busy && !button.disabled) onPress();
      }}
      className="lm-link relative z-[1] -my-[8px] -mr-[6px] min-h-[44px] gap-[5px] self-start px-[6px] text-lm-footnote aria-disabled:cursor-default aria-disabled:text-[var(--ink2)] max-[374px]:min-w-[44px] max-[374px]:justify-center"
    >
      {button.busy ? <Spinner /> : <SolarIcon name="undo-left-round" size={16} />}
      <span className="max-[374px]:sr-only">{button.label}</span>
    </button>
  );
}

/** Sayı ile birimi bölünmez boşlukla bağlar: dar satırda "(500" / "ml)" diye kırılmasın (sunucu metni değişmez). */
function keepUnits(text: string) {
  return text.replace(/(\d)\s+(?=(?:ml|l|lt|kcal|kg|g|gr|dk|sa|saat|dakika|bardak|kase|dilim|adet|porsiyon)\b)/giu, "$1\u00a0");
}

function DecisionButtons({
  buttons,
  onPress,
}: {
  buttons: ActionButtonModel[];
  onPress: (op: ActionOp) => void;
}) {
  const approve = buttons.find((button) => button.op === "approve");
  const reject = buttons.find((button) => button.op === "reject");
  const press = (button: ActionButtonModel) => () => {
    if (!button.busy && !button.disabled) onPress(button.op);
  };

  return (
    <div className="mt-[12px] flex flex-wrap items-center gap-[4px]">
      {approve ? (
        <Button
          size="md"
          loading={approve.busy}
          aria-label={approve.name}
          aria-disabled={approve.disabled || undefined}
          onClick={press(approve)}
          className="gap-[8px] aria-disabled:cursor-default aria-disabled:opacity-50"
        >
          {approve.label}
        </Button>
      ) : null}
      {reject ? (
        <Button
          variant="ghost"
          loading={reject.busy}
          aria-label={reject.name}
          aria-disabled={reject.disabled || undefined}
          onClick={press(reject)}
          className="gap-[8px] px-[12px] text-[var(--ink2)] aria-disabled:cursor-default aria-disabled:opacity-50"
        >
          {reject.label}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Dış hizmetin logosu (Google Takvim, WhatsApp), başlığın önünde metinle aynı satırda akar (uzun başlık altına sarar);
 * ilk satırın büyük harf ortasına hizalı. Dekoratiftir: anlamı başlık metni, durumu soldaki daire taşır.
 */
function TitleLogo({ brand, small = false }: { brand: ActionBrand | null; small?: boolean }) {
  if (!brand) return null;
  return <BrandLogo name={brand} size={small ? 14 : 16} className="mr-[6px] inline-block align-[-2.5px]" />;
}

function Title({ id, brand, children }: { id: string; brand: ActionBrand | null; children: ReactNode }) {
  return (
    <p id={id} className="m-0 flex min-h-[28px] items-center text-lm-body font-medium text-[var(--ink)] [overflow-wrap:anywhere]">
      {/* "Geri al" ile aynı satırı paylaşır: çok uzun başlık dar telefonda sütuna dönüşmesin diye 3 satırda kesilir. */}
      <span className="line-clamp-3 min-w-0">
        <TitleLogo brand={brand} />
        {typeof children === "string" ? keepUnits(children) : children}
      </span>
    </p>
  );
}

function Reason({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className={cn(styles.failureText, "m-0 mt-[2px] text-lm-footnote font-medium [overflow-wrap:anywhere]")}>{text}</p>;
}

/** Ayrıntı satırları: liste (her biri ayrı satır) ya da tek satırda "·" ile birleşik. */
function Lines({ lines, asList }: { lines: string[]; asList: boolean }) {
  if (!lines.length) return null;
  if (!asList) return <p className="m-0 text-lm-footnote text-[var(--ink2)] [overflow-wrap:anywhere]">{keepUnits(lines.join(" · "))}</p>;
  return (
    <>
      {lines.map((line, index) => (
        <p key={index} className="m-0 text-lm-footnote text-[var(--ink2)] [overflow-wrap:anywhere]">
          {keepUnits(line)}
        </p>
      ))}
    </>
  );
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <ul className="m-0 mt-[8px] flex list-none flex-col gap-[4px] p-0">
      {warnings.map((warning, index) => (
        <li
          key={index}
          className={cn(styles.warningText, "flex items-start gap-[6px] text-lm-footnote font-medium [overflow-wrap:anywhere]")}
        >
          <SolarIcon name="danger-triangle" size={15} className="mt-[1.5px]" />
          <span className="min-w-0">{warning}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Taslağın metni ve düğmeleri. "WhatsApp'ta aç" düz bir `<a target="_blank">`: URL tarayıcıda kurulur (action-model),
 * bizim sunucumuzdan geçmez; referrer gönderilmez. Numara ve metin hiçbir `aria-label`/`title`'a konmaz (Sentry tık
 * kırıntısı yalnız etiket, tür, ad, başlık özniteliklerini alır; href'i ve metni almaz). Kopyala yalnız metni kopyalar.
 */
function DraftLink({ link, children }: { link: ActionLinkModel; /** Metinle düğmeler arası (uyarılar). */ children?: ReactNode }) {
  const [copyState, setCopyState] = useState<"idle" | "done" | "failed">("idle");

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), COPY_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.text);
      setCopyState("done");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <>
      <blockquote className="m-0 mt-[8px] whitespace-pre-wrap rounded-[14px] bg-lm-track px-[12px] py-[10px] text-lm-body text-[var(--ink)] [overflow-wrap:anywhere]">
        <span className="sr-only">Mesaj: </span>
        {link.text}
      </blockquote>
      {children}
      <div className="mt-[12px] flex flex-wrap items-center gap-[4px]">
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          className={cn(buttonClassName({ size: "md" }), "gap-[8px]")}
        >
          WhatsApp&apos;ta aç
          <SolarIcon name="arrow-right-up" size={16} />
        </a>
        <button
          type="button"
          onClick={() => void copy()}
          className="lm-link min-h-[44px] gap-[6px] px-[12px] text-lm-footnote text-[var(--ink2)]"
        >
          <SolarIcon name={copyState === "done" ? "check" : "document-text"} size={16} />
          {copyState === "done" ? "Kopyalandı" : copyState === "failed" ? "Kopyalanamadı" : "Kopyala"}
        </button>
      </div>
    </>
  );
}

const MEMORY_CHANGE_LABEL = { add: "Eklendi", delete: "Silindi", replace: "Güncellendi" } as const;

/**
 * "Bellek güncellendi" kartının ayrıntısı: değişen her satır (bölüm adı küçük ve soluk; eklenen satır düz, silinen satır
 * üstü çizili ve soluk, değişen satırda eski hâl üstü çizili, yenisi altında) ve altta "Yönet" (Ayarlar'daki bellek).
 * Satır başındaki işaret görseldir; ekran okuyucu "Eklendi / Silindi / Güncellendi" duyar.
 */
function MemoryChanges({ memory }: { memory: ActionMemoryModel }) {
  return (
    <>
      {memory.changes.length ? (
        <ul className="m-0 mt-[4px] flex list-none flex-col gap-[6px] p-0">
          {memory.changes.map((change, index) => (
            <li key={index} className="grid grid-cols-[14px_minmax(0,1fr)] gap-x-[6px] text-lm-footnote [overflow-wrap:anywhere]">
              <span
                aria-hidden="true"
                className={cn(
                  "font-semibold leading-[18px]",
                  change.kind === "add" ? "text-[var(--ok-text)]" : change.kind === "delete" ? "text-[var(--rose-text)]" : "text-[var(--pri-text)]",
                )}
              >
                {change.kind === "add" ? "+" : change.kind === "delete" ? "−" : "~"}
              </span>
              <span className="min-w-0">
                <span className="sr-only">{MEMORY_CHANGE_LABEL[change.kind]}: </span>
                <span className="text-[var(--ink2)]">{change.section} · </span>
                {change.kind === "delete" ? (
                  <s className="text-[var(--ink2)]">{change.before}</s>
                ) : change.kind === "replace" ? (
                  <>
                    <s className="text-[var(--ink2)]">{change.before}</s>
                    <span className="sr-only">, yeni hâli: </span>
                    <span className="block text-[var(--ink)]">{change.after}</span>
                  </>
                ) : (
                  <span className="text-[var(--ink)]">{change.after}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <Link
        href={memory.manageHref}
        className="lm-link -mb-[8px] -ml-[6px] mt-[2px] inline-flex min-h-[44px] items-center gap-[4px] px-[6px] text-lm-footnote"
      >
        Yönet
        <SolarIcon name="alt-arrow-right" size={14} />
      </Link>
    </>
  );
}

function CardBody({
  model,
  titleId,
  onPress,
}: {
  model: ActionCardModel;
  titleId: string;
  onPress: (op: ActionOp) => void;
}) {
  if (model.kind === "link" && model.link) {
    // Taslak hazır: durum satırı (gönderilmedi), başlık, alıcı, metnin tamamı, uyarılar (düğmeden önce okunsun) ve
    // "WhatsApp'ta aç" / Kopyala.
    return (
      <div className="min-w-0">
        <p className="m-0 flex min-h-[28px] items-center text-lm-footnote font-medium text-[var(--pri-text)]" aria-hidden="true">
          {model.statusLabel}
        </p>
        <p id={titleId} className="m-0 text-lm-body font-medium text-[var(--ink)] [overflow-wrap:anywhere]">
          <TitleLogo brand={model.brand} />
          {model.title}
        </p>
        <Lines lines={model.lines} asList={model.linesAsList} />
        <DraftLink link={model.link}>
          <Warnings warnings={model.warnings} />
        </DraftLink>
      </div>
    );
  }

  if (model.kind === "quiet") {
    // Vazgeçildi / Süresi doldu / Geri alındı: sessiz, tek satır.
    return (
      <p className="m-0 flex min-h-[28px] min-w-0 items-center text-lm-footnote text-[var(--ink2)] [overflow-wrap:anywhere]">
        <span className="min-w-0">
          <TitleLogo brand={model.brand} small />
          <span id={titleId}>{model.title}</span>
          <span aria-hidden="true"> · {model.statusLabel}</span>
        </span>
      </p>
    );
  }

  if (model.kind === "pending") {
    return (
      <div className="min-w-0">
        <p className="m-0 flex min-h-[28px] items-center text-lm-footnote font-medium text-[var(--pri-text)]" aria-hidden="true">
          {model.statusLabel}
        </p>
        <p id={titleId} className="m-0 text-lm-body font-medium text-[var(--ink)] [overflow-wrap:anywhere]">
          <TitleLogo brand={model.brand} />
          {keepUnits(model.title)}
        </p>
        <Lines lines={model.lines} asList={model.linesAsList} />
        {model.diff.length ? (
          <ul className="m-0 mt-[6px] flex list-none flex-col gap-[2px] p-0">
            {model.diff.map((row, index) => (
              <li key={index} className="text-lm-footnote text-[var(--ink2)] [overflow-wrap:anywhere]">
                <span aria-hidden="true">
                  {row.label}: {row.before ?? "—"} → <span className="font-medium text-[var(--ink)]">{row.after ?? "—"}</span>
                </span>
                <span className="sr-only">{`${row.label}: ${row.before ?? "boş"}, yeni: ${row.after ?? "boş"}`}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <Warnings warnings={model.warnings} />
        <Reason text={model.reason} />
        {model.buttons.length ? <DecisionButtons buttons={model.buttons} onPress={onPress} /> : null}
        {/* Uygulamanın diğer yazma düğmeleri gibi: çevrimdışıyken kapalı ve altında "İnternet gerekli". */}
        {model.offline ? <OnlineRequiredNote className="mt-[8px]" /> : null}
      </div>
    );
  }

  if (model.kind === "working") {
    return (
      <div className="min-w-0">
        <Title id={titleId} brand={model.brand}>
          {model.title}
        </Title>
        <p className="m-0 text-lm-footnote text-[var(--ink2)]" aria-hidden="true">
          {model.statusLabel}…
        </p>
      </div>
    );
  }

  if (model.kind === "failed") {
    return (
      <div className="min-w-0">
        <Title id={titleId} brand={model.brand}>
          {model.title}
        </Title>
        <Reason text={model.reason} />
      </div>
    );
  }

  // Yapıldı (ya da geri alma başarısız): başlık, ayrıntılar (uygulanan sonucun özetiyse liste ve uyarılar) ve süre
  // içindeyse sağda "Geri al". "Geri al" yalnız başlık satırını paylaşır; ayrıntılar altında kartın tam genişliğini
  // kullanır (dar ekranda öğün satırları ve uzun notlar "Geri al" sütunu yüzünden dar bir şeride sıkışmasın).
  const undo = model.buttons.find((button) => button.op === "undo");
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-[8px]">
      <Title id={titleId} brand={model.brand}>
        {model.title}
      </Title>
      {undo ? <UndoButton button={undo} onPress={() => onPress("undo")} /> : null}
      <div className="col-span-2 min-w-0">
        <Lines lines={model.lines} asList={model.linesAsList} />
        {model.memory ? <MemoryChanges memory={model.memory} /> : null}
        <Warnings warnings={model.warnings} />
        <Reason text={model.reason} />
      </div>
    </div>
  );
}

function ActionRow({
  view,
  state,
  approvalSurface,
  rise,
}: {
  view: ActionView;
  state: AssistantActionsState;
  /** Onaylı eylemin kendi kartı: beklerken lila yıkama. */
  approvalSurface: boolean;
  /** Kart sohbet açıldıktan sonra geldi (akışta): yumuşakça yükselir. */
  rise: boolean;
}) {
  const now = useActionClock(view);
  const model = actionCardModel(view, {
    now: new Date(now),
    op: state.ops.get(view.id) ?? null,
    note: state.notes.get(view.id) ?? null,
    offline: state.offline,
  });
  const titleId = useId();
  const descriptionId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  // Odaktaki düğme kaybolursa (onaylandı, geri alındı, süre doldu) odak body'ye düşmez: kartın kalan düğmesine (ör.
  // onaydan sonra "Geri al"), yoksa kartın kendisine gider. Kullanıcı bu arada başka yere geçtiyse dokunulmaz.
  useEffect(() => {
    const last = lastFocusedRef.current;
    if (!last || last.isConnected) return;
    lastFocusedRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const group = groupRef.current;
    if (!group) return;
    const target = group.querySelector<HTMLElement>("button:not([aria-disabled='true'])") ?? group;
    target.focus({ preventScroll: true });
  });

  const press = (op: ActionOp) => state.run(view, op);

  return (
    <>
      {approvalSurface ? (
        <span
          aria-hidden="true"
          className={cn(
            styles.actionHighlight,
            "pointer-events-none absolute inset-0 rounded-[20px] transition-opacity duration-300",
            model.kind === "pending" ? "opacity-100" : "opacity-0",
          )}
        />
      ) : null}
      <div
        ref={groupRef}
        role="group"
        tabIndex={-1}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-action-id={view.id}
        data-action-status={model.status}
        data-action-kind={model.kind}
        onFocus={(event) => {
          lastFocusedRef.current = event.target instanceof HTMLElement ? event.target : null;
        }}
        className={cn(
          "relative grid grid-cols-[28px_minmax(0,1fr)] items-start gap-x-[10px] rounded-[18px] px-[14px] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-lm-pri",
          model.kind === "quiet" ? "py-[8px]" : "py-[12px]",
          rise && "lm-rise",
        )}
      >
        <Glyph glyph={model.glyph} tone={model.tone} />
        <CardBody model={model} titleId={titleId} onPress={press} />
        <span id={descriptionId} className="sr-only">
          {model.description}
        </span>
      </div>
    </>
  );
}

/** Kart yüzeyi: Lumi balonuyla aynı katman (mobilde cam kart, ≥1024 sohbet kartı içinde tint). */
function ActionSurface({ rise, children }: { rise: boolean; children: ReactNode }) {
  return (
    <div className={cn("relative w-full rounded-[20px]", rise && "lm-rise")}>
      <span aria-hidden="true" className="glass-card pointer-events-none absolute inset-0 rounded-[inherit] lg:hidden" />
      <span
        aria-hidden="true"
        className="glass-tint pointer-events-none absolute inset-0 hidden rounded-[inherit] shadow-[inset_0_1px_0_var(--glass-hi)] lg:block"
      />
      <ul className="relative m-0 list-none p-0">{children}</ul>
    </div>
  );
}

export function ActionCards({
  actions,
  state,
  animateInitial = false,
}: {
  actions: ActionView[];
  state: AssistantActionsState;
  /**
   * İlk kartlar da yükselsin mi: cevap balonu kartlardan önce vardıysa (metin önce aktı). Geçmişte ve kartla açılan
   * cevapta yükselmeyi cevabın sütunu yapar. Karar ilk çizimde dondurulur (sınıf sonradan eklenirse animasyon yeniden
   * başlardı).
   */
  animateInitial?: boolean;
}) {
  const [initial] = useState(() => ({ ids: new Set(actions.map((view) => view.id)), animate: animateInitial }));
  const rises = (id: string) => (initial.ids.has(id) ? initial.animate : true);
  const runs = groupActionRuns(actions);

  return (
    <div className="flex w-full flex-col gap-[8px]">
      {runs.map((run) => (
        // Yeni yüzey bütün olarak yükselir; var olan yüzeye eklenen satır kendisi yükselir.
        <ActionSurface key={run.actions[0].id} rise={rises(run.actions[0].id)}>
          {run.actions.map((view, index) => (
            <li
              key={view.id}
              className={cn(
                "relative",
                index > 0 &&
                  "before:absolute before:inset-x-[14px] before:top-0 before:h-px before:bg-[var(--line)] before:content-['']",
              )}
            >
              <ActionRow
                view={view}
                state={state}
                approvalSurface={run.risk === "approval"}
                rise={index > 0 && rises(view.id)}
              />
            </li>
          ))}
        </ActionSurface>
      ))}
    </div>
  );
}
