"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  MIN_PASSWORD_LENGTH,
  STRONG_PASSWORD_LENGTH,
  confirmError,
  emailError,
  passwordError,
} from "@/components/auth/auth-validation";
import { PasswordStrength } from "@/components/auth/PasswordStrength";
import { setAuthEmailHandoff } from "@/components/auth/auth-notice";
import { usePrehydrationInput } from "@/components/auth/use-prehydration-input";
import {
  AuthAlertLink,
  AuthBackLink,
  AuthCard,
  AuthDivider,
  AuthFooter,
  AuthFooterLink,
  AuthHeading,
  AuthLogo,
  AuthShell,
  AuthSubmit,
  AuthTop,
  FormAlert,
  GoogleButton,
  authStyles as styles,
} from "@/components/auth/AuthShell";
import { TextField } from "@/components/ui/glass";
import { createClient } from "@/lib/supabase/client";
import { getSafeAuthErrorMessage } from "@/lib/supabase/auth-errors";

/** existingAccount: adres zaten kayıtlı; uyarıda "Giriş yap" ve "Şifremi unuttum" bağlantıları gösterilir. */
type AlertMessage = { title: string; description: string; existingAccount?: boolean };

const signupMessages = {
  weak_password: {
    title: "Şifre çok zayıf",
    description: "Daha güçlü bir şifre seç. En az 6 karakter kullanmanı öneririm.",
  },
  user_already_exists: {
    title: "Bu e-posta zaten kayıtlı",
    description: "Bu adresle daha önce hesap oluşturulmuş. Giriş yapabilir ya da şifreni yenileyebilirsin.",
    existingAccount: true,
  },
  invalid_email: {
    title: "E-posta geçerli değil",
    description: "Lütfen geçerli bir e-posta adresi yaz.",
  },
  oauth_failed: {
    title: "Google kaydı başlatılamadı",
    description: "Biraz sonra tekrar dene.",
  },
  unexpected: {
    title: "Kayıt tamamlanamadı",
    description: "Bir sorun oluştu. Lütfen tekrar dene.",
  },
} satisfies Record<string, AlertMessage>;

function getSignupErrorMessage(error: { code?: string; message?: string }): AlertMessage {
  const normalizedMessage = error.message?.toLowerCase() || "";

  if (error.code && error.code in signupMessages) {
    return signupMessages[error.code as keyof typeof signupMessages];
  }

  if (
    normalizedMessage.includes("already registered") ||
    normalizedMessage.includes("already exists")
  ) {
    return signupMessages.user_already_exists;
  }

  if (normalizedMessage.includes("rate limit") || normalizedMessage.includes("too many")) {
    return {
      ...signupMessages.unexpected,
      description: getSafeAuthErrorMessage(error),
    };
  }

  if (normalizedMessage.includes("password")) {
    return signupMessages.weak_password;
  }

  if (normalizedMessage.includes("email")) {
    return signupMessages.invalid_email;
  }

  return {
    ...signupMessages.unexpected,
    description: getSafeAuthErrorMessage(error),
  };
}

/** signUp başarılı döndü ama kullanıcının hiç kimliği yok: adres zaten kayıtlı (e-posta onayı açıkken). */
function isExistingAccountResponse(user: { identities?: unknown[] } | null | undefined) {
  return Boolean(user && Array.isArray(user.identities) && user.identities.length === 0);
}

function getOAuthRedirectUrl() {
  return `${window.location.origin}/auth/callback?next=/dashboard/today`;
}

type FieldErrors = { name?: string; email?: string; password?: string; confirm?: string };

const meterLabelId = "signup-strength";
const hintId = "signup-password-hint";

