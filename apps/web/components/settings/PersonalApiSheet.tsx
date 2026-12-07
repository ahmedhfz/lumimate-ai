"use client";

import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { OnlineRequiredNote } from "@/components/offline/PendingMark";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, IconButton, Sheet, TextField, useToast } from "@/components/ui/glass";
import { useCanWriteOnline } from "@/lib/offline/use-offline";
import { PERSONAL_API_LIMITS } from "@/lib/personal-api/constants";
import { cn } from "@/lib/utils";
import {
  activeKeys,
  keyDetail,
  keyNameError,
  normalizeKeyName,
  shortcutExamples,
  type CreatedPersonalApiKey,
  type PersonalApiKey,
} from "./personal-api-model";
import type { PersonalApiKeysApi } from "./use-personal-api-keys";
import styles from "./settings.module.css";

// Ana ekran kısayolları paneli: yeni anahtar (bir kez gösterilir, kopyala), anahtar listesi (son kullanım, satır içi
// onaylı iptal) ve "Nasıl kurulur" (HTTP Shortcuts adımları, su ve görev örnekleri). Anahtarın kendisi yalnız bu
// panelin belleğinde durur; panel kapanınca unutulur. Çevrimdışıyken üretme ve iptal kapalıdır.

const COPY_FEEDBACK_MS = 2000;

type CopyState = "idle" | "done" | "failed";

/** Panoya kopyalar; olmazsa (izin, güvensiz köken) metni seçili bırakır ki elle kopyalansın. Takvim adresi paneli de kullanır. */
export function useCopy(text: string, fallbackRef: RefObject<HTMLElement | null>) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), COPY_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      const node = fallbackRef.current;
      if (node) window.getSelection()?.selectAllChildren(node);
      setState("failed");
    }
  };

  return { state, copy };
}

function CopyButton({ text, label, targetRef }: { text: string; label: string; targetRef: RefObject<HTMLElement | null> }) {
  const { state, copy } = useCopy(text, targetRef);
  return (
    <>
      <Button variant="ghost" className="min-w-[88px] flex-none px-[8px]" aria-label={`${label} kopyala`} onClick={() => void copy()}>
        {state === "done" ? (
          <>
            <SolarIcon name="check" size={18} />
            Kopyalandı
          </>
        ) : (
          "Kopyala"
        )}
      </Button>
      <span className="sr-only" aria-live="polite">
        {state === "done" ? `${label} kopyalandı.` : state === "failed" ? `${label} kopyalanamadı; metin seçildi, elle kopyala.` : ""}
      </span>
    </>
  );
}

function CreatedKeyPanel({ created, onDone }: { created: CreatedPersonalApiKey; onDone: () => void }) {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const codeRef = useRef<HTMLElement>(null);
  const { state, copy } = useCopy(created.key, codeRef);

  // Panel açılınca odak buraya gelir (ekran okuyucu uyarıyı okusun; alan formda kalmasın).
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    panelRef.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <section ref={panelRef} tabIndex={-1} aria-labelledby={titleId} className={cn("glass-tint", styles.apiCreated)}>
      <h3 id={titleId} className={styles.apiCreatedTitle}>
        Anahtarın hazır: {created.name}
      </h3>
      <p className={styles.apiWarn}>
        <SolarIcon name="danger-triangle" size={16} className="mt-[1px] flex-none" />
        <span>Yalnız şimdi gösteriliyor. Kopyalayıp kısayol uygulamasına yapıştır; kaybedersen iptal edip yenisini oluştur.</span>
      </p>
      <code ref={codeRef} className={styles.apiCode} aria-label="Kişisel API anahtarı">
        {created.key}
      </code>
      <div className="flex flex-wrap items-center gap-[8px]">
        <Button size="md" onClick={() => void copy()}>
          {state === "done" ? (
            <>
              <SolarIcon name="check" size={18} />
              Kopyalandı
            </>
          ) : (
            "Anahtarı kopyala"
          )}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Sakladım, gizle
        </Button>
      </div>
      <p className={cn("m-0 text-lm-footnote font-medium", state === "failed" ? "text-[var(--warn-text)]" : "sr-only")} aria-live="polite">
        {state === "done" ? "Anahtar panoya kopyalandı." : state === "failed" ? "Kopyalanamadı; anahtar seçildi, elle kopyala." : ""}
      </p>
    </section>
  );
}

