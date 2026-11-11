import type { ReactNode } from "react";
import { LumiOrb, lumiOrbLarge } from "@/components/layout/LumiIsland";
import { cn } from "@/lib/utils";
import styles from "./assistant.module.css";

/**
 * Karşılama cümlesini yalnız sunum için böler: kısa bir açılış ("İyi günler Ahmed.") başlık puntosunda, gerisi gövde
 * metni olarak yazılır. Metnin kendisi değişmez; açılış kısa değilse (ör. direkt ton) bölünmez.
 */
function splitGreeting(text: string): [string, string] | null {
  const match = text.match(/^([^.!?]{1,30}[.!])\s+(\S[\s\S]*)$/);
  return match ? [match[1], match[2]] : null;
}

type AssistantWelcomeProps = {
  /** Lumi'nin kaydedilmeyen ilk mesajı; ton okunana kadar null (küre ve komutlar yine görünür). */
  greeting: string | null;
  /** Hızlı komut chip'leri. */
  prompts: ReactNode;
  className?: string;
};

// Boş sohbetin karşılaması (ekranın imza görseli): cam bir kürenin içinde duran Lumi küresi, altında Lumi'nin
// karşılaması ve hızlı komutlar. Hepsi kürenin ekseninde ortalanır; konuşma başlayınca yerini mesaj akışına bırakır
// (karşılama o zaman akışın ilk balonu olur). Küre süstür; karşılama metni ve komutlar gerçek içeriktir.
export function AssistantWelcome({ greeting, prompts, className }: AssistantWelcomeProps) {
  const parts = greeting ? splitGreeting(greeting) : null;

  return (
    <div className={cn(styles.welcome, className)}>
      <div className={cn("lm-rise", styles.welcomeInner)}>
        <span aria-hidden="true" className={styles.globeStage}>
          <span className={cn("lm-vessel", styles.globe)}>
            <LumiOrb size={92} glare={{ left: 19, top: 15, width: 31, height: 17 }} {...lumiOrbLarge} />
          </span>
          <span className={styles.globeShadow} />
        </span>

        {greeting ? (
          <p className={styles.welcomeText}>
            {parts ? (
              <>
                <span className={styles.welcomeHello}>{parts[0]}</span> {parts[1]}
              </>
            ) : (
              greeting
            )}
          </p>
        ) : null}

        <div role="group" aria-label="Hızlı komutlar" className={styles.welcomePrompts}>
          {prompts}
        </div>
      </div>
    </div>
  );
}
