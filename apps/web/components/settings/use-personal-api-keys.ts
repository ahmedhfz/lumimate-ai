"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  createKeyErrorMessage,
  mapPersonalApiKeys,
  normalizeKeyName,
  revokeKeyErrorMessage,
  type CreatedPersonalApiKey,
  type PersonalApiKey,
} from "./personal-api-model";
import type { ActionResult, LoadStatus } from "./use-settings-data";

// Ayarlar → AI → Bağlantılar → Ana ekran kısayolları: kişisel API anahtarlarının verisi. Oturumla doğrudan RPC
// (list_personal_api_keys, create_personal_api_key, revoke_personal_api_key); anahtarın kendisi yalnız üretim
// cevabında gelir, burada saklanmaz (panel gösterir, kapanınca unutulur). Diğer AI verileri gibi yalnız AI sekmesi ilk
// açıldığında yüklenir. Ham hata metni gösterilmez.

const networkError = "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.";

export function usePersonalApiKeys(enabled: boolean) {
  const supabase = useMemo(() => createClient(), []);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [keys, setKeys] = useState<PersonalApiKey[]>([]);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setStatus("loading");
    try {
      const { data, error } = await supabase.rpc("list_personal_api_keys");
      if (requestId !== requestRef.current) return;
      if (error) throw error;
      setKeys(mapPersonalApiKeys(data));
      setStatus("ready");
    } catch {
      if (requestId !== requestRef.current) return;
      setStatus("error");
    }
  }, [supabase]);

  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!enabled || started) return;
    setStarted(true);
    void load();
  }, [enabled, started, load]);

  /** Yeni anahtar üretir; liste başına eklenir. Anahtarın kendisi yalnız dönen değerdedir. */
  const create = useCallback(
    async (name: string): Promise<ActionResult<CreatedPersonalApiKey>> => {
      let created: CreatedPersonalApiKey;
      let row: PersonalApiKey;
      try {
        const { data, error } = await supabase.rpc("create_personal_api_key", { p_name: normalizeKeyName(name) });
        const first = Array.isArray(data) ? data[0] : null;
        if (error || !first?.key) return { ok: false, error: createKeyErrorMessage(error) };
        created = { id: first.id, name: first.name, key: first.key };
        row = { id: first.id, name: first.name, prefix: first.key_prefix, createdAt: first.created_at, lastUsedAt: null, revokedAt: null };
      } catch {
        return { ok: false, error: networkError };
      }
      requestRef.current += 1;
      setKeys((current) => [row, ...current.filter((key) => key.id !== row.id)]);
      setStatus("ready");
      return { ok: true, data: created };
    },
    [supabase],
  );

  /** Anahtarı iptal eder (geri alınamaz); listede iptal edilmiş olarak kalır. */
  const revoke = useCallback(
    async (id: string): Promise<ActionResult> => {
      try {
        const { error } = await supabase.rpc("revoke_personal_api_key", { p_key_id: id });
        if (error) {
          if (error.code === "P0002") void load();
          return { ok: false, error: revokeKeyErrorMessage(error) };
        }
      } catch {
        return { ok: false, error: networkError };
      }
      const revokedAt = new Date().toISOString();
      setKeys((current) => {
        const next = current.map((key) => (key.id === id ? { ...key, revokedAt: key.revokedAt ?? revokedAt } : key));
        // Etkinler önce (sunucunun sırası).
        return [...next.filter((key) => !key.revokedAt), ...next.filter((key) => key.revokedAt)];
      });
      return { ok: true, data: undefined };
    },
    [supabase, load],
  );

  return { status, keys, reload: load, create, revoke };
}

export type PersonalApiKeysApi = ReturnType<typeof usePersonalApiKeys>;
