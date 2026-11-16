"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { setAuthEmailHandoff, takeAuthEmailHandoff, takeAuthNotice } from "@/components/auth/auth-notice";
import { emailError } from "@/components/auth/auth-validation";
import { useDelayedRedirect } from "@/components/auth/use-delayed-redirect";
import { usePrehydrationInput } from "@/components/auth/use-prehydration-input";
import {
  AuthCard,
  AuthDivider,
  AuthFooter,
  AuthFooterLink,
  AuthHeading,
  AuthLogo,
  AuthShell,
  AuthSubmit,
  FormAlert,
  GoogleButton,
  authStyles as styles,
} from "@/components/auth/AuthShell";
import { TextField, useToast } from "@/components/ui/glass";
import { DEFAULT_AUTH_REDIRECT } from "@/lib/auth-redirect";
import { createClient } from "@/lib/supabase/client";
import { getSafeAuthErrorMessage } from "@/lib/supabase/auth-errors";

type AlertMessage = { title: string; description: string };

const loginMessages = {
  invalid_credentials: {
    title: "Giriş bilgileri hatalı",
    description: "E-posta veya şifreyi kontrol edip tekrar dene.",
  },
  email_not_confirmed: {
    title: "E-posta doğrulanmamış",
    description: "Devam etmek için e-posta adresine gelen 6 haneli kodu doğrula.",
  },
  oauth_failed: {
    title: "Google girişi başlatılamadı",
    description: "Biraz sonra tekrar dene.",
  },
  unexpected: {
    title: "Giriş yapılamadı",
    description: "Bir sorun oluştu. Lütfen tekrar dene.",
  },
} satisfies Record<string, AlertMessage>;

function getLoginErrorMessage(error: { code?: string; message?: string }): AlertMessage {
  const normalizedMessage = error.message?.toLowerCase() || "";

  if (error.code && error.code in loginMessages) {
    return loginMessages[error.code as keyof typeof loginMessages];
  }

  if (
    normalizedMessage.includes("invalid login credentials") ||
    normalizedMessage.includes("invalid credentials")
  ) {
    return loginMessages.invalid_credentials;
  }

  if (normalizedMessage.includes("email not confirmed")) {
    return loginMessages.email_not_confirmed;
  }

  return {
    ...loginMessages.unexpected,
    description: getSafeAuthErrorMessage(error),
  };
}

// Varsayılan hedefte adres eskisiyle aynı kalır (Supabase izinli yönlendirme adresleri değişmesin); başka hedef kodlanır.
function getOAuthRedirectUrl(next: string) {
  const target = next === DEFAULT_AUTH_REDIRECT ? next : encodeURIComponent(next);
  return `${window.location.origin}/auth/callback?next=${target}`;
}

function isEmailNotConfirmedError(error: { code?: string; message?: string }) {
  const normalizedMessage = error.message?.toLowerCase() || "";
  return (
    error.code === "email_not_confirmed" ||
    normalizedMessage.includes("email not confirmed") ||
    normalizedMessage.includes("email not verified")
  );
}

type FieldErrors = { email?: string; password?: string };

