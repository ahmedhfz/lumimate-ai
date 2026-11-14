"use client";

import { useRef, useState } from "react";
import { SolarIcon } from "@/components/icons/solar";
import { Button } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { PersonalApiSheet } from "./PersonalApiSheet";
import { activeKeys, personalApiSummary } from "./personal-api-model";
import type { PersonalApiKeysApi } from "./use-personal-api-keys";
import styles from "./settings.module.css";

// Ayarlar → AI → Bağlantılar → "Ana ekran kısayolları" satırı (Google Takvim satırıyla aynı düzen: ikon, ad + durum,
// eylem düğmesi). Düğme kişisel API anahtarı panelini açar. Yüklenirken durum yerine iskelet, okunamazsa kısa not.

export function PersonalApiRow({ api }: { api: PersonalApiKeysApi }) {
  const [open, setOpen] = useState(false);
  const actionRef = useRef<HTMLButtonElement>(null);
  const { status, keys } = api;
  const hasActive = activeKeys(keys).length > 0;

  return (
    <>
      <div className={cn(styles.item, styles.connection)}>
        <SolarIcon name="lock-keyhole" size={20} className={cn(styles.rowIcon, styles.connectionIcon)} />
        <div className="min-w-0">
          <span className={styles.connectionLabel}>Ana ekran kısayolları</span>
          {status === "loading" ? (
            <>
              <span className="sr-only">Durum yükleniyor</span>
              <span aria-hidden="true" className="mt-[8px] block h-[10px] w-[180px] max-w-full rounded-full bg-[var(--track)]" />
            </>
          ) : (
            <p className={styles.connectionDetail}>
              {status === "error" ? "Anahtarlar okunamadı" : personalApiSummary(keys)}
            </p>
          )}
        </div>
        <div className={styles.connectionAction}>
          <Button
            ref={actionRef}
            variant="tint"
            aria-haspopup="dialog"
            aria-label={hasActive ? "Ana ekran kısayollarını yönet" : "Ana ekran kısayollarını kur"}
            onClick={() => setOpen(true)}
          >
            {hasActive ? "Yönet" : "Kur"}
          </Button>
        </div>
      </div>
      <PersonalApiSheet open={open} onClose={() => setOpen(false)} api={api} returnFocusFallbackRef={actionRef} />
    </>
  );
}
