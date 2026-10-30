"use client";

import { SolarIcon } from "@/components/icons/solar";

// Öğün ekleme panelinin ve kamerasının ortak küçük parçaları: hata satırı ve Lumi notu.

export function StepError({ children }: { children: string }) {
  return (
    <p className="lm-err" role="alert">
      {children}
    </p>
  );
}

export function LumiNote({ text }: { text: string }) {
  return (
    <p className="glass-tint mt-3 flex gap-2 rounded-[16px] p-3 text-[14px] leading-5">
      <SolarIcon name="info-circle" size={18} className="mt-px text-lm-pri-text" />
      <span>
        <span className="font-[650]">Lumi notu: </span>
        {text}
      </span>
    </p>
  );
}
