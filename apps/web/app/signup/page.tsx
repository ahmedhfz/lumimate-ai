"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, UserRound } from "lucide-react";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { getSafeAuthErrorMessage } from "@/lib/supabase/auth-errors";
import { AuthToast } from "@/components/ui/AuthToast";

type SubmitState = "idle" | "loading" | "success" | "error";
type ToastMessage = {
  type: "error" | "success";
  title: string;
  description: string;
};

const signupMessages: Record<string, ToastMessage> = {
  missing_fields: {
    type: "error",
    title: "Eksik bilgi var",
    description: "Devam etmek için ad soyad, e-posta ve şifre alanlarını doldur.",
  },
  password_mismatch: {
    type: "error",
    title: "Şifreler eşleşmiyor",
    description: "İki şifre alanı aynı olmalı. Lütfen tekrar kontrol et.",
  },
  weak_password: {
    type: "error",
    title: "Şifre çok zayıf",
    description: "Daha güçlü bir şifre seç. En az 6 karakter kullanmanı öneririm.",
  },
  user_already_exists: {
    type: "error",
    title: "Bu e-posta zaten kayıtlı",
    description: "Bu adresle daha önce hesap oluşturulmuş. Giriş yapmayı deneyebilirsin.",
  },
  invalid_email: {
    type: "error",
    title: "E-posta geçerli değil",
    description: "Lütfen geçerli bir e-posta adresi yaz.",
  },
  oauth_failed: {
    type: "error",
    title: "Google kaydı başlatılamadı",
    description: "Google ile devam etme akışı başlatılamadı. Biraz sonra tekrar dene.",
  },
  unexpected: {
    type: "error",
    title: "Kayıt tamamlanamadı",
    description: "Bir sorun oluştu. Lütfen tekrar dene.",
  },
  success: {
    type: "success",
    title: "Hesap oluşturuldu",
    description: "6 haneli doğrulama kodunu e-posta adresine gönderdik.",
  },
};

