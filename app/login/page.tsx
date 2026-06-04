"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Lock, Mail } from "lucide-react";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { AuthToast } from "@/components/ui/AuthToast";

type SubmitState = "idle" | "loading" | "success" | "error";
type ToastMessage = {
  type: "error" | "success";
  title: string;
  description: string;
};

const loginMessages: Record<string, ToastMessage> = {
  missing_fields: {
    type: "error",
    title: "Eksik bilgi var",
    description: "Devam etmek için e-posta ve şifre alanlarını doldur.",
  },
  invalid_credentials: {
    type: "error",
    title: "Giriş bilgileri hatalı",
    description: "E-posta veya şifre doğru değil. Bilgilerini kontrol edip tekrar dene.",
  },
  email_not_confirmed: {
    type: "error",
    title: "E-posta doğrulanmamış",
    description: "Devam etmek için e-posta adresine gelen 6 haneli kodu doğrula.",
  },
  oauth_failed: {
    type: "error",
    title: "Google girişi başlatılamadı",
    description: "Google ile giriş başlatılamadı. Biraz sonra tekrar dene.",
  },
  unexpected: {
    type: "error",
    title: "Giriş yapılamadı",
    description: "Bir sorun oluştu. Biraz sonra tekrar dene.",
  },
  success: {
    type: "success",
    title: "Giriş başarılı",
    description: "Dashboard hazırlanıyor.",
  },
};

const rememberedEmailStorageKey = "lumimate:login-email";

function getLoginErrorMessage(error: { code?: string; message?: string }) {
  const normalizedMessage = error.message?.toLowerCase() || "";

  if (error.code && loginMessages[error.code]) {
    return loginMessages[error.code];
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
    description: error.message || loginMessages.unexpected.description,
  };
}

function getOAuthRedirectUrl() {
  return `${window.location.origin}/auth/callback?next=/dashboard/today`;
}

