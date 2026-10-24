import { passwordScore } from "./auth-validation";
import styles from "./auth.module.css";

// Kayıt şifre gücü: 3 çizgi (Zayıf kırmızı, Orta turuncu, Güçlü yeşil) ve etiket. Etiket değişince ekran okuyucu duyurur.

const barColor = ["var(--track)", "var(--rose)", "var(--warn)", "var(--ok)"] as const;
const labelColor = ["var(--ink2)", "var(--rose-text)", "var(--warn-text)", "var(--ok-text)"] as const;
const labels = ["Şifre gücü", "Zayıf", "Orta", "Güçlü"] as const;

export function PasswordStrength({ password, labelId }: { password: string; labelId?: string }) {
  const score = passwordScore(password);

  return (
    <div className={styles.meter}>
      <span className={styles.meterBars} aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className={styles.meterBar}
            style={index < score ? { background: barColor[score] } : undefined}
          />
        ))}
      </span>
      <span id={labelId} className={styles.meterLabel} style={{ color: labelColor[score] }} aria-live="polite">
        {score === 0 ? (
          labels[0]
        ) : (
          <>
            <span className="sr-only">Şifre gücü: </span>
            {labels[score]}
          </>
        )}
      </span>
    </div>
  );
}