function KeyItem({
  apiKey,
  now,
  confirming,
  revoking,
  canWrite,
  onAsk,
  onCancel,
  onConfirm,
}: {
  apiKey: PersonalApiKey;
  now: Date;
  confirming: boolean;
  revoking: boolean;
  canWrite: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const revoked = Boolean(apiKey.revokedAt);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  return (
    <li className={styles.apiKey} data-revoked={revoked || undefined}>
      <div className="min-w-0">
        <p className={styles.apiKeyName}>
          {apiKey.name}
          {revoked ? <span className="sr-only"> (iptal edildi)</span> : null}
        </p>
        <p className={styles.apiKeyMeta}>
          <span className={styles.apiPrefix}>{apiKey.prefix}…</span>
          {" · "}
          {keyDetail(apiKey, now)}
        </p>
      </div>
      {!revoked && !confirming ? (
        <Button
          variant="ghost"
          data-api-revoke=""
          className="flex-none px-[8px] text-[var(--rose-text)]"
          aria-label={`İptal et: ${apiKey.name}`}
          disabled={!canWrite}
          onClick={onAsk}
        >
          İptal et
        </Button>
      ) : null}
      {confirming ? (
        <div role="group" aria-label={`${apiKey.name} iptal edilsin mi?`} className={styles.apiConfirm}>
          <p className="m-0 text-lm-footnote text-[var(--ink2)]">
            Bu anahtarı kullanan kısayollar çalışmayı bırakır. Geri alınamaz.
          </p>
          <div className="flex flex-wrap justify-end gap-[8px]">
            <Button variant="tint" onClick={onCancel} disabled={revoking}>
              Vazgeç
            </Button>
            <Button ref={confirmRef} variant="danger" size="md" loading={revoking} onClick={onConfirm}>
              Anahtarı iptal et
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** Adresi "/" sonrasından kırılabilir yapar (<wbr>); sığmayan adres kelime ortasından bölünmez. Metin değişmez. */
function withPathBreaks(text: string): ReactNode[] {
  // "https://" bölünmez: yalnız tek "/" (yol ayracı) sonrası kırılma noktasıdır.
  const parts: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "/" && text[index - 1] !== "/" && text[index + 1] !== "/" && index + 1 < text.length) {
      parts.push(text.slice(start, index + 1));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? <wbr /> : null}
      {part}
    </Fragment>
  ));
}

function ExampleRow({ label, text, copyLabel }: { label: string; text: string; copyLabel: string }) {
  const codeRef = useRef<HTMLElement>(null);
  return (
    <div className={styles.apiExampleRow}>
      <span className={styles.apiExampleLabel}>{label}</span>
      <code ref={codeRef} className={styles.apiInlineCode}>
        {withPathBreaks(text)}
      </code>
      <CopyButton text={text} label={copyLabel} targetRef={codeRef} />
    </div>
  );
}

function Guide({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const contentId = useId();
  // Panel yalnız tarayıcıda çizilir (Sheet portal'ı); adres sayfanın kökenidir.
  const [origin] = useState(() => (typeof window === "undefined" ? "" : window.location.origin));
  const examples = shortcutExamples(origin);
  const code = (text: ReactNode) => <code className={styles.apiInlineCode}>{text}</code>;

  return (
    <section className="mt-[20px]" aria-label="Nasıl kurulur">
      <button type="button" className={styles.apiGuideToggle} aria-expanded={open} aria-controls={contentId} onClick={onToggle}>
        <span>Nasıl kurulur</span>
        <SolarIcon name="alt-arrow-down" size={18} className={cn("flex-none transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div id={contentId}>
          <ol className={styles.apiSteps}>
            <li>Play Store&apos;dan HTTP Shortcuts uygulamasını kur ve yeni bir kısayol oluştur.</li>
            <li>Yöntem {code("POST")}, adres aşağıdaki örneklerden biri.</li>
            <li>
              Başlık ekle: {code("Authorization")} değeri {code("Bearer <anahtarın>")}.
            </li>
            <li>Gövde türü JSON; örnekteki gövdeyi yapıştır.</li>
            <li>
              Kısayolu ana ekrana ekle. Cevaptaki {code("message")} ne olduğunu kısaca söyler; kısayolun yanıt ayarından bildirim
              olarak gösterebilirsin.
            </li>
          </ol>
          {examples.map((example) => (
            <div key={example.id} className={cn("glass-tint", styles.apiExample)}>
              <p className={styles.apiExampleTitle}>{example.title}</p>
              <ExampleRow label="POST" text={example.url || "…"} copyLabel={`${example.title} adresini`} />
              <ExampleRow label="Gövde" text={example.body} copyLabel={`${example.title} gövdesini`} />
              <p className="m-0 mt-[6px] text-lm-footnote text-[var(--ink2)]">{example.note}</p>
            </div>
          ))}
          <p className="lm-hint mt-[10px]">
            Sınır: dakikada {PERSONAL_API_LIMITS.requestsPerMinute}, günde {PERSONAL_API_LIMITS.requestsPerDay} istek. Tasker gibi
            başka bir uygulama da aynı adres, başlık ve gövdeyle çalışır.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function PersonalApiSheetBody({ api, onClose }: { api: PersonalApiKeysApi; onClose: () => void }) {
  const { status, keys, reload, create, revoke } = api;
  const { showToast } = useToast();
  const canWrite = useCanWriteOnline();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [created, setCreated] = useState<CreatedPersonalApiKey | null>(null);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState("");
  const active = activeKeys(keys);
  const atLimit = active.length >= PERSONAL_API_LIMITS.maxActiveKeys;
  // Kurulum adımları anahtar yokken açık başlar.
  const [guideOpen, setGuideOpen] = useState(() => status === "ready" && active.length === 0);
  const now = new Date();

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating || !canWrite || atLimit) return;
    const invalid = keyNameError(name);
    if (invalid) {
      setCreateError(invalid);
      inputRef.current?.focus();
      return;
    }
    setCreating(true);
    setCreateError("");
    const result = await create(name);
    setCreating(false);
    if (!result.ok) {
      setCreateError(result.error);
      inputRef.current?.focus();
      return;
    }
    setName("");
    setCreated(result.data);
  };

  const handleRevoke = async (key: PersonalApiKey) => {
    if (revokingId) return;
    setRevokingId(key.id);
    setRevokeError("");
    const result = await revoke(key.id);
    setRevokingId(null);
    setConfirmId(null);
    if (!result.ok) {
      setRevokeError(result.error);
      return;
    }
    if (created?.id === key.id) setCreated(null);
    // İptal düğmesi kalktı: odak sıradaki iptal düğmesine, yoksa ad alanına.
    window.requestAnimationFrame(() => {
      const next = listRef.current?.querySelector<HTMLButtonElement>("button[data-api-revoke]:not([disabled])");
      (next ?? inputRef.current)?.focus();
    });
    showToast({ text: `Anahtar iptal edildi: ${key.name}`, kind: "delete" });
  };

  return (
    <>
      {created ? <CreatedKeyPanel created={created} onDone={() => setCreated(null)} /> : null}

      <p className="lm-cap">Anahtarlar</p>
      {status === "loading" ? (
        <p className="lm-sub m-[4px]" aria-live="polite">
          Anahtarlar yükleniyor…
        </p>
      ) : null}
      {status === "error" ? (
        <div className="flex flex-wrap items-center gap-x-[8px]">
          <p role="alert" className="lm-err m-0 min-w-0 flex-1">
            Anahtarlar yüklenemedi.
          </p>
          <Button variant="ghost" onClick={() => void reload()}>
            Tekrar dene
          </Button>
        </div>
      ) : null}
      {status === "ready" && keys.length === 0 ? <p className="lm-sub m-[4px]">Henüz anahtar yok.</p> : null}
      {keys.length > 0 ? (
        <ul ref={listRef} aria-label="Anahtarlar" className="m-0 mt-[4px] flex list-none flex-col p-0">
          {keys.map((key) => (
            <KeyItem
              key={key.id}
              apiKey={key}
              now={now}
              confirming={confirmId === key.id}
              revoking={revokingId === key.id}
              canWrite={canWrite}
              onAsk={() => {
                setRevokeError("");
                setConfirmId(key.id);
              }}
              onCancel={() => setConfirmId(null)}
              onConfirm={() => void handleRevoke(key)}
            />
          ))}
        </ul>
      ) : null}
      {revokeError ? (
        <p role="alert" className="lm-err">
          {revokeError}
        </p>
      ) : null}

      {status === "ready" ? (
        <form onSubmit={handleCreate} className="mt-[16px]" aria-labelledby="api-key-create-title">
          <p id="api-key-create-title" className="lm-cap">
            Yeni anahtar
          </p>
          <TextField
            ref={inputRef}
            className="mt-[8px]"
            label="Anahtar adı"
            placeholder="Örn. Telefonum"
            autoComplete="off"
            maxLength={PERSONAL_API_LIMITS.keyNameMax}
            readOnly={creating}
            disabled={!canWrite || atLimit}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (createError) setCreateError("");
            }}
            error={createError || null}
            hint={
              atLimit
                ? `En çok ${PERSONAL_API_LIMITS.maxActiveKeys} etkin anahtar olabilir; yenisi için birini iptal et.`
                : undefined
            }
            trailing={
              <IconButton
                type="submit"
                label="Anahtar oluştur"
                variant="primary"
                disabled={!canWrite || atLimit || !normalizeKeyName(name)}
                aria-busy={creating || undefined}
              >
                {creating ? <span aria-hidden="true" className="lm-spin" /> : <SolarIcon name="add" size={20} />}
              </IconButton>
            }
          />
          {!canWrite ? <OnlineRequiredNote className="mt-[8px]" /> : null}
        </form>
      ) : null}

      <Guide open={guideOpen} onToggle={() => setGuideOpen((value) => !value)} />

      <Button variant="tint" size="lg" fullWidth className="mt-[16px] lg:hidden" onClick={onClose}>
        Tamam
      </Button>
    </>
  );
}

export function PersonalApiSheet({
  open,
  onClose,
  api,
  returnFocusFallbackRef,
}: {
  open: boolean;
  onClose: () => void;
  api: PersonalApiKeysApi;
  returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}) {
  // Her açılış taze başlar: yeni anahtar, taslak ad ve hatalar panel kapanınca unutulur.
  const session = useOpenSession(open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="lg"
      title="Ana ekran kısayolları"
      description="HTTP Shortcuts ya da Tasker gibi uygulamalar kişisel anahtarla tek dokunuşla su ve görev ekler."
      returnFocusFallbackRef={returnFocusFallbackRef}
    >
      <PersonalApiSheetBody key={session} api={api} onClose={onClose} />
    </Sheet>
  );
}
