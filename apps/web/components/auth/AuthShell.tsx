"use client";

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { SolarIcon } from "@/components/icons/solar";
import logoIcon from "@/components/icons/logo-icon-128.webp";
import { SettingsApplier } from "@/components/layout/SettingsApplier";
import { AppBackground, Button, ToastProvider } from "@/components/ui/glass";
import { cn } from "@/lib/utils";
import { AuthBrand } from "./AuthBrand";
import styles from "./auth.module.css";
import { useHydrated } from "./use-hydrated";

// Giriş ve hesap ekranlarının ortak kabuğu ve parçaları.
// <1024 telefon prototipi P2, ≥1024 web prototipi P3 (iki kolon). Tek DOM, düzen auth.module.css'te.
// Tema: cihazdaki görünüm ayarı (lumimate:settings) SettingsApplier ile uygulanır; toast alt nav olmadığı için 24 px'te.

export type AuthScreen = "login" | "signup" | "verify" | "forgot" | "reset";

/** Telefonda kademeli giriş animasyonu (webde kart bir bütün olarak yükselir). */
function rise(delayMs: number): { className: string; style: CSSProperties } {
  return { className: "max-lg:animate-lm-rise", style: { animationDelay: `${delayMs}ms` } };
}

type AuthShellProps = {
  screen: AuthScreen;
  /** main bölgesinin adı (ör. "Giriş"). */
  label: string;
  children: ReactNode;
};

export function AuthShell({ screen, label, children }: AuthShellProps) {
  return (
    <div className={cn("lm-root", styles.root)}>
      <SettingsApplier />
      <AppBackground />
      <ToastProvider mobileBottomOffset={24}>
        <main className={styles.main} data-screen={screen} aria-label={label}>
          <AuthBrand />
          <div className={styles.column}>
            <div className={cn("glass-card lg:animate-lm-rise", styles.panel)} style={{ animationDelay: "90ms" }}>
              {children}
            </div>
            {/* Her giriş ekranının dibinde: ana sayfa (giriş) gizlilik politikasına bağlanır (Google OAuth onay ekranı şartı). */}
            <p className={cn(styles.legal, "animate-lm-fade")} style={{ animationDelay: "320ms" }}>
              <Link href="/gizlilik" className={styles.legalLink}>
                Gizlilik politikası
              </Link>
            </p>
          </div>
        </main>
      </ToastProvider>
    </div>
  );
}

/** Yalnız telefonda üst satır (panelin ilk çocuğu): geri hapı ve adım rozeti. Webde gizli. */
export function AuthTop({ children }: { children: ReactNode }) {
  return <div className={cn(styles.top, "max-lg:animate-lm-rise")}>{children}</div>;
}

/** Kart başındaki logo (telefonda yalnız giriş ekranında, ortalı ve büyük). */
export function AuthLogo() {
  return (
    <div className={cn(styles.logo, "max-lg:animate-lm-rise")}>
      {/* 128 px raster (3x'e kadar keskin, ~6 KB, içerik hash'li uzun önbellekli URL); kaynak public/assets/logo-icon.svg. */}
      <img src={logoIcon.src} alt="" width={34} height={34} className={styles.logoImg} />
      <span className={styles.logoText}>LumiMate</span>
    </div>
  );
}

/** Telefondaki "‹ Giriş" / "‹ Kayıt" cam hapı. */
export function AuthBackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn("lm-btn2 glass-control lm-hv", styles.back)}>
      <SolarIcon name="alt-arrow-left" size={19} />
      {children}
    </Link>
  );
}

/** Başlık (telefonda sayfa başlığı 32 px, webde kart başlığı 24 px) ve gerekiyorsa tek kısa alt cümle. */
export function AuthHeading({ title, sub, delay = 60 }: { title: ReactNode; sub?: ReactNode; delay?: number }) {
  const motion = rise(delay);
  return (
    <div className={cn(styles.head, motion.className)} style={motion.style}>
      <h1 className={cn("lm-h1", styles.title)}>{title}</h1>
      {sub ? <p className={cn("lm-sub", styles.sub)}>{sub}</p> : null}
    </div>
  );
}

/** Telefonda formu taşıyan cam kart; webde görünmez (form doğrudan panel kartında). */
export function AuthCard({ children, delay = 120 }: { children: ReactNode; delay?: number }) {
  const motion = rise(delay);
  return (
    <div className={cn("glass-card", styles.formCard, motion.className)} style={motion.style}>
      {children}
    </div>
  );
}