/** `next`: girişten sonra dönülecek uygulama içi adres (sunucu sayfası getSafeNextPath'ten geçirir). */
function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState<AlertMessage | null>(null);
  const [busy, setBusy] = useState<"password" | "google" | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  usePrehydrationInput(emailRef, email, setEmail);
  usePrehydrationInput(passwordRef, password, setPassword);
  // Doğrulanmamış hesapta doğrulama ekranına gecikmeli geçiş; bu sürede "Kayıt ol" ya da "Şifremi unuttum"a basılırsa
  // ya da yeniden gönderilirse iptal edilir (kullanıcı geri çekilmez).
  const verifyRedirect = useDelayedRedirect();

  useEffect(() => {
    let isActive = true;
    const supabase = createClient();

    // Kullanıcıda geçerli session varsa login formunu tekrar göstermeden hedefe (varsayılan Bugün) döner.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!isActive) {
          return;
        }

        if (data.session) {
          router.replace(next);
          router.refresh();
          return;
        }

        setCheckingSession(false);
      })
      .catch(() => {
        if (isActive) {
          setCheckingSession(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, [router, next]);

  // Şifre yenileme akışından gelindiyse: "Şifren güncellendi" toast'ı ve e-posta ön dolu. Kayıtta "Bu e-posta zaten
  // kayıtlı" uyarısındaki "Giriş yap"tan gelindiyse yazılan e-posta ön dolu (kullanıcı bu arada yazdıysa ezilmez).
  useEffect(() => {
    const notice = takeAuthNotice();
    const handedOff = takeAuthEmailHandoff();
    if (notice?.kind === "password-updated") {
      if (notice.email) setEmail(notice.email);
      showToast({ text: "Şifren güncellendi, giriş yapabilirsin.", kind: "done" });
      return;
    }
    if (handedOff) setEmail((current) => current || handedOff);
  }, [showToast]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || checkingSession) return;
    verifyRedirect.cancel();

    const errors: FieldErrors = {
      email: emailError(email) || undefined,
      password: password ? undefined : "Şifre gerekli",
    };

    if (errors.email || errors.password) {
      setFieldErrors(errors);
      setAlert(null);
      (errors.email ? emailRef : passwordRef).current?.focus();
      return;
    }

    setFieldErrors({});
    setAlert(null);
    setBusy("password");

    const cleanEmail = email.trim();
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      setBusy(null);
      setAlert(getLoginErrorMessage(error));

      if (isEmailNotConfirmedError(error)) {
        verifyRedirect.schedule(() => router.push(`/verify-email?email=${encodeURIComponent(cleanEmail)}`), 900);
      }

      return;
    }

    // Başarı: buton "Giriş yapılıyor…" olarak kalır, hedef (varsayılan Bugün) açılır.
    router.replace(next);
    router.refresh();
  }

  async function handleGoogleSignIn() {
    if (busy || checkingSession) return;
    verifyRedirect.cancel();
    setBusy("google");
    setAlert(null);

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: getOAuthRedirectUrl(next),
      },
    });

    if (error) {
      console.error("[login] oauth_failed", error);
      setBusy(null);
      setAlert(loginMessages.oauth_failed);
    }
  }

  // Oturum denetimi (birkaç ms) ve gönderim sürerken eylemler yok sayılır; görünüm sönmez (ilk karede titreme olmasın).
  const inputsDisabled = busy === "google";

  return (
    <>
      <AuthLogo />
      <AuthHeading title="Tekrar hoş geldin" />
      <AuthCard>
        <form className={styles.form} onSubmit={handleSubmit} noValidate aria-label="Giriş formu">
          {/* Hesap kimliği e-postadır: autocomplete="username" şifre yöneticisinin kaydı bu hesapla eşlemesi içindir. */}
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
              setFieldErrors((current) => ({ ...current, email: undefined }));
              setAlert(null);
            }}
          />
          <TextField
            ref={passwordRef}
            label="Şifre"
            icon="lock-keyhole"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Şifre"
            value={password}
            error={fieldErrors.password}
            disabled={inputsDisabled}
            onChange={(event) => {
              setPassword(event.target.value);
              setFieldErrors((current) => ({ ...current, password: undefined }));
              setAlert(null);
            }}
          />
          <div className={styles.linkRow}>
            <Link
              href="/forgot-password"
              className="lm-link"
              onClick={() => {
                // Yazılmış geçerli e-posta şifre yenileme ekranına taşınır (adres çubuğuna yazılmaz).
                if (!emailError(email)) setAuthEmailHandoff(email.trim());
              }}
            >
              Şifremi unuttum
            </Link>
          </div>
          {alert ? <FormAlert title={alert.title} description={alert.description} /> : null}
          <AuthSubmit loading={busy === "password"} disabled={busy === "google"} className={styles.submitTight}>
            {busy === "password" ? "Giriş yapılıyor…" : "Giriş Yap"}
          </AuthSubmit>
        </form>
      </AuthCard>
      <AuthDivider />
      <GoogleButton busy={busy === "google"} onClick={handleGoogleSignIn} />
      <AuthFooter>
        Hesabın yok mu?
        <AuthFooterLink href="/signup">Kayıt ol</AuthFooterLink>
      </AuthFooter>
    </>
  );
}

export function LoginClient({ next = DEFAULT_AUTH_REDIRECT }: { next?: string }) {
  return (
    <AuthShell screen="login" label="Giriş">
      <LoginForm next={next} />
    </AuthShell>
  );
}
