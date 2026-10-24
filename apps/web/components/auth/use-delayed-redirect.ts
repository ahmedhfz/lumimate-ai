"use client";

import { useCallback, useEffect, useRef } from "react";

// Mesaj okunsun diye gecikmeli yapılan yönlendirme (ör. "E-posta doğrulanmamış" → doğrulama ekranı).
// Sayfadan çıkılınca ve kullanıcı bir bağlantıya bastığında iptal edilir. Yalnız unmount yetmez: bağlantının sayfası
// zamanlayıcıdan geç yüklenirse (yavaş ağ) eski sayfa hâlâ ekrandadır ve zamanlayıcı kullanıcının seçtiği yeri ezer.
export function useDelayedRedirect() {
  const timer = useRef<number | null>(null);

  const cancel = useCallback(() => {
    if (timer.current === null) return;
    window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const schedule = useCallback(
    (run: () => void, delayMs: number) => {
      cancel();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        run();
      }, delayMs);
    },
    [cancel],
  );

  useEffect(() => {
    // Yakalama aşamasında: bağlantının kendi tıklama işleyicisinden (Next Link gezinmesi) önce iptal edilir.
    const onClick = (event: MouseEvent) => {
      if (timer.current === null) return;
      if (event.target instanceof Element && event.target.closest("a[href]")) cancel();
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      cancel();
    };
  }, [cancel]);

  return { schedule, cancel };
}
