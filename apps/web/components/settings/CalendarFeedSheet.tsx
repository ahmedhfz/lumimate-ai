"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet, useToast } from "@/components/ui/glass";
import { CALENDAR_FEED_LIMITS } from "@/lib/calendar-feed/constants";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { cn } from "@/lib/utils";
import { calendarFeedDetail, type CreatedCalendarFeed } from "./calendar-feed-model";
import { useCopy } from "./PersonalApiSheet";
import type { CalendarFeedApi } from "./use-calendar-feed";
import styles from "./settings.module.css";

// Takvim adresi paneli: adres oluştur (bir kez gösterilir, kopyala), durum (ön ek, oluşturulma, son okunma), satır
// içi onaylı "Yeni adres al" ve "Adresi kapat", neyin paylaşıldığı ve "Google Takvim'e nasıl eklenir". Tam adres yalnız
// bu panelin belleğinde durur; panel kapanınca unutulur. Çevrimdışıyken oluşturma, yenileme ve kapatma kapalıdır.

type Confirming = "renew" | "close" | null;

function CreatedFeedPanel({ created, onDone }: { created: CreatedCalendarFeed; onDone: () => void }) {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const codeRef = useRef<HTMLElement>(null);
  const { state, copy } = useCopy(created.url, codeRef);

  // Panel açılınca odak buraya gelir (ekran okuyucu uyarıyı okusun).
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    panelRef.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <section ref={panelRef} tabIndex={-1} aria-labelledby={titleId} className={cn("glass-tint", styles.apiCreated)}>
      <h3 id={titleId} className={styles.apiCreatedTitle}>
        {created.replaced ? "Yeni adresin hazır" : "Adresin hazır"}
      </h3>
      <p className={styles.apiWarn}>
        <SolarIcon name="danger-triangle" size={16} className="mt-[1px] flex-none" />
        <span>
          Yalnız şimdi gösteriliyor. Kopyalayıp takvim uygulamana ekle; kaybedersen yeni adres al.
          {created.replaced ? " Eski adres artık çalışmıyor: takvim uygulamandaki eski takvimi kaldır." : ""}
        </span>
      </p>
      <code ref={codeRef} className={styles.apiCode} aria-label="Takvim adresi">
        {created.url}
      </code>
      <div className="flex flex-wrap items-center gap-[8px]">
        <Button size="md" onClick={() => void copy()}>
          {state === "done" ? (
            <>
              <SolarIcon name="check" size={18} />
              Kopyalandı
            </>
          ) : (
            "Adresi kopyala"
          )}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Ekledim, gizle
        </Button>
      </div>
      <p className={cn("m-0 text-lm-footnote font-medium", state === "failed" ? "text-[var(--warn-text)]" : "sr-only")} aria-live="polite">
        {state === "done" ? "Adres panoya kopyalandı." : state === "failed" ? "Kopyalanamadı; adres seçildi, elle kopyala." : ""}
      </p>
    </section>
  );
}

function ConfirmBox({
  label,
  text,
  action,
  busy,
  onCancel,
  onConfirm,
}: {
  label: string;
  text: string;
  action: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    confirmRef.current?.focus();
  }, []);
  return (
    <div role="group" aria-label={label} className={styles.apiConfirm}>
      <p className="m-0 text-lm-footnote text-[var(--ink2)]">{text}</p>
      <div className="flex flex-wrap justify-end gap-[8px]">
        <Button variant="tint" onClick={onCancel} disabled={busy}>
          Vazgeç
        </Button>
        <Button ref={confirmRef} variant="danger" size="md" loading={busy} onClick={onConfirm}>
          {action}
        </Button>
      </div>
    </div>
  );
}

function SharedNote() {
  return (
    <section className="mt-[20px]" aria-labelledby="calendar-feed-shared-title">
      <p id="calendar-feed-shared-title" className="lm-cap">
        Takvimde ne görünür
      </p>
      <ul className="m-0 mb-[10px] mt-[4px] grid list-disc gap-[6px] pl-[22px] text-lm-body text-[var(--ink)] marker:text-[var(--ink2)]">
        <li>
          Görevin adı, günü ve saati; son {CALENDAR_FEED_LIMITS.pastDays} gün ve önümüzdeki bir yıl. Tamamlananlar ✓ ile kalır,
          sildiğin görev kalkar.
        </li>
        <li>Saati olup bitişi olmayan görev {CALENDAR_FEED_LIMITS.defaultDurationMinutes} dakikalık, saatsiz görev tüm gün görünür.</li>
        <li>Açıklama, etiket ve öncelik gönderilmez.</li>
      </ul>
      <p className={styles.apiWarn}>
        <SolarIcon name="lock-keyhole" size={16} className="mt-[1px] flex-none" />
        <span>Adresi bilen herkes bu bilgileri görebilir; kimseyle paylaşma. Sızdığını düşünürsen yeni adres al.</span>
      </p>
    </section>
  );
}