function getSignupErrorMessage(error: { code?: string; message?: string }) {
  const normalizedMessage = error.message?.toLowerCase() || "";

  if (error.code && signupMessages[error.code]) {
    return signupMessages[error.code];
  }

  if (
    normalizedMessage.includes("already registered") ||
    normalizedMessage.includes("already exists")
  ) {
    return {
      ...signupMessages.user_already_exists,
      description: getSafeAuthErrorMessage(error),
    };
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

function getOAuthRedirectUrl() {
  return `${window.location.origin}/auth/callback?next=/dashboard/today`;
}

export default function SignupPage() {
  const router = useRouter();
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [oauthState, setOauthState] = useState<SubmitState>("idle");
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSubmitState("loading");
    setToast(null);

    const formData = new FormData(form);
    const displayName = String(formData.get("display_name") || "").trim();
    const email = String(formData.get("email") || "").trim();
    const password = String(formData.get("password") || "");
    const confirmPassword = String(formData.get("confirm_password") || "");

    if (!displayName || !email || !password || !confirmPassword) {
      setSubmitState("error");
      setToast(signupMessages.missing_fields);
      return;
    }

    if (password !== confirmPassword) {
      setSubmitState("error");
      setToast(signupMessages.password_mismatch);
      return;
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: displayName,
        },
        emailRedirectTo: getOAuthRedirectUrl(),
      },
    });

    if (error) {
      setSubmitState("error");
      setToast(getSignupErrorMessage(error));
      return;
    }

    form.reset();
    setSubmitState("success");
    setToast(signupMessages.success);
    router.push(`/verify-email?email=${encodeURIComponent(email)}`);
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
      console.error("[signup] oauth_failed", error);
      setOauthState("error");
      setToast(signupMessages.oauth_failed);
    }
  }

  const emailLoading = submitState === "loading";
  const oauthLoading = oauthState === "loading";
  const disabled = emailLoading || oauthLoading;

  return (
    <main className="relative grid min-h-screen overflow-hidden bg-[#f5efff] px-4 py-8 text-[#4D3D8E] sm:px-5 [@media(max-height:820px)]:py-4">
      <img
        src="/assets/login-background.webp"
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      <div className="pointer-events-none absolute inset-0 bg-white/10" />

      <section className="relative z-10 m-auto w-full min-w-0 max-w-[458px] rounded-[36px] border border-white/70 bg-white/45 px-5 py-8 shadow-[0_30px_90px_rgba(108,74,190,0.20)] backdrop-blur-[18px] sm:px-9 sm:py-11 [@media(max-height:820px)]:py-7">
        <div className="text-center">
          <div className="mb-5 flex items-center justify-center [@media(max-height:820px)]:mb-3">
            <img
              src={assets.logoFull}
              alt="LumiMate AI"
              className="h-20 w-auto max-w-full object-contain [@media(max-height:820px)]:h-14"
            />
          </div>

          <h2 className="text-[25px] font-bold leading-tight text-[#40337E] sm:text-[27px]">
            Hesap oluştur
          </h2>
          <p className="mt-3 text-[17px] font-medium text-[#8C7BC8] max-sm:text-balance">
            Başlamak için temel bilgilerini gir.
          </p>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={handleGoogleSignIn}
          className="mt-7 flex h-[64px] w-full items-center justify-center gap-3 rounded-full border border-[#CDB9FF] bg-white/42 text-[18px] font-bold text-[#4E438C] transition hover:bg-white/62 hover:shadow-[0_14px_32px_rgba(108,74,190,0.12)] disabled:cursor-not-allowed disabled:opacity-70 sm:gap-5 [@media(max-height:820px)]:mt-5"
        >
          <img src="/assets/icons8-google.svg" alt="" className="h-8 w-8" />
          {oauthLoading ? "Google'a yönlendiriliyor..." : "Google ile Devam Et"}
        </button>

        <div className="my-7 grid grid-cols-[1fr_auto_1fr] items-center gap-4 text-[18px] font-medium text-[#8C7BC8] [@media(max-height:820px)]:my-5">
          <span className="h-px bg-[#D9CDF8]" />
          veya
          <span className="h-px bg-[#D9CDF8]" />
        </div>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <label className="relative block">
            <UserRound
              size={24}
              className="absolute left-5 top-1/2 -translate-y-1/2 text-[#9D78F8] sm:left-6"
            />
            <input
              name="display_name"
              type="text"
              autoComplete="name"
              placeholder="Ad Soyad"
              disabled={oauthLoading}
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-5 text-base font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 disabled:cursor-not-allowed disabled:opacity-70 sm:pl-[70px] sm:text-[18px]"
            />
          </label>

          <label className="relative block">
            <Mail
              size={24}
              className="absolute left-5 top-1/2 -translate-y-1/2 text-[#9D78F8] sm:left-6"
            />
            <input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="E-Posta"
              disabled={oauthLoading}
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-5 text-base font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 disabled:cursor-not-allowed disabled:opacity-70 sm:pl-[70px] sm:text-[18px]"
            />
          </label>

          <label className="relative block">
            <Lock
              size={24}
              className="absolute left-5 top-1/2 -translate-y-1/2 text-[#9D78F8] sm:left-6"
            />
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Şifre"
              disabled={oauthLoading}
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-14 text-base font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 disabled:cursor-not-allowed disabled:opacity-70 sm:pl-[70px] sm:pr-16 sm:text-[18px]"
            />
            <button
              type="button"
              aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
              aria-pressed={showPassword}
              disabled={disabled}
              onClick={() => setShowPassword((current) => !current)}
              className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[#9B8CC8] transition hover:bg-white/60 hover:text-[#7C4DFF] disabled:cursor-not-allowed disabled:opacity-60 sm:right-3"
            >
              {showPassword ? <EyeOff size={25} /> : <Eye size={25} />}
            </button>
          </label>

          <label className="relative block">
            <Lock
              size={24}
              className="absolute left-5 top-1/2 -translate-y-1/2 text-[#9D78F8] sm:left-6"
            />
            <input
              name="confirm_password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Şifreyi Onayla"
              disabled={oauthLoading}
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-14 text-base font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 disabled:cursor-not-allowed disabled:opacity-70 sm:pl-[70px] sm:pr-16 sm:text-[18px]"
            />
            <button
              type="button"
              aria-label={showConfirmPassword ? "Şifre onayını gizle" : "Şifre onayını göster"}
              aria-pressed={showConfirmPassword}
              disabled={disabled}
              onClick={() => setShowConfirmPassword((current) => !current)}
              className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[#9B8CC8] transition hover:bg-white/60 hover:text-[#7C4DFF] disabled:cursor-not-allowed disabled:opacity-60 sm:right-3"
            >
              {showConfirmPassword ? <EyeOff size={25} /> : <Eye size={25} />}
            </button>
          </label>

          <button
            type="submit"
            disabled={disabled}
            className="flex h-[64px] w-full items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[18px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0 sm:text-[20px]"
          >
            {emailLoading ? "Oluşturuluyor..." : "Hesap Oluştur"}
          </button>
        </form>

        <p className="mt-7 text-center text-[17px] font-medium text-[#8C7BC8] [@media(max-height:820px)]:mt-5">
          Zaten hesabın var mı?{" "}
          <Link href="/login" className="whitespace-nowrap py-3 font-extrabold text-[#8B5CFF]">
            Giriş yap
          </Link>
        </p>
      </section>

      {toast ? (
        <AuthToast
          type={toast.type}
          title={toast.title}
          description={toast.description}
          durationMs={toast.type === "success" ? 5200 : 4200}
          onClose={() => setToast(null)}
        />
      ) : null}
    </main>
  );
}