function SignupForm() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<AlertMessage | null>(null);
  const [busy, setBusy] = useState<"email" | "google" | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  usePrehydrationInput(nameRef, displayName, setDisplayName);
  usePrehydrationInput(emailRef, email, setEmail);
  usePrehydrationInput(passwordRef, password, setPassword);
  usePrehydrationInput(confirmRef, confirmPassword, setConfirmPassword);

  // Tekrar alanı doluyken eşleşme canlı gösterilir; gönderimde boşluk da hata olur.
  const confirmMessage = fieldErrors.confirm || confirmError(password, confirmPassword, true);

  function clearOnChange(key: keyof FieldErrors) {
    setFieldErrors((current) => ({ ...current, [key]: undefined }));
    setAlert(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const errors: FieldErrors = {
      name: displayName.trim() ? undefined : "Ad Soyad gerekli",
      email: emailError(email) || undefined,
      password: passwordError(password) || undefined,
      confirm: confirmError(password, confirmPassword) || undefined,
    };
    const firstInvalid = errors.name
      ? nameRef
      : errors.email
        ? emailRef
        : errors.password
          ? passwordRef
          : errors.confirm
            ? confirmRef
            : null;

    if (firstInvalid) {
      setFieldErrors(errors);
      setAlert(null);
      firstInvalid.current?.focus();
      return;
    }

    setFieldErrors({});
    setAlert(null);
    setBusy("email");

    const cleanEmail = email.trim();
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          display_name: displayName.trim(),
        },
        emailRedirectTo: getOAuthRedirectUrl(),
      },
    });

    if (error) {
      setBusy(null);
      setAlert(getSignupErrorMessage(error));
      return;
    }

    // E-posta onayı açıkken kayıtlı (doğrulanmış) adres hata dönmez: Supabase kimliği olmayan sahte bir kullanıcı döner
    // (identities: []) ve e-posta gönderilmez. Doğrulama ekranına geçilseydi hiç gelmeyecek kod beklenirdi.
    if (isExistingAccountResponse(data.user)) {
      setBusy(null);
      setAlert(signupMessages.user_already_exists);
      return;
    }

    // Kod az önce gönderildi: doğrulama ekranında "Kodu tekrar gönder" 30 sn beklemeli başlar.
    router.push(`/verify-email?email=${encodeURIComponent(cleanEmail)}&sent=1`);
  }

  async function handleGoogleSignIn() {
    if (busy) return;
    setBusy("google");
    setAlert(null);

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: getOAuthRedirectUrl(),
      },
    });

    if (error) {
      console.error("[signup] oauth_failed", error);
      setBusy(null);
      setAlert(signupMessages.oauth_failed);
    }
  }

  const inputsDisabled = busy === "google";

  return (
    <>
      <AuthTop>
        <AuthBackLink href="/login">Giriş</AuthBackLink>
      </AuthTop>
      <AuthLogo />
      <AuthHeading title="Hesap oluştur" />
      <AuthCard>
        <form className={styles.form} onSubmit={handleSubmit} noValidate aria-label="Kayıt formu">
          <TextField
            ref={nameRef}
            label="Ad Soyad"
            icon="user-rounded"
            name="display_name"
            autoComplete="name"
            placeholder="Ad Soyad"
            value={displayName}
            error={fieldErrors.name}
            disabled={inputsDisabled}
            onChange={(event) => {
              setDisplayName(event.target.value);
              clearOnChange("name");
            }}
          />
          {/* Hesap kimliği e-postadır: autocomplete="username" şifre yöneticisinin yeni kaydı bu hesapla eşlemesi içindir. */}
          <TextField
            ref={emailRef}
            label="E-posta"
            icon="letter"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            placeholder="E-Posta"
            value={email}
            error={fieldErrors.email}
            disabled={inputsDisabled}
            onChange={(event) => {
              setEmail(event.target.value);
              clearOnChange("email");
            }}
          />
          {/* Alan → hata → güç çizgileri (DOM); telefonda hata çizgilerin altında görünür (auth.module.css .pwGroup). */}
          <div className={styles.pwGroup}>
            <TextField
              ref={passwordRef}
              className={styles.pwField}
              label="Şifre"
              icon="lock-keyhole"
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder="Şifre"
              value={password}
              error={fieldErrors.password}
              disabled={inputsDisabled}
              aria-describedby={`${meterLabelId}${fieldErrors.password ? "" : ` ${hintId}`}`}
              onChange={(event) => {
                setPassword(event.target.value);
                clearOnChange("password");
              }}
            />
            <PasswordStrength password={password} labelId={meterLabelId} />
            {fieldErrors.password ? null : (
              <p id={hintId} className={styles.hint}>
                En az {MIN_PASSWORD_LENGTH} karakter; güçlü şifre: {STRONG_PASSWORD_LENGTH}+, harf ve rakam.
              </p>
            )}
          </div>
          <TextField
            ref={confirmRef}
            label="Şifreyi onayla"
            icon="lock-keyhole"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            placeholder="Şifreyi Onayla"
            value={confirmPassword}
            error={confirmMessage || undefined}
            disabled={inputsDisabled}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              clearOnChange("confirm");
            }}
          />
          {alert ? (
            <FormAlert
              title={alert.title}
              description={alert.description}
              actions={
                alert.existingAccount ? (
                  <>
                    {/* Yazılan e-posta giriş ve şifre yenileme ekranlarında ön dolu açılır (sekmeye özel, URL'siz). */}
                    <AuthAlertLink href="/login" onClick={() => setAuthEmailHandoff(email.trim())}>
                      Giriş yap
                    </AuthAlertLink>
                    <AuthAlertLink href="/forgot-password" onClick={() => setAuthEmailHandoff(email.trim())}>
                      Şifremi unuttum
                    </AuthAlertLink>
                  </>
                ) : undefined
              }
            />
          ) : null}
          <AuthSubmit loading={busy === "email"} disabled={busy === "google"}>
            {busy === "email" ? "Hesap oluşturuluyor…" : "Kayıt Ol"}
          </AuthSubmit>
        </form>
      </AuthCard>
      <AuthDivider />
      <GoogleButton busy={busy === "google"} onClick={handleGoogleSignIn} />
      <AuthFooter>
        Zaten hesabın var mı?
        <AuthFooterLink href="/login">Giriş yap</AuthFooterLink>
      </AuthFooter>
    </>
  );
}

export default function SignupPage() {
  return (
    <AuthShell screen="signup" label="Kayıt ol">
      <SignupForm />
    </AuthShell>
  );
}
