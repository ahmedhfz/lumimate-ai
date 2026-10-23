"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet } from "@/components/ui/glass";
import { createClient } from "@/lib/supabase/client";

// Çıkış onayı. Akış eski ekranla aynı: signOut → /login (replace) → refresh. Hata olursa panel açık kalır.
// <1024 P2: ortalı ikon + başlık; ≥1024 P3: başlık panel satırında, ikonlu "Çıkış yap".

function LogoutSheetBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const handleLogout = async () => {
    if (pending) return;
    setPending(true);
    setError("");
    const { error: signOutError } = await createClient().auth.signOut();
    if (signOutError) {
      setPending(false);
      setError("Çıkış yapılamadı. Bağlantını kontrol edip tekrar dene.");
      return;
    }
    router.replace("/login");
    router.refresh();
  };

  return (
    <>
      <div aria-hidden="true" className="-mt-[14px] flex flex-col items-center text-center lg:hidden">
        <span className="glass-tint grid size-[56px] place-items-center rounded-full text-[var(--pri-text)]">
          <SolarIcon name="logout-2" size={26} />
        </span>
        <span className="mt-[14px] text-[20px] font-[650] leading-[26px] tracking-[-0.02em]">Çıkış yapılsın mı?</span>
      </div>
      <p className="lm-sub mx-auto mt-[6px] max-w-[300px] text-center leading-[20px] lg:mx-0 lg:-mt-[6px] lg:max-w-none lg:text-left lg:text-[15px] lg:leading-[22px]">
        <span className="lg:hidden">Görevlerin ve ayarların hesabında kalır; tekrar giriş yaptığında kaldığın yerden devam edersin.</span>
        <span className="hidden lg:inline">Oturumun kapanır; görevlerin ve ayarların hesabında kalır.</span>
      </p>
      {error ? (
        <p role="alert" className="lm-err text-center lg:text-left">
          {error}
        </p>
      ) : null}
      <div className="mt-[18px] flex gap-[8px] lg:mt-[20px] lg:gap-[10px]">
        <Button variant="tint" size="lg" className="flex-1 rounded-[18px] lg:flex-[1_1_auto]" onClick={onClose}>
          Vazgeç
        </Button>
        <Button className="flex-1 lg:flex-[2_1_auto]" loading={pending} onClick={() => void handleLogout()}>
          <span className="hidden lg:contents">
            <SolarIcon name="logout-2" size={18} />
          </span>
          Çıkış yap
        </Button>
      </div>
    </>
  );
}

export function LogoutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Her açılış taze başlar (kapanış animasyonu sürerken yeniden açılsa da eski hata metni kalmaz).
  const session = useOpenSession(open);
  return (
    <Sheet open={open} onClose={onClose} title={<span className="max-lg:sr-only">Çıkış yapılsın mı?</span>}>
      <LogoutSheetBody key={session} onClose={onClose} />
    </Sheet>
  );
}