function isEmailNotConfirmedError(error: { code?: string; message?: string }) {
  const normalizedMessage = error.message?.toLowerCase() || "";
  return (
    error.code === "email_not_confirmed" ||
    normalizedMessage.includes("email not confirmed") ||
    normalizedMessage.includes("email not verified")
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [oauthState, setOauthState] = useState<SubmitState>("idle");
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let isActive = true;
    const supabase = createClient();

    const rememberedEmail = window.localStorage.getItem(rememberedEmailStorageKey);
    if (rememberedEmail) {
      setEmail(rememberedEmail);
      setRememberMe(true);
    }

    // Kullanıcıda geçerli session varsa login formunu tekrar göstermeden dashboard'a döner.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!isActive) {
          return;
        }

        if (data.session) {
          router.replace("/dashboard/today");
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
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitState("loading");
    setToast(null);

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") || "").trim();
    const password = String(formData.get("password") || "");

    if (!email || !password) {
      setSubmitState("error");
      setToast(loginMessages.missing_fields);
      return;
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setSubmitState("error");
      setToast(getLoginErrorMessage(error));

      if (isEmailNotConfirmedError(error)) {
        window.setTimeout(() => {
          router.push(`/verify-email?email=${encodeURIComponent(email)}`);
        }, 900);
      }

      return;
    }

    if (rememberMe) {
      window.localStorage.setItem(rememberedEmailStorageKey, email);
    } else {
      window.localStorage.removeItem(rememberedEmailStorageKey);
    }

    setSubmitState("success");
    setToast(loginMessages.success);
    router.replace("/dashboard/today");
    router.refresh();
  }

  async function handleGoogleSignIn() {
    setOauthState("loading");
    setToast(null);

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: getOAuthRedirectUrl(),
      },
    });

    if (error) {
      setOauthState("error");
      setToast({
        ...loginMessages.oauth_failed,
        description: error.message || loginMessages.oauth_failed.description,
      });
    }
  }

  const emailLoading = submitState === "loading";
  const oauthLoading = oauthState === "loading";
  const disabled = checkingSession || emailLoading || oauthLoading;

  return (
    <main className="relative grid min-h-screen overflow-hidden bg-[#f5efff] px-5 py-8 text-[#4D3D8E]">
      <img
        src="/assets/login-background.webp"
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      <div className="pointer-events-none absolute inset-0 bg-white/10" />

      <section className="relative z-10 m-auto w-full max-w-[458px] rounded-[36px] border border-white/70 bg-white/45 px-8 py-10 shadow-[0_30px_90px_rgba(108,74,190,0.20)] backdrop-blur-[18px] sm:px-9 sm:py-11">
        <div className="text-center">
          <div className="mb-5 flex items-center justify-center">
            <img
              src={assets.logoFull}
              alt="LumiMate"
              className="h-20 w-auto max-w-[300px] object-contain"
            />
          </div>

          <h2 className="text-[25px] font-bold leading-tight text-[#40337E] sm:text-[27px]">
            Tekrar hoş geldin!
          </h2>
          <p className="mt-3 text-[17px] font-medium text-[#8C7BC8]">
            Hesabına giriş yaparak devam et.
          </p>
        </div>

        <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
          <label className="relative block">
            <Mail
              size={24}
              className="absolute left-6 top-1/2 -translate-y-1/2 text-[#9D78F8]"
            />
            <input
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="E-Posta"
              disabled={checkingSession || oauthLoading}
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-[70px] pr-5 text-[18px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 disabled:cursor-not-allowed disabled:opacity-70"
            />
          </label>

          <label className="relative block">
            <Lock
              size={24}
              className="absolute left-6 top-1/2 -translate-y-1/2 text-[#9D78F8]"
            />
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Şifre"
              disabled={checkingSession || oauthLoading}
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-[70px] pr-16 text-[18px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 disabled:cursor-not-allowed disabled:opacity-70"
            />
            <button
              type="button"
              aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
              aria-pressed={showPassword}
              disabled={disabled}
              onClick={() => setShowPassword((current) => !current)}
              className="absolute right-5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[#9B8CC8] transition hover:bg-white/60 hover:text-[#7C4DFF] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Eye size={25} />
            </button>
          </label>

          <div className="flex items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-[15px] font-bold text-[#6F61A8]">
              <input
                name="rememberMe"
                type="checkbox"
                checked={rememberMe}
                disabled={disabled}
                onChange={(event) => setRememberMe(event.target.checked)}
                className="h-4 w-4 accent-[#8B5CFF] disabled:cursor-not-allowed"
              />
              Beni hatırla
            </label>

            <Link
              href="/forgot-password"
              className="text-[15px] font-bold text-[#8B5CFF] transition hover:text-[#6F3DFF]"
            >
              Şifremi unuttum
            </Link>
          </div>

          <button
            type="submit"
            disabled={disabled}
            className="flex h-[64px] w-full items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[20px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
          >
            {emailLoading ? "Giriş yapılıyor..." : "Giriş Yap"}
          </button>
        </form>

        <div className="my-7 grid grid-cols-[1fr_auto_1fr] items-center gap-4 text-[18px] font-medium text-[#8C7BC8]">
          <span className="h-px bg-[#D9CDF8]" />
          veya
          <span className="h-px bg-[#D9CDF8]" />
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={handleGoogleSignIn}
          className="flex h-[64px] w-full items-center justify-center gap-5 rounded-full border border-[#CDB9FF] bg-white/42 text-[18px] font-bold text-[#4E438C] transition hover:bg-white/62 hover:shadow-[0_14px_32px_rgba(108,74,190,0.12)] disabled:cursor-not-allowed disabled:opacity-70"
        >
          <img src="/assets/icons8-google.svg" alt="" className="h-8 w-8" />
          {oauthLoading ? "Google'a yönlendiriliyor..." : "Google ile Giriş Yap"}
        </button>

        <p className="mt-7 text-center text-[17px] font-medium text-[#8C7BC8]">
          Hesabınız yok mu?{" "}
          <Link href="/signup" className="font-extrabold text-[#8B5CFF]">
            Hesap oluştur
          </Link>
        </p>
      </section>

      {toast ? (
        <AuthToast
          type={toast.type}
          title={toast.title}
          description={toast.description}
          durationMs={toast.type === "success" ? 2200 : 4200}
          onClose={() => setToast(null)}
        />
      ) : null}
    </main>
  );
}
