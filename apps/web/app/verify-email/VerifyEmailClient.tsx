"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { OtpField } from "@/components/auth/OtpField";
import { OTP_LENGTH, RESEND_COOLDOWN_SECONDS, emailError } from "@/components/auth/auth-validation";
import { isRejectedCodeError } from "@/components/auth/otp-errors";
import {
  AuthBackLink,
  AuthCard,
  AuthFooter,
  AuthFooterLink,
  AuthHeading,
  AuthLoginFooter,
  AuthLogo,
  AuthShell,
  AuthSubmit,
  AuthTop,
  FormAlert,
  ResendButton,
  authStyles as styles,
} from "@/components/auth/AuthShell";
import { useCooldown } from "@/components/auth/use-cooldown";
import { useDelayedRedirect } from "@/components/auth/use-delayed-redirect";
import { usePrehydrationInput } from "@/components/auth/use-prehydration-input";
import { SolarIcon } from "@/components/icons/solar";
import { TextField, useToast } from "@/components/ui/glass";
import { createClient } from "@/lib/supabase/client";
import { getSafeAuthErrorMessage } from "@/lib/supabase/auth-errors";
import { cn } from "@/lib/utils";

type AlertMessage = { title: string; description: string };

const verifyMessages = {
  invalid_code: "Kod geçersiz veya süresi dolmuş olabilir.",
  missing_code: "E-postana gelen 6 haneli kodu gir.",
  verify_failed_title: "Kod doğrulanamadı",
  resend_failed_title: "Kod gönderilemedi",
} as const;

/** codeJustSent: kayıttan yeni gelindi (?sent=1). Değilse girişten (doğrulanmamış hesap) ya da doğrudan gelinmiştir. */
type VerifyEmailClientProps = { initialEmail: string; codeJustSent: boolean };

function VerifyEmailForm({ initialEmail, codeJustSent }: VerifyEmailClientProps) {
  const router = useRouter();
  const { showToast } = useToast();
  // E-posta adresle gelmediyse (doğrudan ziyaret) ya da adresteki değer geçersizse alan gösterilir (değer ön dolu kalır).
  const [askEmail] = useState(() => Boolean(emailError(initialEmail)));
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  const [alert, setAlert] = useState<AlertMessage | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, startCooldown] = useCooldown(codeJustSent ? RESEND_COOLDOWN_SECONDS : 0);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  // Kod alanı kendi içinde aynısını yapar (OtpField).
  usePrehydrationInput(emailRef, email, setEmail);
  // Başarı sonrası Bugün'e gecikmeli geçiş; bu sürede bir bağlantıya basılırsa (ör. geri hapı) iptal edilir.
  const successRedirect = useDelayedRedirect();

  const cleanEmail = email.trim();

  function checkEmail() {
    const message = emailError(email);
    if (message) {
      setEmailMessage(message);
      emailRef.current?.focus();
      return false;
    }
    return true;
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (verifying) return;
    setAlert(null);

    if (!checkEmail()) return;

    if (code.length !== OTP_LENGTH) {
      setCodeMessage(verifyMessages.missing_code);
      codeRef.current?.focus();
      return;
    }

    setVerifying(true);

    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: code,
      type: "signup",
    });

    if (error) {
      setVerifying(false);
      // Yalnız sunucu kodu reddettiyse kod alanında hata; hız sınırı ve bağlantı/sunucu hatası formda uyarı olur.
      if (isRejectedCodeError(error)) {
        setCodeMessage(verifyMessages.invalid_code);
        codeRef.current?.focus();
      } else {
        setAlert({ title: verifyMessages.verify_failed_title, description: getSafeAuthErrorMessage(error) });
      }
      return;
    }

    // Başarı: buton "Doğrulanıyor…" kalır; tanışma Bugün sayfasında açılır.
    showToast({ text: "E-posta doğrulandı", kind: "done" });
    successRedirect.schedule(() => {
      router.replace("/dashboard/today");
      router.refresh();
    }, 450);
  }

  async function handleResend() {
    if (resending || cooldown > 0) return;
    setAlert(null);
    if (!checkEmail()) return;

    setResending(true);

    const supabase = createClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: cleanEmail,
    });

    setResending(false);

    if (error) {
      setAlert({ title: verifyMessages.resend_failed_title, description: getSafeAuthErrorMessage(error) });
      // Buton istek sürerken pasifti; odak body'ye düşmüş olabilir, kod alanına döner (uyarı role="alert" ile okunur).
      codeRef.current?.focus();
      return;
    }

    startCooldown(RESEND_COOLDOWN_SECONDS);
    setCode("");
    setCodeMessage(null);
    // Buton bekleme süresince pasifleşir; odak boşa düşmesin, yeni kodun yazılacağı alana geçsin.
    codeRef.current?.focus();
    // "kontrol et" birlikte kırılır (dar ekranda "et." tek başına alt satıra düşmesin).
    showToast({ text: "Yeni kod gönderildi. Gelen kutunu kontrol\u00a0et.", kind: "info" });
  }

  return (
    <>
      <AuthTop>
        {/* Kayıttan gelindiyse adresi düzeltmek için kayda, girişten ya da doğrudan gelindiyse girişe döner. */}
        {codeJustSent ? <AuthBackLink href="/signup">Kayıt</AuthBackLink> : <AuthBackLink href="/login">Giriş</AuthBackLink>}
      </AuthTop>
      <AuthLogo />
      <span className={cn("glass-control max-lg:animate-lm-rise", styles.shield)} style={{ animationDelay: "60ms" }} aria-hidden="true">
        <SolarIcon name="shield-check" size={30} />
      </span>
      <AuthHeading
        title="E-postanı doğrula"
        sub={
          askEmail ? (
            "E-postanı ve sana gelen 6 haneli kodu gir."
          ) : (
            <>
              <strong>{cleanEmail}</strong> adresine 6 haneli kod gönderdik.
            </>
          )
        }
      />
      <AuthCard delay={120}>
        <form className={styles.form} onSubmit={handleVerify} noValidate aria-label="Doğrulama kodu">
          {askEmail ? (
            <TextField
              ref={emailRef}
              label="E-posta"
              icon="letter"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="E-Posta"
              value={email}
              error={emailMessage}
              autoFocus
              onChange={(event) => {
                setEmail(event.target.value);
                setEmailMessage(null);
                setAlert(null);
              }}
            />
          ) : null}
          <OtpField
            ref={codeRef}
            label="Doğrulama kodu"
            value={code}
            error={codeMessage}
            autoFocus={!askEmail}
            onChange={(next) => {
              setCode(next);
              setCodeMessage(null);
              setAlert(null);
            }}
          />
          {alert ? <FormAlert title={alert.title} description={alert.description} /> : null}
          <AuthSubmit loading={verifying}>{verifying ? "Doğrulanıyor…" : "Doğrula"}</AuthSubmit>
          <ResendButton cooldown={cooldown} busy={resending} disabled={verifying} onClick={handleResend} />
        </form>
      </AuthCard>
      {codeJustSent && !askEmail ? (
        <AuthFooter desktopOnly delay={180}>
          Yanlış adres mi?
          <AuthFooterLink href="/signup">E-postayı değiştir</AuthFooterLink>
        </AuthFooter>
      ) : (
        <AuthLoginFooter delay={180} />
      )}
    </>
  );
}

export function VerifyEmailClient(props: VerifyEmailClientProps) {
  return (
    <AuthShell screen="verify" label="E-posta doğrulama">
      <VerifyEmailForm {...props} />
    </AuthShell>
  );
}
