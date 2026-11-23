"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet, useToast } from "@/components/ui/glass";
import { MEMORY_SECTIONS } from "@/lib/ai/memory/document";
import { MEMORY_SOURCE_LABELS, type MemoryVersionView, type MemoryView } from "@/lib/ai/memory/view";
import { cn } from "@/lib/utils";
import type { MemoryDocumentApi } from "./use-memory-document";
import styles from "./settings.module.css";

// "Lumi'nin belleği" paneli: tek bellek belgesi bölüm bölüm okunur (bölüm başlığı + tint grupta ince çizgili notlar),
// "Düzenle" belgeyi düz metin olarak açar (başlıklar "## " ile, her satır bir not), "Geçmiş" son 30 sürümü (ne zaman,
// kim, ne değişti) ve "Bu sürüme dön"ü gösterir, "Belleği temizle" satır içi onayla boş bir sürüm yazar (geçmiş kalır).
// Eski satır satır kayıtlar henüz taşınmadıysa panel açılınca bir kez taşınır. Yazmalar iyimser değildir; sürüm çakışmasında
// güncel belge yüklenir ve not gösterilir.

type View = "document" | "edit" | "history";

const numberFormat = new Intl.NumberFormat("tr-TR");
const timeFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

function formatWhen(iso: string) {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? timeFormat.format(new Date(time)) : "";
}

function noteCount(count: number) {
  return `${count} not`;
}

