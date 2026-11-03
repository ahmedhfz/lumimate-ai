"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { TaskDateKey } from "@lumimate/shared";
import { clampNutritionWeek, nutritionViewSearch, parseNutritionView, type NutritionView } from "@/lib/features/nutrition/weekly";

/**
 * Beslenme'nin Gün | Hafta seçimi ve hafta görünümünün haftası URL'de tutulur (`?view=week`, bu haftadan başkaysa
 * `&week=<Pazartesi>`): yenileme ve geri tuşu aynı görünümü açar. Yazma `history.replaceState` iledir (Ayarlar sekmesi
 * gibi): sunucuya istek gitmez, geçmişe her hafta için kayıt eklenmez.
 *
 * Ekran yerel durumdan çizilir, URL'ye yazılır: Next useSearchParams'ı replaceState'ten sonra bir geçişle (transition)
 * günceller; görünüm ona bağlı olsaydı segment ve gezinme gecikirdi, art arda dokunuşta ara URL bir an geri gelirdi.
 * Kendi yazdığımız URL'ler geldikçe yok sayılır; başka kaynaktan gelen URL değişikliği (ör. menüdeki Beslenme
 * bağlantısı) yerel durumu günceller.
 */
export function useNutritionView(todayKey: TaskDateKey) {
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const [state, setState] = useState(() => parseNutritionView(searchParams, todayKey));
  const ownWrites = useRef<string[]>([]);

  useEffect(() => {
    const index = ownWrites.current.indexOf(search);
    if (index >= 0) {
      ownWrites.current = ownWrites.current.slice(index + 1);
      return;
    }
    ownWrites.current = [];
    const next = parseNutritionView(new URLSearchParams(search), todayKey);
    setState((current) => (current.view === next.view && current.weekStart === next.weekStart ? current : next));
  }, [search, todayKey]);

  const setView = useCallback(
    (view: NutritionView, weekStart: string) => {
      setState({ view, weekStart: clampNutritionWeek(weekStart, todayKey) });
      const url = new URL(window.location.href);
      const query = nutritionViewSearch(url.search, view, weekStart, todayKey);
      if (query === url.search) return;
      ownWrites.current.push(query.replace(/^\?/, ""));
      window.history.replaceState(null, "", `${url.pathname}${query}${url.hash}`);
    },
    [todayKey],
  );

  return { view: state.view, weekStart: state.weekStart, setView };
}
