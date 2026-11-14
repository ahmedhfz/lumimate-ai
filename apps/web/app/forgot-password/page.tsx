"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { NewPasswordFields } from "@/components/auth/NewPasswordFields";
import { OtpField } from "@/components/auth/OtpField";
import { setAuthNotice, takeAuthEmailHandoff } from "@/components/auth/auth-notice";
import {
  OTP_LENGTH,
  RESEND_COOLDOWN_SECONDS,
  confirmError,
  emailError,
  passwordError,
} from "@/components/auth/auth-validation";
import { isRejectedCodeError } from "@/components/auth/otp-errors";
import {
  AuthBackLink,
  AuthCard,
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
import { usePrehydrationInput } from "@/components/auth/use-prehydration-input";
import { useStepTransition } from "@/components/auth/use-step-transition";
import { TextField, useToast } from "@/components/ui/glass";
import { createClient } from "@/lib/supabase/client";
import { getSafeAuthErrorMessage } from "@/lib/supabase/auth-errors";
import { cn } from "@/lib/utils";

type FlowStep = "email" | "code" | "password";
type LoadingAction = "send" | "verify" | "resend" | "update" | null;
type AlertMessage = { title: string; description: string };

const stepOrder: FlowStep[] = ["email", "code", "password"];
const stepLabels = ["E-posta", "Kod", "Şifre"];

const forgotMessages = {
  code_failed: {
    title: "Kod gönderilemedi",
    description: "Kod gönderilemedi. Biraz sonra tekrar dene.",
  },
  invalid_code: "Kod geçersiz veya süresi dolmuş olabilir.",
  verify_failed_title: "Kod doğrulanamadı",
  missing_code: "E-postana gelen 6 haneli kodu gir.",
  update_failed: {
    title: "Şifre güncellenemedi",
    description: "Bir sorun oluştu. Lütfen tekrar dene.",
  },
} as const;

type PasswordErrors = { password?: string; confirm?: string };

function ForgotPasswordFlow() {
  const router = useRouter();
  const { showToast } = useToast();
  const { step, go, moving, style } = useStepTransition<FlowStep>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  const [passwordErrors, setPasswordErrors] = useState<PasswordErrors>({});
  const [alert, setAlert] = useState<AlertMessage | null>(null);
  const [loadingAction, setLoadingAction] = useState<LoadingAction>(null);
  const [cooldown, startCooldown] = useCooldown(0);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const firstStep = useRef(true);
  // Otomatik doğrulama ile Enter/düğme aynı karede gelirse istek iki kez gitmesin.
  const verifyInFlight = useRef(false);
  // Sunucu HTML'inde yalnız 1. adımın e-posta alanı var; sonraki adımlar istemcide açılır.
  usePrehydrationInput(emailRef, email, setEmail);

  const cleanEmail = email.trim();
  const stepIndex = stepOrder.indexOf(step);
  const isBusy = loadingAction !== null || moving;

  // Girişte yazılmış e-posta varsa alan ön dolu açılır (sessionStorage'dan bir kez okunur).
  useEffect(() => {
    const handedOff = takeAuthEmailHandoff();
    if (handedOff) setEmail(handedOff);
  }, []);

  // Yeni adıma geçince odak o adımın ilk alanına gider (ekran okuyucu yeni adımı alandan duyar).
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    if (step === "code") codeRef.current?.focus({ preventScroll: true });
    if (step === "password") passwordRef.current?.focus({ preventScroll: true });
  }, [step]);

  async function sendRecoveryCode(action: "send" | "resend") {
    const message = emailError(email);
    if (message) {
      setEmailMessage(message);
      if (step !== "email") go("email");
      else emailRef.current?.focus();
      return;
    }

    if (action === "resend" && cooldown > 0) {
      return;
    }

    setLoadingAction(action);
    setAlert(null);

    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);

    setLoadingAction(null);

    if (error) {
      console.error("[forgot-password] recovery_code_failed", error);
      setAlert({
        ...forgotMessages.code_failed,
        description: getSafeAuthErrorMessage(error),
      });
      // Yeniden gönder butonu istek sürerken pasifti; odak body'ye düşmüş olabilir, kod alanına döner (uyarı role="alert").
      if (action === "resend") codeRef.current?.focus();
      return;
    }

    setCode("");
    setCodeMessage(null);
    startCooldown(RESEND_COOLDOWN_SECONDS);
    if (action === "send") {
      go("code");
    } else {
      // Buton bekleme süresince pasifleşir; odak yeni kodun yazılacağı alana geçer.
      codeRef.current?.focus();
      // "kontrol et" birlikte kırılır (dar ekranda "et." tek başına alt satıra düşmesin).
      showToast({ text: "Yeni kod gönderildi. Gelen kutunu kontrol\u00a0et.", kind: "info" });
    }
  }

  async function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    await sendRecoveryCode("send");
  }

  // Hata sonrası kod alanı odakta ve seçili kalır: yeni kod yazmak ya da yapıştırmak eskisinin yerine geçer.
  function selectCode() {
    const input = codeRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }

  async function verifyCode(token: string) {
    if (isBusy || verifyInFlight.current) return;
    setAlert(null);

    if (emailError(email)) {
      go("email");
      return;
    }

    if (token.length !== OTP_LENGTH) {
      setCodeMessage(forgotMessages.missing_code);
      codeRef.current?.focus();
      return;
    }

    verifyInFlight.current = true;
    setLoadingAction("verify");

    const supabase = createClient();
    const { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token,
      type: "recovery",
    });

    verifyInFlight.current = false;
    setLoadingAction(null);

    // Yalnız sunucu kodu reddettiyse kod alanında hata; hız sınırı ve bağlantı/sunucu hatası formda uyarı olur.
    if (error && !isRejectedCodeError(error)) {
      setAlert({ title: forgotMessages.verify_failed_title, description: getSafeAuthErrorMessage(error) });
      selectCode();
      return;
    }

    if (error || !data.session) {
      setCodeMessage(forgotMessages.invalid_code);
      selectCode();
      return;
    }

    setPassword("");
    setConfirmPassword("");
    setPasswordErrors({});
    go("password");
  }

  function handleCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void verifyCode(code);
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    setAlert(null);

    const errors: PasswordErrors = {
      password: passwordError(password) || undefined,
      confirm: confirmError(password, confirmPassword) || undefined,
    };

    if (errors.password || errors.confirm) {
      setPasswordErrors(errors);
      (errors.password ? passwordRef : confirmRef).current?.focus();
      return;
    }

    setPasswordErrors({});
    setLoadingAction("update");

    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      console.error("[forgot-password] update_failed", error);
      setLoadingAction(null);
      setAlert({
        ...forgotMessages.update_failed,
        description: getSafeAuthErrorMessage(error),
      });
      return;
    }

    await supabase.auth.signOut();
    // Giriş ekranı "Şifren güncellendi" toast'ını gösterir ve e-postayı ön doldurur.
    setAuthNotice({ kind: "password-updated", email: cleanEmail });
    router.replace("/login");
  }

  const copy: Record<FlowStep, { title: string; sub?: ReactNode }> = {
    email: {
      title: "Şifreni yenile",
      sub: "E-postana 6 haneli bir kod göndereceğiz.",
    },
    code: {
      title: "Kodu gir",
      sub: (
        <>
          <strong>{cleanEmail}</strong> adresine gelen kodu gir.
        </>
      ),
    },
    password: {
      title: "Yeni şifre belirle",
    },
  };
  const { title, sub } = copy[step];

  return (
    <>
      <AuthTop>
        <AuthBackLink href="/login">Giriş</AuthBackLink>
      </AuthTop>
      <AuthLogo />
      <ol
        className={cn(styles.steps, "max-lg:animate-lm-rise")}
        style={{ animationDelay: "40ms" }}
        aria-label="Şifre yenileme adımları"
      >
        {stepLabels.map((label, index) => (
          <li
            key={label}
            className={styles.step}
            aria-current={index === stepIndex ? "step" : undefined}
            data-state={index < stepIndex ? "done" : undefined}
          >
            <span className={styles.stepBar} aria-hidden="true">
              <span className={styles.stepFill} style={{ width: index <= stepIndex ? "100%" : "0%" }} />
            </span>
            <span className={styles.stepLabel}>{label}</span>
          </li>
        ))}
      </ol>

      <div style={style}>
        <AuthHeading title={title} sub={sub} delay={80} />
        <AuthCard delay={140}>
          {step === "email" ? (
            <form className={styles.form} onSubmit={handleEmailSubmit} noValidate aria-label="Şifreni yenile">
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
                onChange={(event) => {
                  setEmail(event.target.value);
                  setEmailMessage(null);
                  setAlert(null);
                }}
              />
              {alert ? <FormAlert title={alert.title} description={alert.description} /> : null}
              <AuthSubmit loading={loadingAction === "send"}>
                {loadingAction === "send" ? "Gönderiliyor…" : "Kod gönder"}
              </AuthSubmit>
            </form>
          ) : null}

          {step === "code" ? (
            <form className={styles.form} onSubmit={handleCodeSubmit} noValidate aria-label="Kodu gir">
              <OtpField
                ref={codeRef}
                label="Şifre yenileme kodu"
                value={code}
                error={codeMessage}
                onChange={(next) => {
                  // Altıncı hane girilince doğrulama kendiliğinden başlar (yalnız kod değiştiyse; reddedilen kodu yeniden
                  // yapıştırmak isteği tekrarlamaz).
                  const completed = next.length === OTP_LENGTH && next !== code;
                  setCode(next);
                  setCodeMessage(null);
                  setAlert(null);
                  if (completed) void verifyCode(next);
                }}
              />
              {alert ? <FormAlert title={alert.title} description={alert.description} /> : null}
              <AuthSubmit loading={loadingAction === "verify"}>
                {loadingAction === "verify" ? "Doğrulanıyor…" : "Devam"}
              </AuthSubmit>
              <ResendButton
                cooldown={cooldown}
                busy={loadingAction === "resend"}
                disabled={loadingAction === "verify"}
                onClick={() => sendRecoveryCode("resend")}
              />
            </form>
          ) : null}

          {step === "password" ? (
            <form className={styles.form} onSubmit={handlePasswordSubmit} noValidate aria-label="Yeni şifre belirle">
              <NewPasswordFields
                username={cleanEmail}
                password={password}
                confirm={confirmPassword}
                errors={passwordErrors}
                passwordRef={passwordRef}
                confirmRef={confirmRef}
                onPasswordChange={(value) => {
                  setPassword(value);
                  setPasswordErrors((current) => ({ ...current, password: undefined }));
                  setAlert(null);
                }}
                onConfirmChange={(value) => {
                  setConfirmPassword(value);
                  setPasswordErrors((current) => ({ ...current, confirm: undefined }));
                  setAlert(null);
                }}
              />
              {alert ? <FormAlert title={alert.title} description={alert.description} /> : null}
              <AuthSubmit loading={loadingAction === "update"}>
                {loadingAction === "update" ? "Güncelleniyor…" : "Şifreyi güncelle"}
              </AuthSubmit>
            </form>
          ) : null}
        </AuthCard>
      </div>

      <AuthLoginFooter delay={200} />
    </>
  );
}

export default function ForgotPasswordPage() {
  return (
    <AuthShell screen="forgot" label="Şifremi unuttum">
      <ForgotPasswordFlow />
    </AuthShell>
  );
}
