// Uygulama arka planı: --bg1 → --bg2 → --bg3 dikey gradyan ve yavaş sürüklenen aurora lekeleri.
// Sabit (fixed, z-index -1), işaretçi olaylarını almaz; koyu temada --blob ile sönük, "Hareketi azalt"ta durur.
// Kabuk köküne bir kez konur; üstündeki sarmalayıcıların zemini saydam olmalı ki cam arkadaki aurora'yı görsün.
// Lekeler: <768 prototip P2 (5 leke), ≥768 web prototipi P3 (7 leke). Sınıf adları globals.css'te (.lm-aurora).
export function AppBackground() {
  return (
    <div aria-hidden="true" className="lm-aurora">
      <span className="lm-blob-1" />
      <span className="lm-blob-2" />
      <span className="lm-blob-3" />
      <span className="lm-blob-4" />
      <span className="lm-blob-5" />
      <span className="lm-blob-6" />
      <span className="lm-blob-7" />
    </div>
  );
}
