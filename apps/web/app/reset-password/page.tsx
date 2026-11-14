"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { NewPasswordFields } from "@/components/auth/NewPasswordFields";
import { setAuthNotice } from "@/components/auth/auth-notice";
import { confirmError, passwordError } from "@/components/auth/auth-validation";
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
  authStyles as styles,
} from "@/components/auth/AuthShell";
import { buttonClassName } from "@/components/ui/glass";
import { createClient } from "@/lib/supabase/client";
import { getSafeAuthErrorMessage } from "@/lib/supabase/auth-errors";
import { cn } from "@/lib/utils";

type AlertMessage = { title: string; description: string };
type SessionState = "checking" | "ready" | "invalid";
type PasswordErrors = { password?: string; confirm?: string };

const resetMessages = {
  failed: {
    title: "Şifre güncellenemedi",
    description: "Bir sorun oluştu. Lütfen tekrar dene.",
  },
} satisfies Record<string, AlertMessage>;

function ResetPasswordForm() {
  const router = useRouter();
  const [sessionState, setSessionState] = useState<SessionState>("checking");
  // Kurtarma oturumunun hesabı: şifre yöneticisi yeni şifreyi bu hesaba kaydeder (NewPasswordFields gizli alanı).
  const [accountEmail, setAccountEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [alert, setAlert] = useState<AlertMessage | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  // Bağlantıdaki kod oturuma çevrilir; oturum yoksa form yerine "yeni kod iste" gösterilir.
  useEffect(() => {
    let active = true;
    const supabase = createClient();
    const code = new URLSearchParams(window.location.search).get("code");

    async function prepareRecoverySession() {
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        // Tarayıcı istemcisi (detectSessionInUrl) aynı tarayıcıda açılan bağlantının kodunu ilk yüklemede kendisi
        // oturuma çevirir ve kodu adresten siler; bu ikinci deneme o zaman "code verifier yok" hatası verir.
        // Kod adreste duruyorsa çeviri gerçekten başarısız olmuştur.
        const consumedByClient = !new URLSearchParams(window.location.search).has("code");

        if (error && !consumedByClient) {
          if (active) setSessionState("invalid");
          return;
        }
      }

      const { data } = await supabase.auth.getSession();

      if (!active) {
        return;
      }

      setAccountEmail(data.session?.user.email ?? "");
      setSessionState(data.session ? "ready" : "invalid");
    }

    prepareRecoverySession();

    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || sessionState !== "ready") return;
    setAlert(null);

    const nextErrors: PasswordErrors = {
      password: passwordError(password) || undefined,
      confirm: confirmError(password, confirmPassword) || undefined,
    };

    if (nextErrors.password || nextErrors.confirm) {
      setErrors(nextErrors);
      (nextErrors.password ? passwordRef : confirmRef).current?.focus();
      return;
    }

    setErrors({});
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      console.error("[reset-password] update_failed", error);
      setLoading(false);
      setAlert({
        ...resetMessages.failed,
        description: getSafeAuthErrorMessage(error),
      });
      return;
    }

    await supabase.auth.signOut();
    setAuthNotice({ kind: "password-updated" });
    router.replace("/login");
    router.refresh();
  }

  const invalid = sessionState === "invalid";

  return (
    <>
      <AuthTop>
        <AuthBackLink href="/login">Giriş</AuthBackLink>
      </AuthTop>
      <AuthLogo />
      <AuthHeading
        title={invalid ? "Bağlantı geçerli değil" : "Yeni şifre belirle"}
        sub={invalid ? "Bağlantının süresi dolmuş olabilir." : undefined}
      />
      <AuthCard>
        {invalid ? (
          <div className={styles.form}>
            <Link href="/forgot-password" className={cn(buttonClassName({ fullWidth: true }), styles.submit)}>
              Yeni kod iste
            </Link>
          </div>
        ) : (
          <form className={styles.form} onSubmit={handleSubmit} noValidate aria-label="Yeni şifre belirle">
            <NewPasswordFields
              username={accountEmail}
              password={password}
              confirm={confirmPassword}
              errors={errors}
              disabled={sessionState !== "ready"}
              passwordRef={passwordRef}
              confirmRef={confirmRef}
              onPasswordChange={(value) => {
                setPassword(value);
                setErrors((current) => ({ ...current, password: undefined }));
                setAlert(null);
              }}
              onConfirmChange={(value) => {
                setConfirmPassword(value);
                setErrors((current) => ({ ...current, confirm: undefined }));
                setAlert(null);
              }}
            />
            {alert ? <FormAlert title={alert.title} description={alert.description} /> : null}
            <AuthSubmit loading={loading || sessionState === "checking"}>
              {loading ? "Güncelleniyor…" : sessionState === "checking" ? "Bağlantı kontrol ediliyor…" : "Şifreyi güncelle"}
            </AuthSubmit>
          </form>
        )}
      </AuthCard>
      {invalid ? null : (
        <AuthFooter delay={180}>
          Bağlantı çalışmadı mı?
          <AuthFooterLink href="/forgot-password">Yeniden gönder</AuthFooterLink>
        </AuthFooter>
      )}
      <AuthLoginFooter delay={invalid ? 180 : 220} />
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthShell screen="reset" label="Şifre sıfırlama">
      <ResetPasswordForm />
    </AuthShell>
  );
}