function Guide({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const contentId = useId();
  const quote = (value: ReactNode) => <strong className="font-medium">“{value}”</strong>;

  return (
    <section className="mt-[20px]" aria-label="Google Takvim'e nasıl eklenir">
      <button type="button" className={styles.apiGuideToggle} aria-expanded={open} aria-controls={contentId} onClick={onToggle}>
        <span>Google Takvim&apos;e nasıl eklenir</span>
        <SolarIcon name="alt-arrow-down" size={18} className={cn("flex-none transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div id={contentId}>
          <p className="lm-sub m-0 mb-[6px]">
            Bu adım bir kez ve bilgisayardan yapılır: Google Takvim&apos;in telefon uygulaması adresle takvim eklemeyi desteklemiyor.
          </p>
          <ol className={styles.apiSteps}>
            <li>Adresi kopyala ve bilgisayarda calendar.google.com&apos;u aç (telefonda kullandığın Google hesabıyla).</li>
            <li>
              Soldaki {quote("Diğer takvimler")} başlığının yanındaki + düğmesine bas, {quote("URL ile")} seçeneğini seç.
            </li>
            <li>Adresi yapıştır ve {quote("Takvim ekle")}ye bas. Takvim {quote("Diğer takvimler")} altında görünür.</li>
            <li>
              Telefonda görevler görünmezse Google Takvim uygulamasında menü › {quote("Ayarlar")} › eklediğin takvim ›{" "}
              {quote("Senkronizasyon")} ayarını aç.
            </li>
          </ol>
          <p className="lm-hint m-0">
            Google adresi kendi zamanlamasıyla okur; yeni ya da değişen görev birkaç saat sonra, bazen daha geç görünür (Google bu
            süreyi belgelemiyor, hızlandırılamıyor). Görevler takvimde salt okunurdur. Adresin okunup okunmadığını buradaki
            {" "}“Son okunma” satırından görebilirsin.
          </p>
          <p className="lm-hint m-0 mt-[8px]">
            Apple Takvim, Outlook ve diğerleri: {quote("Abone ol")} ya da {quote("İnternetten takvim ekle")} seçeneğine aynı adresi
            yapıştır.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function CalendarFeedSheetBody({ api, onClose }: { api: CalendarFeedApi; onClose: () => void }) {
  const { status, feed, reload, create, remove } = api;
  const { showToast } = useToast();
  const canWrite = useCanWriteOnline();
  const createRef = useRef<HTMLButtonElement>(null);
  const renewRef = useRef<HTMLButtonElement>(null);
  const [created, setCreated] = useState<CreatedCalendarFeed | null>(null);
  const [busy, setBusy] = useState<"create" | "renew" | "close" | null>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [error, setError] = useState("");
  // Kurulum adımları adres yokken açık başlar.
  const [guideOpen, setGuideOpen] = useState(() => status === "ready" && !feed);
  // Panel yalnız tarayıcıda çizilir (Sheet portal'ı); adres sayfanın kökenidir.
  const [origin] = useState(() => (typeof window === "undefined" ? "" : window.location.origin));
  const now = new Date();

  const handleCreate = async (mode: "create" | "renew") => {
    if (busy || !canWrite) return;
    setBusy(mode);
    setError("");
    const result = await create(origin);
    setBusy(null);
    setConfirming(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCreated(result.data);
    setGuideOpen(true);
    if (result.data.replaced) showToast({ text: "Yeni adres hazır; eskisi artık çalışmıyor", kind: "info" });
  };

  const handleClose = async () => {
    if (busy || !canWrite) return;
    setBusy("close");
    setError("");
    const result = await remove();
    setBusy(null);
    setConfirming(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setCreated(null);
    window.requestAnimationFrame(() => createRef.current?.focus());
    showToast({ text: "Takvim adresi kapatıldı", kind: "delete" });
  };

  return (
    <>
      {created ? (
        <CreatedFeedPanel
          key={created.url}
          created={created}
          onDone={() => {
            setCreated(null);
            // Kutu kalktı: odak adres satırındaki ilk eyleme.
            window.requestAnimationFrame(() => renewRef.current?.focus());
          }}
        />
      ) : null}

      <p className="lm-cap">Adres</p>
      {status === "loading" ? (
        <p className="lm-sub m-[4px]" aria-live="polite">
          Adres yükleniyor…
        </p>
      ) : null}
      {status === "error" ? (
        <div className="flex flex-wrap items-center gap-x-[8px]">
          <p role="alert" className="lm-err m-0 min-w-0 flex-1">
            Adresin durumu okunamadı.
          </p>
          <Button variant="ghost" onClick={() => void reload()}>
            Tekrar dene
          </Button>
        </div>
      ) : null}

      {status === "ready" && !feed ? (
        <div className="mt-[4px] grid gap-[10px]">
          <p className="lm-sub m-0">
            Henüz adres yok. Oluşturunca takvim uygulamana ekleyeceğin gizli bir adres alırsın; görevlerin orada kendiliğinden
            görünür.
          </p>
          <div>
            <Button ref={createRef} size="md" loading={busy === "create"} disabled={!canWrite} onClick={() => void handleCreate("create")}>
              <SolarIcon name="calendar-add" size={18} />
              Adres oluştur
            </Button>
          </div>
        </div>
      ) : null}

      {status === "ready" && feed ? (
        <div className={styles.apiKey}>
          <div className="min-w-0">
            <p className={styles.apiKeyName}>Adres açık</p>
            <p className={styles.apiKeyMeta}>
              <span className={styles.apiPrefix}>{feed.prefix}…</span>
              {" · "}
              {calendarFeedDetail(feed, now)}
            </p>
            {created ? null : (
              <p className="m-0 mt-[6px] text-lm-footnote text-[var(--ink2)]">
                Adres güvenlik için yalnız oluşturulurken gösterilir. Yeniden gerekirse yeni adres al; eskisi çalışmaz olur.
              </p>
            )}
          </div>
          {confirming === null ? (
            <div className="col-span-full mt-[8px] flex flex-wrap gap-[8px]">
              <Button ref={renewRef} variant="tint" disabled={!canWrite} onClick={() => setConfirming("renew")}>
                <SolarIcon name="restart" size={18} />
                Yeni adres al
              </Button>
              <Button variant="ghost" className="px-[10px] text-[var(--rose-text)]" disabled={!canWrite} onClick={() => setConfirming("close")}>
                Adresi kapat
              </Button>
            </div>
          ) : null}
          {confirming === "renew" ? (
            <ConfirmBox
              label="Yeni adres alınsın mı?"
              text="Eski adres hemen çalışmayı bırakır. Takvim uygulamandaki eski takvimi kaldırıp yeni adresi eklemen gerekir."
              action="Yeni adres al"
              busy={busy === "renew"}
              onCancel={() => {
                setConfirming(null);
                window.requestAnimationFrame(() => renewRef.current?.focus());
              }}
              onConfirm={() => void handleCreate("renew")}
            />
          ) : null}
          {confirming === "close" ? (
            <ConfirmBox
              label="Adres kapatılsın mı?"
              text="Takvim uygulaman bu adresi artık okuyamaz. Eklediğin takvimi oradan da kaldır; yoksa son okunan görevler orada kalabilir."
              action="Adresi kapat"
              busy={busy === "close"}
              onCancel={() => {
                setConfirming(null);
                window.requestAnimationFrame(() => renewRef.current?.focus());
              }}
              onConfirm={() => void handleClose()}
            />
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="lm-err">
          {error}
        </p>
      ) : null}
      {!canWrite && status === "ready" ? <OnlineRequiredNote className="mt-[8px]" /> : null}

      <SharedNote />
      <Guide open={guideOpen} onToggle={() => setGuideOpen((value) => !value)} />

      <Button variant="tint" size="lg" fullWidth className="mt-[16px] lg:hidden" onClick={onClose}>
        Tamam
      </Button>
    </>
  );
}

export function CalendarFeedSheet({
  open,
  onClose,
  api,
  returnFocusFallbackRef,
}: {
  open: boolean;
  onClose: () => void;
  api: CalendarFeedApi;
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}) {
  // Her açılış taze başlar: yeni adres, onaylar ve hatalar panel kapanınca unutulur.
  const session = useOpenSession(open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="lg"
      title="Takvim adresi"
      description="Görevlerin Google Takvim gibi bir takvim uygulamasında, onun widget'ında ve saatinde görünür. Tek yönlüdür: takvimdeki değişiklik LumiMate'e dönmez."
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      <CalendarFeedSheetBody key={session} api={api} onClose={onClose} />
    </Sheet>
  );
}
