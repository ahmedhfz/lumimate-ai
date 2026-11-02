"use client";

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Chip, IconButton, Sheet, TextField, useToast } from "@/components/ui/glass";
import type { UserMemoryType } from "@/lib/ai/memory-builder";
import { defaultMemoryType, memoryMaxLength, memoryTypeOption, memoryTypeOptions } from "./settings-data";
import type { MemoryRow, useMemories } from "./use-settings-data";
import styles from "./settings.module.css";

// Kayıtlı bilgiler paneli: liste (tür etiketi), satıra dokununca satır içi düzenleme (içerik + tür), sil + geri al,
// yeni bilgi ekle.
// Geri alma: sunucu yumuşak siler ve geri yükleme ucu yok; aynı içerik ve türle yeniden kaydedilir (önem türden türetilir).
// Düzenleme iyimser değildir: kayıt sunucu onaylayınca güncellenir; hata (geçersiz, hassas, silinmiş, aynısı var) alanın
// altında gösterilir ve düzenleme açık kalır. Esc ve "Vazgeç" düzenlemeden çıkar (panel açık kalır).

type MemoriesApi = ReturnType<typeof useMemories>;

function shorten(text: string, max = 60) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function TypeChips({
  value,
  onChange,
  disabled = false,
}: {
  value: UserMemoryType;
  onChange: (type: UserMemoryType) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label="Bilgi türü" className="mt-[10px] flex flex-wrap gap-[8px]">
      {memoryTypeOptions.map((option) => (
        <Chip
          key={option.value}
          selected={value === option.value}
          aria-disabled={disabled || undefined}
          onClick={() => {
            if (!disabled) onChange(option.value);
          }}
        >
          {option.label}
        </Chip>
      ))}
    </div>
  );
}

function MemoryEditor({
  memory,
  update,
  onCancel,
  onSaved,
}: {
  memory: MemoryRow;
  update: MemoriesApi["update"];
  onCancel: () => void;
  onSaved: (memory: MemoryRow) => void;
}) {
  const [content, setContent] = useState(memory.content);
  const [type, setType] = useState<UserMemoryType>(memory.type);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLLIElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onCancelRef.current = onCancel;
  });

  // Açılınca odak alanda, imleç metnin sonunda.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    rootRef.current?.scrollIntoView({ block: "nearest" });
  }, []);

  // Esc yalnız düzenlemeden çıkar. Panel Esc'i document'ta dinlediği için olay burada (öğe üzerinde, doğal dinleyiciyle)
  // durdurulur; React'in onKeyDown'ı da document'ta çalıştığından paneli durduramazdı.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      if (!savingRef.current) onCancelRef.current();
    };
    root.addEventListener("keydown", handleKeyDown);
    return () => root.removeEventListener("keydown", handleKeyDown);
  }, []);

  const trimmed = content.trim();
  const changed = trimmed !== memory.content || type !== memory.type;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current || !trimmed || !changed) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    const result = await update(memory.id, {
      ...(trimmed !== memory.content ? { content: trimmed } : {}),
      ...(type !== memory.type ? { type } : {}),
    });
    savingRef.current = false;
    if (!result.ok) {
      setSaving(false);
      setError(result.error);
      inputRef.current?.focus();
      return;
    }
    onSaved(result.data);
  };

  return (
    <li ref={rootRef} className={styles.memEditor}>
      <form onSubmit={handleSubmit} aria-label="Bilgiyi düzenle" aria-busy={saving || undefined}>
        <TextField
          ref={inputRef}
          label="Bilgiyi düzenle"
          autoComplete="off"
          maxLength={memoryMaxLength}
          readOnly={saving}
          value={content}
          onChange={(event) => {
            setContent(event.target.value);
            if (error) setError("");
          }}
          error={error || null}
          hint={content.length > memoryMaxLength - 60 ? `${content.length}/${memoryMaxLength}` : undefined}
        />
        <TypeChips value={type} onChange={setType} disabled={saving} />
        <div className="mt-[12px] flex flex-wrap justify-end gap-[8px]">
          <Button variant="ghost" onClick={onCancel} disabled={saving}>
            Vazgeç
          </Button>
          <Button type="submit" size="md" loading={saving} disabled={!trimmed || !changed}>
            Kaydet
          </Button>
        </div>
      </form>
    </li>
  );
}

