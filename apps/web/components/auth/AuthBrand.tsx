import { SolarIcon, type SolarIconName } from "@/components/icons/solar";
import { cn } from "@/lib/utils";
import styles from "./auth.module.css";

// Web (≥1024) sol kolonu (P3 .lm-abrand): sıvı küre, "Gününü sakin bir ritimle yönet" ve 3 madde. 1024 altında gizli.

const features: { icon: SolarIconName; title: string; text: string }[] = [
  { icon: "checklist-minimalistic", title: "Görev ve plan", text: "Gün Akışı, haftalık plan ve odak görevi" },
  { icon: "chef-hat-minimalistic", title: "Beslenme", text: "Öğün, su ve kilo; hedefler sana göre hesaplanır" },
  { icon: "stars", title: "Lumi asistanı", text: "Tonunu seçtiğin, seni zamanla tanıyan AI" },
];

// Dekoratif küre: iki dalga katmanı yavaşça kayar, küre nefes alır ("Hareketi azalt"ta durur).
function AuthOrb() {
  return (
    <div className={styles.orb} aria-hidden="true">
      <span
        className="absolute left-[12px] top-[12px] h-[200px] w-[200px] rounded-full"
        style={{ background: "radial-gradient(circle, rgba(109, 74, 255, 0.34) 0%, rgba(109, 74, 255, 0) 70%)" }}
      />
      <div className="absolute left-[24px] top-[24px] h-[176px] w-[176px] animate-[lmBreath_6s_ease-in-out_infinite]">
        <div
          className="relative h-[176px] w-[176px] overflow-hidden rounded-full"
          style={{
            background:
              "radial-gradient(circle at 30% 24%, rgba(255, 255, 255, 0.55) 0%, rgba(255, 255, 255, 0.14) 52%, rgba(255, 255, 255, 0.05) 72%)",
            border: "1px solid var(--glass-border)",
            boxShadow:
              "inset 0 2px 0 var(--glass-hi), inset 0 -16px 30px rgba(109, 74, 255, 0.16), inset 0 0 40px rgba(255, 255, 255, 0.22), 0 34px 60px -22px rgba(65, 40, 130, 0.5)",
          }}
        >
          <div className="absolute left-0 top-0 h-[230px] w-[176px]" style={{ transform: "translateY(74px)" }}>
            <svg
              width="352"
              height="230"
              viewBox="0 0 352 230"
              className="absolute left-0 top-0 max-w-none animate-[lmWave_7s_linear_infinite_reverse] opacity-60"
            >
              <defs>
                <linearGradient id="lmAuthWaveBack" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#4E8DF7" />
                  <stop offset="1" stopColor="#6D4AFF" />
                </linearGradient>
              </defs>
              <path d="M0 14 Q 44 2 88 14 T 176 14 T 264 14 T 352 14 V 230 H 0 Z" fill="url(#lmAuthWaveBack)" />
            </svg>
            <svg
              width="352"
              height="230"
              viewBox="0 0 352 230"
              className="absolute left-0 top-[6px] max-w-none animate-[lmWave_4.6s_linear_infinite] opacity-[0.88]"
            >
              <defs>
                <linearGradient id="lmAuthWaveFront" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#8670FF" />
                  <stop offset="0.55" stopColor="#6D4AFF" />
                  <stop offset="1" stopColor="#4A2FD0" />
                </linearGradient>
              </defs>
              <path d="M0 12 Q 44 0 88 12 T 176 12 T 264 12 T 352 12 V 230 H 0 Z" fill="url(#lmAuthWaveFront)" />
            </svg>
          </div>
          <span
            className="absolute left-[24px] top-[16px] h-[44px] w-[84px] rounded-full"
            style={{
              background: "radial-gradient(ellipse, rgba(255, 255, 255, 0.85) 0%, rgba(255, 255, 255, 0) 70%)",
              transform: "rotate(-28deg)",
            }}
          />
          <span
            className="absolute left-[70px] top-[128px] h-[34px] w-[80px] rounded-full"
            style={{ background: "radial-gradient(ellipse, rgba(255, 255, 255, 0.42) 0%, rgba(255, 255, 255, 0) 70%)" }}
          />
        </div>
      </div>
    </div>
  );
}

export function AuthBrand() {
  return (
    <section className={cn(styles.brand, "animate-lm-rise")} aria-label="LumiMate AI">
      <AuthOrb />
      <p className={cn("lm-cap", styles.brandCap)} lang="en">
        LumiMate AI
      </p>
      <p className={styles.brandTitle}>Gününü sakin bir ritimle yönet</p>
      <p className={styles.brandSub}>Görevlerin, planın, beslenmen ve seni tanıyan bir asistan tek yerde.</p>
      <ul className={styles.features}>
        {features.map((feature) => (
          <li key={feature.title} className={styles.feature}>
            <span className={cn("glass-control", styles.featureIcon)} aria-hidden="true">
              <SolarIcon name={feature.icon} size={20} />
            </span>
            <span className={styles.featureText}>
              <span className={styles.featureTitle}>{feature.title}</span>
              <span className={styles.featureSub}>{feature.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