function MemorySections({ memory }: { memory: MemoryView }) {
  return (
    <div className="flex flex-col gap-[14px]">
      {memory.sections.map((group) => (
        <section key={group.section} aria-label={group.section}>
          <h3 className="lm-cap m-0 mb-[6px] px-[4px]">{group.section}</h3>
          <ul className={cn("glass-tint", styles.memList)}>
            {group.lines.map((line, index) => (
              <li key={index} className={styles.memLine}>
                {line}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function MemoryEditor({
  memory,
  save,
  onDone,
  onCancel,
}: {
  memory: MemoryView;
  save: MemoryDocumentApi["save"];
  onDone: () => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(memory.content);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const errorId = useId();
  const length = text.trim().length;
  const over = length > memory.hardLimit && length > memory.length;

  useEffect(() => {
    areaRef.current?.focus({ preventScroll: true });
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || over) return;
    setSaving(true);
    setError("");
    const result = await save(text);
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      areaRef.current?.focus();
      return;
    }
    onDone();
  };

  return (
    <form onSubmit={handleSubmit} aria-label="Belleği düzenle" aria-busy={saving || undefined} className="flex flex-col">
      <p id={hintId} className="m-0 px-[4px] text-lm-footnote text-[var(--ink2)]">
        Her satır bir not. Başlıklar “## ” ile yazılır: {MEMORY_SECTIONS.join(", ")}.
      </p>
      <label className={cn("glass-tint lm-field mt-[10px] h-auto items-start rounded-[16px]", error && "lm-bad")}>
        <span className="sr-only">Bellek metni</span>
        <textarea
          ref={areaRef}
          value={text}
          readOnly={saving}
          spellCheck
          aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
          aria-invalid={error ? true : undefined}
          onChange={(event) => {
            setText(event.target.value);
            if (error) setError("");
          }}
          className={cn("lm-in", styles.memArea)}
        />
      </label>
      <div className="mt-[6px] flex items-start justify-between gap-[12px] px-[4px]">
        {error ? (
          <p id={errorId} role="alert" className="lm-err m-0 min-w-0 flex-1">
            {error}
          </p>
        ) : (
          <span className="flex-1" />
        )}
        <span className={cn("flex-none text-lm-caption tabular-nums", over ? "text-[var(--rose-text)]" : "text-[var(--ink2)]")}>
          {numberFormat.format(length)} / {numberFormat.format(memory.hardLimit)}
        </span>
      </div>
      <div className="mt-[12px] flex flex-wrap justify-end gap-[8px]">
        <Button variant="ghost" onClick={onCancel} disabled={saving}>
          Vazgeç
        </Button>
        <Button type="submit" size="md" loading={saving} disabled={over}>
          Kaydet
        </Button>
      </div>
    </form>
  );
}

function VersionChanges({ version }: { version: MemoryVersionView }) {
  const shown = version.changes.slice(0, 3);
  const rest = version.changes.length - shown.length;
  if (version.changes.length === 0) return null;
  return (
    <ul className="m-0 mt-[4px] flex list-none flex-col gap-[2px] p-0">
      {shown.map((change, index) => (
        <li key={index} className="grid grid-cols-[12px_minmax(0,1fr)] gap-x-[6px] text-lm-footnote text-[var(--ink2)]">
          <span aria-hidden="true">{change.kind === "add" ? "+" : change.kind === "delete" ? "−" : "~"}</span>
          <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">
            <span className="sr-only">{change.kind === "add" ? "Eklendi: " : change.kind === "delete" ? "Silindi: " : "Güncellendi: "}</span>
            {change.kind === "delete" ? <s>{change.before}</s> : change.after}
          </span>
        </li>
      ))}
      {rest > 0 ? <li className="pl-[18px] text-lm-footnote text-[var(--ink2)]">+{rest} değişiklik daha</li> : null}
    </ul>
  );
}

function MemoryHistory({
  data,
  current,
  onBack,
  onRestored,
}: {
  data: MemoryDocumentApi;
  current: number;
  onBack: () => void;
  onRestored: (version: number) => void;
}) {
  const [state, setState] = useState<{ status: "loading" } | { status: "error"; error: string } | { status: "ready"; versions: MemoryVersionView[] }>({
    status: "loading",
  });
  const [restoring, setRestoring] = useState<number | null>(null);
  const [error, setError] = useState("");
  const { loadVersions, restore } = data;

  useEffect(() => {
    let alive = true;
    void loadVersions().then((result) => {
      if (!alive) return;
      setState(result.ok ? { status: "ready", versions: result.data } : { status: "error", error: result.error });
    });
    return () => {
      alive = false;
    };
  }, [loadVersions, current]);

  const handleRestore = async (version: number) => {
    if (restoring !== null) return;
    setRestoring(version);
    setError("");
    const result = await restore(version);
    setRestoring(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onRestored(version);
  };

  return (
    <div className="flex flex-col">
      <button type="button" onClick={onBack} className="lm-link -ml-[6px] min-h-[44px] gap-[4px] self-start px-[6px] text-lm-footnote">
        <SolarIcon name="alt-arrow-left" size={16} />
        Belleğe dön
      </button>
      {state.status === "loading" ? (
        <p className="lm-sub m-[4px]" aria-live="polite">
          Geçmiş yükleniyor…
        </p>
      ) : null}
      {state.status === "error" ? (
        <p role="alert" className="lm-err">
          {state.error}
        </p>
      ) : null}
      {state.status === "ready" && state.versions.length === 0 ? <p className="lm-sub m-[4px]">Henüz sürüm yok.</p> : null}
      {state.status === "ready" && state.versions.length > 0 ? (
        <ol aria-label="Bellek sürümleri" className={cn("glass-tint mt-[4px]", styles.memList)}>
          {state.versions.map((version) => {
            const isCurrent = version.version === current;
            return (
              <li key={version.version} className={styles.memVersion}>
                <div className="min-w-0 flex-1">
                  <p className="m-0 flex flex-wrap items-center gap-x-[8px] text-lm-body font-medium text-[var(--ink)]">
                    <span>{formatWhen(version.createdAt)}</span>
                    {isCurrent ? <span className={styles.memCurrent}>Şu anki</span> : null}
                  </p>
                  <p className="m-0 text-lm-footnote text-[var(--ink2)]">{MEMORY_SOURCE_LABELS[version.source]}</p>
                  <VersionChanges version={version} />
                  {/* Düğme değişikliklerin altında: dar telefonda satır metinleri sağdaki düğme yüzünden kısalmasın. */}
                  {isCurrent ? null : (
                    <Button
                      variant="ghost"
                      className="-mb-[8px] -ml-[6px] gap-[4px] px-[6px] text-lm-footnote"
                      loading={restoring === version.version}
                      aria-disabled={(restoring !== null && restoring !== version.version) || undefined}
                      aria-label={`${formatWhen(version.createdAt)} sürümüne dön`}
                      onClick={() => void handleRestore(version.version)}
                    >
                      <SolarIcon name="restart" size={15} />
                      Bu sürüme dön
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
      {error ? (
        <p role="alert" className="lm-err">
          {error}
        </p>
      ) : null}
      {/* Uzun geçmişin sonunda da dönüş: en üstteki "Belleğe dön"e geri kaydırmak gerekmesin. */}
      {state.status === "ready" && state.versions.length > 0 ? (
        <Button variant="tint" size="lg" fullWidth className="mt-[16px]" onClick={onBack}>
          Belleğe dön
        </Button>
      ) : null}
    </div>
  );
}

function ClearMemory({ onClear }: { onClear: () => Promise<boolean> }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="lm-link min-h-[44px] self-start px-[4px] text-lm-footnote text-[var(--rose-text)]">
        Belleği temizle
      </button>
    );
  }
  return (
    <div role="group" aria-label="Belleği temizle" className={cn("glass-tint mt-[4px] rounded-[16px] p-[12px]")}>
      <p className="m-0 text-lm-footnote text-[var(--ink)]">Bütün notlar silinir. İstersen “Geçmiş”ten geri yükleyebilirsin.</p>
      <div className="mt-[10px] flex flex-wrap justify-end gap-[8px]">
        <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
          Vazgeç
        </Button>
        <Button
          variant="danger"
          size="md"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            const done = await onClear();
            setBusy(false);
            if (done) setConfirming(false);
          }}
        >
          Temizle
        </Button>
      </div>
    </div>
  );
}

function MemorySheetBody({ data, onClose }: { data: MemoryDocumentApi; onClose: () => void }) {
  const { showToast } = useToast();
  const [view, setView] = useState<View>("document");
  const { status, memory, loadError, reload, migrating } = data;
  const migrationStarted = useRef(false);
  // Taşıma başarısız olduysa: panelde dönen gösterge yerine hata ve "Tekrar dene" (toast panel başlığını örtüyordu).
  const [migrationError, setMigrationError] = useState("");
  const { migrate } = data;

  // Eski kayıtlar henüz tek belgeye taşınmadıysa panel ilk açıldığında bir kez taşınır.
  useEffect(() => {
    if (!memory?.needsMigration || migrationStarted.current) return;
    migrationStarted.current = true;
    void migrate().then((result) => {
      if (result.ok) showToast({ text: "Belleğin tek belgeye taşındı", kind: "done" });
      else setMigrationError(result.error);
    });
  }, [memory?.needsMigration, migrate, showToast]);

  const retryMigration = () => {
    if (migrating) return;
    setMigrationError("");
    void migrate().then((result) => {
      if (result.ok) showToast({ text: "Belleğin tek belgeye taşındı", kind: "done" });
      else setMigrationError(result.error);
    });
  };

  if (status === "loading" && !memory) {
    return (
      <p className="lm-sub m-[4px]" aria-live="polite">
        Bellek yükleniyor…
      </p>
    );
  }

  if (status === "error" && !memory) {
    return (
      <div className="flex flex-wrap items-center gap-x-[8px]">
        <p role="alert" className="lm-err m-0 min-w-0 flex-1">
          {loadError}
        </p>
        <Button variant="ghost" onClick={() => void reload()}>
          Tekrar dene
        </Button>
      </div>
    );
  }

  if (!memory) return null;

  if (view === "edit") {
    return (
      <MemoryEditor
        memory={memory}
        save={data.save}
        onCancel={() => setView("document")}
        onDone={() => {
          setView("document");
          showToast({ text: "Bellek kaydedildi", kind: "done" });
        }}
      />
    );
  }

  if (view === "history") {
    return (
      <MemoryHistory
        data={data}
        current={memory.version}
        onBack={() => setView("document")}
        onRestored={() => {
          setView("document");
          showToast({ text: "Sürüm geri yüklendi", kind: "done" });
        }}
      />
    );
  }

  const busy = migrating || memory.needsMigration;

  return (
    <div className="flex flex-col">
      {busy && migrationError && !migrating ? (
        <div className="mb-[12px] flex flex-wrap items-center gap-x-[8px] px-[4px]">
          <p role="alert" className="lm-err m-0 min-w-0 flex-1">
            {migrationError}
          </p>
          <Button variant="ghost" onClick={retryMigration}>
            Tekrar dene
          </Button>
        </div>
      ) : busy ? (
        <p className={cn("m-0 mb-[12px] flex items-center gap-[8px] px-[4px] text-lm-footnote text-[var(--ink2)]")} role="status">
          <span aria-hidden="true" className="lm-spin !h-[14px] !w-[14px] !border-2" />
          Eski kayıtların tek belgeye taşınıyor…
        </p>
      ) : null}

      {!memory.enabled ? (
        <p className={cn("glass-tint m-0 mb-[14px] flex items-start gap-[8px] rounded-[16px] px-[12px] py-[10px] text-lm-footnote text-[var(--ink)]")}>
          <SolarIcon name="info-circle" size={16} className="mt-[1px] flex-none text-[var(--ink2)]" />
          <span>Bellek kapalı: Lumi bu notları kullanmıyor ve yeni not eklemiyor. AI ayarlarındaki anahtardan açabilirsin.</span>
        </p>
      ) : null}

      {memory.lineCount === 0 ? (
        <p className="lm-sub m-[4px]">
          Bellekte henüz not yok. Sohbette kendinden söz ettikçe Lumi buraya not alır; “Bunu hatırla: …” da yazabilirsin.
        </p>
      ) : (
        <MemorySections memory={memory} />
      )}

      <div className="mt-[16px] flex flex-wrap items-center gap-[8px]">
        <Button variant="tint" onClick={() => setView("edit")} disabled={busy}>
          <SolarIcon name="pen-new-square" size={18} />
          Düzenle
        </Button>
        <Button variant="ghost" className="gap-[6px] px-[10px]" onClick={() => setView("history")} disabled={busy}>
          <SolarIcon name="history" size={18} />
          Geçmiş
        </Button>
        <span className="ml-auto text-lm-caption tabular-nums text-[var(--ink2)]">
          {numberFormat.format(memory.length)} / {numberFormat.format(memory.hardLimit)}
        </span>
      </div>

      {memory.lineCount > 0 && !busy ? (
        <div className="mt-[8px] flex flex-col">
          <ClearMemory
            onClear={async () => {
              const result = await data.save("");
              showToast(result.ok ? { text: "Bellek temizlendi", kind: "info" } : { text: result.error, kind: "info" });
              return result.ok;
            }}
          />
        </div>
      ) : null}

      <Button variant="tint" size="lg" fullWidth className="mt-[16px] lg:hidden" onClick={onClose}>
        Tamam
      </Button>
    </div>
  );
}

export function MemorySheet({ open, onClose, data }: { open: boolean; onClose: () => void; data: MemoryDocumentApi }) {
  // Her açılış taze gövdeyle başlar (düzenleme ya da geçmiş görünümü kalmaz).
  const session = useOpenSession(open);
  const count = data.memory && data.memory.lineCount > 0 ? data.memory.lineCount : null;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="lg"
      title="Lumi'nin belleği"
      headerExtra={count ? <span className="flex-none text-lm-caption font-medium text-[var(--ink2)]">{noteCount(count)}</span> : null}
    >
      <MemorySheetBody key={session} data={data} onClose={onClose} />
    </Sheet>
  );
}