function MemoryItem({
  memory,
  deleting,
  onEdit,
  onDelete,
}: {
  memory: MemoryRow;
  deleting: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const type = memoryTypeOption(memory.type);
  return (
    <li className="glass-tint flex items-center gap-[10px] rounded-[18px] pr-[4px] lg:min-h-[56px] lg:rounded-[16px] lg:pr-[6px]">
      {/* Satırın metin bölümü düzenlemeyi açar (içerik + tür). */}
      <button
        type="button"
        data-memory-edit={memory.id}
        aria-label={`Düzenle: ${memory.content} (${type.label})`}
        className={styles.memEdit}
        onClick={onEdit}
      >
        <span className={styles.tag} style={{ background: type.bg, color: type.fg }}>
          {type.label}
        </span>
        <span className="mt-[6px] block text-lm-body font-medium [overflow-wrap:anywhere] lg:mt-0 lg:min-w-0 lg:flex-1">
          {memory.content}
        </span>
      </button>
      {/* Silinirken disabled yerine aria-disabled: odaklı buton disabled olunca odak body'ye düşer (çift tıklamayı handler engeller). */}
      <IconButton
        label={`Bellek kaydını sil: ${shorten(memory.content)}`}
        variant="plain"
        data-memory-delete=""
        aria-disabled={deleting || undefined}
        aria-busy={deleting || undefined}
        className="text-[var(--rose-text)] lg:border lg:border-solid lg:border-[var(--glass-border)] lg:bg-[var(--light)]"
        onClick={onDelete}
      >
        {deleting ? <span aria-hidden="true" className="lm-spin !h-[16px] !w-[16px] !border-2" /> : <SolarIcon name="trash-bin-minimalistic" size={19} />}
      </IconButton>
    </li>
  );
}

function MemorySheetBody({
  data,
  onClose,
  inputRef,
}: {
  data: MemoriesApi;
  onClose: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { showToast } = useToast();
  const [draft, setDraft] = useState("");
  const [type, setType] = useState<UserMemoryType>(defaultMemoryType);
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Ekleme hatası alanın hata yuvasında (aria-invalid + aria-describedby), yazınca temizlenir; silme hatası listenin altında.
  const [addError, setAddError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const listRef = useRef<HTMLUListElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const { status, memories, loadError, reload } = data;

  const handleDelete = async (memory: MemoryRow, index: number) => {
    if (deletingId) return;
    setDeletingId(memory.id);
    setDeleteError("");
    const result = await data.remove(memory);
    setDeletingId(null);
    if (!result.ok) {
      setDeleteError(result.error);
      return;
    }
    // Silinen satırın butonu kalktı: odak listedeki bir sonraki (yoksa önceki) silme butonuna, liste boşsa ekleme alanına.
    window.requestAnimationFrame(() => {
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-memory-delete]");
      const next = buttons && buttons.length > 0 ? buttons[Math.min(index, buttons.length - 1)] : null;
      (next ?? inputRef.current)?.focus({ preventScroll: false });
    });
    showToast({
      text: "Bellek kaydı silindi",
      kind: "delete",
      onUndo: () => {
        void data.add(memory.content, memory.type, index).then((restored) => {
          if (!restored.ok) showToast({ text: restored.error, kind: "info" });
        });
      },
    });
  };

  // Düzenlemeden çıkınca odak satırın düzenleme düğmesine döner (düzenleyici DOM'dan kalktı). Odak, satır yeniden
  // çizildikten sonra (effect) verilir; kare zamanlamasına bırakılmaz.
  const focusEditAfterClose = useRef<string | null>(null);
  useEffect(() => {
    const id = focusEditAfterClose.current;
    if (editingId !== null || !id) return;
    focusEditAfterClose.current = null;
    listRef.current?.querySelector<HTMLButtonElement>(`button[data-memory-edit="${CSS.escape(id)}"]`)?.focus();
  }, [editingId, memories]);

  const closeEditor = (id: string) => {
    focusEditAfterClose.current = id;
    setEditingId(null);
  };

  const handleAdd = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || adding) return;
    setAdding(true);
    setAddError("");
    const result = await data.add(content, type);
    setAdding(false);
    if (!result.ok) {
      setAddError(result.error);
      // Alan panelin altına yakınsa (dar ekran) alanın altındaki hata görünür alanda kalsın.
      window.requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: "nearest" }));
      return;
    }
    setDraft("");
    // Alan boşalınca kaydet butonu pasifleşir; odak (buton tıklandıysa) kaybolmasın, sonraki bilgi için alana döner.
    inputRef.current?.focus();
    showToast({ text: "Bilgi kaydedildi", kind: "done" });
  };

  return (
    <>
      {status === "loading" ? (
        <p className="lm-sub m-[4px]" aria-live="polite">
          Kayıtlı bilgiler yükleniyor…
        </p>
      ) : null}

      {status === "error" ? (
        <div className="flex flex-wrap items-center gap-x-[8px]">
          <p role="alert" className="lm-err m-0 min-w-0 flex-1">
            {loadError}
          </p>
          <Button variant="ghost" onClick={() => void reload()}>
            Tekrar dene
          </Button>
        </div>
      ) : null}

      {status === "ready" && memories.length === 0 ? <p className="lm-sub m-[4px]">Henüz kayıtlı bilgi yok.</p> : null}

      {memories.length > 0 ? (
        <ul ref={listRef} aria-label="Kayıtlı bilgiler" className="m-0 flex list-none flex-col gap-[8px] p-0 lg:gap-[6px]">
          {memories.map((memory, index) =>
            editingId === memory.id ? (
              <MemoryEditor
                key={memory.id}
                memory={memory}
                update={data.update}
                onCancel={() => closeEditor(memory.id)}
                onSaved={(saved) => {
                  closeEditor(saved.id);
                  showToast({ text: "Bilgi güncellendi", kind: "done" });
                }}
              />
            ) : (
              <MemoryItem
                key={memory.id}
                memory={memory}
                deleting={deletingId === memory.id}
                onEdit={() => {
                  setDeleteError("");
                  setEditingId(memory.id);
                }}
                onDelete={() => void handleDelete(memory, index)}
              />
            ),
          )}
        </ul>
      ) : null}

      {deleteError ? (
        <p role="alert" className="lm-err">
          {deleteError}
        </p>
      ) : null}

      {/* Ekleme yalnız liste hazırken: yüklenirken ya da yüklenemediyse eklenen tek kayıt listeyi ve sayıyı eksik
          gösterir, geç gelen liste de onu ezerdi. Hata durumunda önce "Tekrar dene". */}
      {status === "ready" ? (
        <form ref={formRef} onSubmit={handleAdd} className="mt-[16px]" aria-labelledby="memory-add-title">
          <p id="memory-add-title" className="lm-cap">
            Yeni bilgi ekle
          </p>
          <TextField
            ref={inputRef}
            className="mt-[8px]"
            label="Yeni bilgi"
            placeholder="Örn. Kısa cevapları seviyorum"
            autoComplete="off"
            maxLength={memoryMaxLength}
            readOnly={adding}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (addError) setAddError("");
            }}
            error={addError || null}
            hint={draft.length > memoryMaxLength - 60 ? `${draft.length}/${memoryMaxLength}` : undefined}
            trailing={
              <IconButton
                type="submit"
                label="Bilgiyi kaydet"
                variant="primary"
                disabled={!draft.trim()}
                aria-busy={adding || undefined}
              >
                {adding ? <span aria-hidden="true" className="lm-spin" /> : <SolarIcon name="add" size={20} />}
              </IconButton>
            }
          />
          <TypeChips value={type} onChange={setType} />
        </form>
      ) : null}

      <Button variant="tint" fullWidth className="mt-[16px] h-[48px] rounded-[16px] lg:hidden" onClick={onClose}>
        Tamam
      </Button>
    </>
  );
}

export function MemorySheet({
  open,
  onClose,
  data,
  focusAdd = false,
}: {
  open: boolean;
  onClose: () => void;
  data: MemoriesApi;
  /** Boş durumdaki "Bilgi ekle" ile açılınca odak doğrudan ekleme alanına gider. */
  focusAdd?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Her açılış taze gövdeyle başlar: kapanış animasyonu (≈600 ms) sürerken yeniden açılsa da eski taslak/hata kalmaz.
  const session = useOpenSession(open);
  const count = data.status === "ready" ? data.memories.length : null;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      initialFocusRef={focusAdd ? inputRef : undefined}
      title="Kayıtlı bilgiler"
      headerExtra={
        // Boş listede sayı yazılmaz; gövdedeki "Henüz kayıtlı bilgi yok." aynı durumu söyler.
        count ? (
          <span className="glass-tint flex-none rounded-full px-[10px] py-[5px] text-lm-caption font-medium text-[var(--pri-text)]">
            {count} kayıt
          </span>
        ) : null
      }
    >
      <MemorySheetBody key={session} data={data} onClose={onClose} inputRef={inputRef} />
    </Sheet>
  );
}
