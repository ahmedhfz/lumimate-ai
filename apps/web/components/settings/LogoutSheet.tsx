"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SolarIcon } from "@/components/icons/solar";
import { useOpenSession } from "@/components/tasks/task-hooks";
import { Button, Sheet } from "@/components/ui/glass";
import { clearOfflineData } from "@/lib/offline/runtime";
import { disablePushOnThisDevice } from "@/lib/push/client";
import { createClient } from "@/lib/supabase/client";

// Çıkış onayı. Akış eski ekranla aynı: signOut → /login (replace) → refresh. Hata olursa panel açık kalır.
// Sade onay: soru panel başlığında, altında tek satır açıklama ve iki düğme (süs ikon kutusu yok).

function LogoutSheetBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const handleLogout = async () => {
    if (pending) return;
    setPending(true);
    setError("");
    const supabase = createClient();
    // Bu cihazın bildirim aboneliği oturum kapanmadan silinir (paylaşılan cihazda hesabın hatırlatmaları gelmesin).
    // Çıkışı bekletmez: en çok 2 sn, hata yok sayılır.
    await Promise.race([
      disablePushOnThisDevice(supabase).catch(() => undefined),
      new Promise((resolve) => window.setTimeout(resolve, 2000)),
    ]);
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      setPending(false);
      setError("Çıkış yapılamadı. Bağlantını kontrol edip tekrar dene.");
      return;
    }
    // Cihazdaki çevrimdışı veri (okuma önbelleği, bekleyen yazmalar) oturum kapandıktan sonra silinir: ağ istemez, çıkış
    // başarısız olursa veri kaybolmaz; aynı cihazdaki başka hesap görmez.
    await clearOfflineData();
    router.replace("/login");
    router.refresh();
  };

  return (
    <>
      <p className="lm-sub -mt-[6px]">Görevlerin ve ayarların hesabında kalır.</p>
      {error ? (
        <p role="alert" className="lm-err">
          {error}
        </p>
      ) : null}
      <div className="mt-[18px] flex gap-[8px] lg:mt-[20px] lg:gap-[10px]">
        <Button variant="tint" size="lg" className="flex-1 lg:flex-[1_1_auto]" onClick={onClose}>
          Vazgeç
        </Button>
        <Button className="flex-1 lg:flex-[2_1_auto]" loading={pending} onClick={() => void handleLogout()}>
          <SolarIcon name="logout-2" size={18} />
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
    <Sheet open={open} onClose={onClose} title="Çıkış yapılsın mı?">
      <LogoutSheetBody key={session} onClose={onClose} />
    </Sheet>
  );
}
