"use client";

import { useRef, useState, type FormEvent, type RefObject } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Chip, IconButton, Sheet, TextField, useToast } from "@/components/ui/glass";
import type { UserMemoryType } from "@/lib/ai/memory-builder";
import { memoryMaxLength, memoryTypeOption, memoryTypeOptions } from "./settings-data";
import type { MemoryRow, useMemories } from "./use-settings-data";
import styles from "./settings.module.css";

// Kayıtlı bilgiler paneli: liste (tür etiketi), sil + geri al, yeni bilgi ekle.
// Geri alma: sunucu yumuşak siler ve geri yükleme ucu yok; aynı içerik ve türle yeniden kaydedilir (önem türden türetilir).

type MemoriesApi = ReturnType<typeof useMemories>;

function shorten(text: string, max = 60) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function MemoryItem({
  memory,
  deleting,
  onDelete,
}: {
  memory: MemoryRow;
  deleting: boolean;
  onDelete: () => void;
}) {
  const type = memoryTypeOption(memory.type);
  return (
    <li className="glass-tint flex items-center gap-[10px] rounded-[18px] py-[10px] pl-[14px] pr-[4px] lg:min-h-[56px] lg:rounded-[16px] lg:py-[6px] lg:pl-[16px] lg:pr-[6px]">
      <div className="min-w-0 flex-1 lg:flex lg:items-center lg:gap-[10px]">
        <span className={styles.tag} style={{ background: type.bg, color: type.fg }}>
          {type.label}
        </span>
        <p className="m-0 mt-[6px] text-[15px] font-[600] leading-[20px] [overflow-wrap:anywhere] lg:mt-0 lg:min-w-0 lg:flex-1">
          {memory.content}
        </p>
      </div>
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
  const [type, setType] = useState<UserMemoryType>("communication_style");
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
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
          {memories.map((memory, index) => (
            <MemoryItem
              key={memory.id}
              memory={memory}
              deleting={deletingId === memory.id}
              onDelete={() => void handleDelete(memory, index)}
            />
          ))}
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
          <div role="group" aria-label="Bilgi türü" className="mt-[10px] flex flex-wrap gap-[8px]">
            {memoryTypeOptions.map((option) => (
              <Chip key={option.value} selected={type === option.value} onClick={() => setType(option.value)}>
                {option.label}
              </Chip>
            ))}
          </div>
        </form>
      ) : null}

      <p className="m-[12px_4px_0] hidden text-[13px] font-[500] leading-[18px] text-[var(--ink2)] lg:block">
        Lumi bu bilgileri önerilerini kişiselleştirmek için kullanır; istediğini silebilirsin.
      </p>

      <Button variant="tint" fullWidth className="mt-[16px] h-[48px] rounded-[16px] text-[15px] font-[650] lg:hidden" onClick={onClose}>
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
      description="Lumi'nin seni tanımak için kullandığı bilgiler. Sohbette “Bunu hatırla” dediğinde ya da buradan eklediğinde kaydedilir."
      headerExtra={
        count !== null ? (
          <span className="glass-tint flex-none rounded-full px-[10px] py-[5px] text-[12px] font-[650] leading-[16px] text-[var(--pri-text)]">
            {count} kayıt
          </span>
        ) : null
      }
    >
      <MemorySheetBody key={session} data={data} onClose={onClose} inputRef={inputRef} />
    </Sheet>
  );
}
