"use client";

import { useEffect, useRef, useState } from "react";

// localStorage destekli state: ilk render'da fallback kullanır, tarayıcıda kaydı okur.
export function useLocalStorage<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(initialValue);
  const initialValueRef = useRef(initialValue);
  const didMount = useRef(false);

  useEffect(() => {
    try {
      const storedValue = window.localStorage.getItem(key);

      if (storedValue !== null) {
        setValue(JSON.parse(storedValue) as T);
      }
    } catch {
      setValue(initialValueRef.current);
    }
  }, [key]);

  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      return;
    }

    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage dolu/kapalıysa uygulama local state ile çalışmaya devam eder.
    }
  }, [key, value]);

  return [value, setValue] as const;
}
