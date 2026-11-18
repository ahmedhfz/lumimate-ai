"use client";

import { useEffect, useId, useRef, type RefObject } from "react";
import Link from "next/link";
import { SolarIcon } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import { ProgressCard } from "./ProgressCard";
import type { InsightRow } from "./progress-model";
import { useMemoryChips } from "./use-memory-chips";
import styles from "./progress.module.css";

const MEMORY_CHIP_LIMIT = 3;
export const memoryManageHref = "/dashboard/settings?tab=ai-memory&open=memory";

// İçgörüler kartı (P2/P3): son 7 günün içgörüleri + Lumi önerileri (her satırda tek gezinme eylemi: Bugün'e / Plana git),
// "Senden öğrenilenler" bellek chip'leri ve "Belleği yönet" (Ayarlar → AI). rows null iken satırlar yükleniyor gösterilir. analyticsFailed: seri ve haftalık
// rapor yüklenemedi; satır yoksa "henüz veri yok" yerine yüklenemedi denir (boş durum gerçek durumla çelişmesin;
// yeniden deneme üstteki hata kartında).
export function InsightsCard({
  rows,
  analyticsFailed = false,
  className,
}: {
  rows: InsightRow[] | null;
  analyticsFailed?: boolean;
  className?: string;
}) {
  const titleId = useId();
  const memoryCapId = useId();
  const memoryCapRef = useRef<HTMLHeadingElement>(null);

  return (
    <ProgressCard aria-labelledby={titleId} className={cn("lm-rise", styles.rise4, className)}>
      <div className={styles.insHead}>
        <span aria-hidden="true" className={styles.insIcon}>
          <SolarIcon name="lightbulb" size={18} />
        </span>
        <h2 id={titleId} className="lm-h2">
          İçgörüler
        </h2>
      </div>

      {rows === null ? (
        <div className={styles.insList} aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <div key={index} className={styles.insRow}>
              <span className={styles.skel} style={{ height: 14, width: index === 1 ? "72%" : "92%" }} />
              <span className={styles.skel} style={{ height: 14, width: "54%", marginTop: 8 }} />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className={cn(styles.insRow, styles.insEmpty)}>
          {analyticsFailed
            ? "İçgörüler şu an yüklenemedi."
            : "Görev tamamladıkça içgörülerin burada görünecek."}
        </p>
      ) : (
        <ul className={styles.insList}>
          {rows.map((row) => {
            const textId = `${titleId}-${row.key}`;
            return (
              <li key={row.key} className={styles.insRow}>
                <p id={textId} className={styles.insText}>
                  {row.parts.map((part, index) =>
                    part.strong ? <strong key={index}>{part.text}</strong> : <span key={index}>{part.text}</span>,
                  )}
                </p>
                {/* Tek eylem gezinmedir; bağlantı adı satırlar arasında tekrar edebildiği için satır metni açıklama olur. */}
                <Link href={row.action.href} aria-describedby={textId} className={styles.insAction}>
                  {row.action.label}
                  <SolarIcon name="alt-arrow-right" size={15} className="opacity-60" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <h3 id={memoryCapId} ref={memoryCapRef} tabIndex={-1} className={cn("lm-cap", styles.memCap, styles.focusTarget)}>
        Senden öğrenilenler
      </h3>
      <MemoryChips labelledBy={memoryCapId} headingRef={memoryCapRef} />

      <Link href={memoryManageHref} className={cn("lm-btn2 glass-tint lm-hv", styles.memBtn)}>
        Belleği yönet
      </Link>
    </ProgressCard>
  );
}

function MemoryChips({ labelledBy, headingRef }: { labelledBy: string; headingRef: RefObject<HTMLHeadingElement | null> }) {
  const { state, reload } = useMemoryChips();
  const focusAfterRetry = useRef(false);

  // Başarılı yeniden denemede hata satırı (ve odaktaki düğme) kalkar; odak bölüm başlığına taşınır.
  useEffect(() => {
    if (state.status !== "ready" || !focusAfterRetry.current) return;
    focusAfterRetry.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) headingRef.current?.focus();
  }, [state.status, headingRef]);

  if (state.status === "loading") {
    return (
      <div className={styles.chips} role="status">
        <span className="sr-only">Kayıtlı bilgiler yükleniyor</span>
        {[148, 176, 112].map((width) => (
          <span key={width} aria-hidden="true" className={styles.skel} style={{ width, height: 32, borderRadius: 999 }} />
        ))}
      </div>
    );
  }

  if (state.status === "error") {
    const retry = () => {
      if (state.retrying) return;
      focusAfterRetry.current = true;
      void reload();
    };
    return (
      <div className={styles.memNoteRow}>
        {/* Satır yeniden denerken yerinde kalır; sonuç metni bu bölgede değiştiği için duyurulur. */}
        <p className={styles.memNote} role="status">
          {state.retried ? "Kayıtlı bilgiler yine yüklenemedi." : "Kayıtlı bilgiler yüklenemedi."}
        </p>
        <button
          type="button"
          className={cn("lm-link", styles.memRetry)}
          aria-disabled={state.retrying || undefined}
          aria-busy={state.retrying || undefined}
          onClick={retry}
        >
          {state.retrying ? "Yükleniyor…" : "Tekrar dene"}
        </button>
      </div>
    );
  }

  if (state.items.length === 0) {
    return (
      <div className={styles.memNoteRow}>
        <p className={styles.memNote}>Henüz not yok; sohbet ettikçe Lumi buraya ekler.</p>
      </div>
    );
  }

  const shown = state.items.slice(0, MEMORY_CHIP_LIMIT);
  const rest = state.items.length - shown.length;

  return (
    <ul className={styles.chips} aria-labelledby={labelledBy}>
      {shown.map((memory, index) => (
        <li key={memory.id} className={styles.chipItem}>
          <span className={cn("glass-tint", styles.chip)} title={memory.content}>
            {memory.content}
          </span>
          {/* "+N" son kaydın öğesinde: satır kırılınca tek başına alt satıra düşmez. */}
          {rest > 0 && index === shown.length - 1 ? (
            <span className={cn("glass-tint", styles.chip, styles.chipMore)}>
              <span aria-hidden="true">+{rest}</span>
              <span className="sr-only">ve {rest} kayıt daha</span>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