/** Formun gönder butonu. Hidrasyon bitene kadar pasiftir (görünümü değişmez; bkz. useHydrated), yüklenirken spinner. */
export function AuthSubmit({
  loading,
  disabled,
  className,
  children,
}: {
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const hydrated = useHydrated();
  return (
    <Button
      type="submit"
      fullWidth
      loading={loading}
      disabled={!hydrated || disabled}
      data-hydrating={hydrated ? undefined : ""}
      className={cn(styles.submit, className)}
    >
      {children}
    </Button>
  );
}

/**
 * Sunucudan gelen hata (ör. hatalı giriş bilgisi): formun içinde, birincil butonun üstünde. `actions`: hatadan çıkış
 * bağlantıları (ör. kayıtlı e-postada "Giriş yap" / "Şifremi unuttum"; AuthAlertLink).
 */
export function FormAlert({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <div role="alert" className={styles.alert}>
      <SolarIcon name="danger-triangle" size={20} className="mt-[-1px]" />
      <div className="min-w-0">
        <p className={styles.alertTitle}>{title}</p>
        <p className={styles.alertText}>{description}</p>
        {actions ? <p className={styles.alertActions}>{actions}</p> : null}
      </div>
    </div>
  );
}

/** FormAlert içindeki bağlantı: görsel küçük (13 px), vuruş alanı 44 px. */
export function AuthAlertLink({ href, onClick, children }: { href: string; onClick?: () => void; children: ReactNode }) {
  return (
    <Link href={href} className={styles.alertLink} onClick={onClick}>
      {children}
    </Link>
  );
}

/** "Kodu tekrar gönder": bekleme süresince pasif ve geri sayımlı. Telefonda cam içi hap, webde ortalı bağlantı. */
export function ResendButton({
  cooldown,
  busy,
  disabled,
  onClick,
}: {
  cooldown: number;
  busy: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const waiting = cooldown > 0;
  return (
    <>
      <button
        type="button"
        className={cn("lm-btn2 glass-tint", styles.resend)}
        disabled={disabled || busy || waiting}
        aria-busy={busy || undefined}
        onClick={onClick}
      >
        <SolarIcon name="restart" size={18} className={styles.resendIcon} />
        {busy ? (
          "Gönderiliyor…"
        ) : waiting ? (
          <span>
            Kodu tekrar gönder · <span className={styles.resendCount}>0:{String(cooldown).padStart(2, "0")}</span>
          </span>
        ) : (
          "Kodu tekrar gönder"
        )}
      </button>
      {/* Bekleme sürerken de sonra da geçerli; satır sabit kalır (geri sayım bitince düzen kaymaz). */}
      <p className={styles.resendHint}>Gelmediyse spam klasörüne bak.</p>
    </>
  );
}

export function AuthDivider({ delay = 180 }: { delay?: number }) {
  const motion = rise(delay);
  return (
    <p className={cn(styles.divider, motion.className)} style={motion.style} aria-hidden="true">
      ya da
    </p>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 48 48" className="flex-none">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/** "Google ile devam et": telefonda kartın altında kontrol camı, webde kart içinde iç yüzey.
 *  Başka bir gönderim sürerken çağıran taraf tıklamayı yok sayar (prototipteki gibi buton sönmez). */
export function GoogleButton({ busy, onClick, delay = 220 }: { busy: boolean; onClick: () => void; delay?: number }) {
  const motion = rise(delay);
  return (
    <button
      type="button"
      className={cn("lm-btn2 glass-control lm-hv", styles.google, motion.className)}
      style={motion.style}
      aria-busy={busy || undefined}
      onClick={onClick}
    >
      {busy ? (
        <span aria-hidden="true" className="lm-spin" style={{ color: "var(--pri-text)" }} />
      ) : (
        <GoogleMark />
      )}
      <span>{busy ? "Google’a bağlanılıyor…" : "Google ile devam et"}</span>
    </button>
  );
}

/** Alt satır: "Hesabın yok mu? Kayıt ol". `desktopOnly` telefonda gizler (orada üstteki geri hapı aynı işi yapar). */
export function AuthFooter({
  children,
  delay = 260,
  desktopOnly = false,
}: {
  children: ReactNode;
  delay?: number;
  desktopOnly?: boolean;
}) {
  const motion = rise(delay);
  return (
    <p className={cn(styles.foot, desktopOnly && styles.desktopOnly, motion.className)} style={motion.style}>
      {children}
    </p>
  );
}

export function AuthFooterLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="lm-link">
      {children}
    </Link>
  );
}

/** Webde kartın altındaki "‹ Girişe dön" (P3). Telefonda gizli; orada üstteki "‹ Giriş" hapı aynı işi yapar. */
export function AuthLoginFooter({ delay = 200 }: { delay?: number }) {
  return (
    <AuthFooter desktopOnly delay={delay}>
      <Link href="/login" className="lm-link gap-[2px]">
        <SolarIcon name="alt-arrow-left" size={16} />
        Girişe dön
      </Link>
    </AuthFooter>
  );
}

export const authStyles = styles;
