"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, Lock, Mail, MailCheck, RotateCcw, ShieldCheck } from "lucide-react";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { getSafeAuthErrorMessage } from "@/lib/supabase/auth-errors";
import { AuthToast } from "@/components/ui/AuthToast";

type FlowStep = "email" | "code" | "password";
type LoadingAction = "send" | "verify" | "resend" | "update" | null;
type ToastMessage = {
  type: "error" | "success";
  title: string;
  description: string;
};

const RESEND_COOLDOWN_SECONDS = 45;

const forgotMessages = {
  missing_email: {
    type: "error",
    title: "E-posta gerekli",
    description: "Şifre yenileme kodu göndermek için e-posta adresini yaz.",
  },
  code_sent: {
    type: "success",
    title: "Kod gönderildi",
    description: "Şifre yenileme kodunu e-posta adresine gönderdik.",
  },
  code_failed: {
    type: "error",
    title: "Kod gönderilemedi",
    description: "Kod gönderilemedi. Biraz sonra tekrar dene.",
  },
  missing_code: {
    type: "error",
    title: "Kod eksik",
    description: "E-postana gelen 6 haneli kodu gir.",
  },
  invalid_code: {
    type: "error",
    title: "Kod geçerli değil",
    description: "Kod geçersiz veya süresi dolmuş olabilir.",
  },
  code_verified: {
    type: "success",
    title: "Kod doğrulandı",
    description: "Şimdi yeni şifreni belirleyebilirsin.",
  },
  missing_password: {
    type: "error",
    title: "Şifre gerekli",
    description: "Yeni şifre ve tekrar alanını doldur.",
  },
  password_mismatch: {
    type: "error",
    title: "Şifreler eşleşmiyor",
    description: "İki şifre alanı aynı olmalı.",
  },
  weak_password: {
    type: "error",
    title: "Şifre çok kısa",
    description: "Yeni şifre en az 6 karakter olmalı.",
  },
  update_failed: {
    type: "error",
    title: "Şifre güncellenemedi",
    description: "Bir sorun oluştu. Lütfen tekrar dene.",
  },
  update_success: {
    type: "success",
    title: "Şifre güncellendi",
    description: "Yeni şifrenle giriş yapabilirsin.",
  },
} satisfies Record<string, ToastMessage>;

function normalizeCode(value: string) {
  return value.replace(/\D/g, "").slice(0, 6);
}

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<FlowStep>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loadingAction, setLoadingAction] = useState<LoadingAction>(null);
  const [cooldown, setCooldown] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const cleanEmail = useMemo(() => email.trim(), [email]);
  const isBusy = loadingAction !== null;
  const canResend = Boolean(cleanEmail) && cooldown === 0 && loadingAction !== "resend";

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setCooldown((current) => Math.max(0, current - 1));
    }, 1000);

    return () => window.clearTimeout(timeout);
  }, [cooldown]);

  async function sendRecoveryCode(action: Extract<LoadingAction, "send" | "resend">) {
    if (!cleanEmail) {
      setToast(forgotMessages.missing_email);
      return;
    }

    if (action === "resend" && !canResend) {
      return;
    }

    setLoadingAction(action);
    setToast(null);

    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);

    setLoadingAction(null);

    if (error) {
      console.error("[forgot-password] recovery_code_failed", error);
      setToast({
        ...forgotMessages.code_failed,
        description: getSafeAuthErrorMessage(error),
      });
      return;
    }

    setCode("");
    setStep("code");
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setToast(forgotMessages.code_sent);
  }

  async function handleEmailSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await sendRecoveryCode("send");
  }

  async function handleCodeSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!cleanEmail) {
      setToast(forgotMessages.missing_email);
      setStep("email");
      return;
    }

    if (code.length !== 6) {
      setToast(forgotMessages.missing_code);
      return;
    }

    setLoadingAction("verify");
    setToast(null);

    const supabase = createClient();
    const { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: code,
      type: "recovery",
    });

    setLoadingAction(null);

    if (error || !data.session) {
      setToast(forgotMessages.invalid_code);
      return;
    }

    setStep("password");
    setToast(forgotMessages.code_verified);
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!password || !confirmPassword) {
      setToast(forgotMessages.missing_password);
      return;
    }

    if (password !== confirmPassword) {
      setToast(forgotMessages.password_mismatch);
      return;
    }

    if (password.length < 6) {
      setToast(forgotMessages.weak_password);
      return;
    }

    setLoadingAction("update");
    setToast(null);

    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      console.error("[forgot-password] update_failed", error);
      setLoadingAction(null);
      setToast({
        ...forgotMessages.update_failed,
        description: getSafeAuthErrorMessage(error),
      });
      return;
    }

    await supabase.auth.signOut();
    setLoadingAction(null);
    setToast(forgotMessages.update_success);
    window.setTimeout(() => {
      router.replace("/login");
    }, 900);
  }

  const copy = {
    email: {
      title: "Şifreni yenile",
      body: "E-posta adresine 6 haneli şifre yenileme kodu göndereceğiz.",
    },
    code: {
      title: "Kodu gir",
      body: "E-postana gelen 6 haneli kodu gir. Kod doğrulanınca yeni şifreni belirleyebilirsin.",
    },
    password: {
      title: "Yeni şifre belirle",
      body: "Kod doğrulandı. Hesabın için yeni şifreni yaz.",
    },
  }[step];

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
          <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-full bg-white/70 text-[#7C4DFF] shadow-[0_16px_38px_rgba(126,77,255,0.18)]">
            {step === "password" ? <Lock size={31} /> : <ShieldCheck size={31} />}
          </div>
          <h2 className="text-[25px] font-bold leading-tight text-[#40337E] sm:text-[27px]">
            {copy.title}
          </h2>
          <p className="mt-3 text-[16px] font-medium leading-relaxed text-[#8C7BC8] max-sm:text-balance">
            {copy.body}
          </p>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-2 text-center text-[12px] font-extrabold text-[#9B8CC8]">
          {["E-posta", "Kod", "Şifre"].map((label, index) => {
            const activeIndex = step === "email" ? 0 : step === "code" ? 1 : 2;
            return (
              <span
                key={label}
                className={
                  index <= activeIndex
                    ? "rounded-full bg-[#EEE6FF] px-3 py-2 text-[#7C4DFF]"
                    : "rounded-full bg-white/45 px-3 py-2"
                }
              >
                {label}
              </span>
            );
          })}
        </div>

        {step === "email" ? (
          <form className="mt-7 space-y-4 [@media(max-height:820px)]:mt-5" onSubmit={handleEmailSubmit}>
            <label className="relative block">
              <Mail
                size={24}
                className="absolute left-5 top-1/2 -translate-y-1/2 text-[#9D78F8] sm:left-6"
              />
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                type="email"
                autoComplete="email"
                placeholder="E-Posta"
                className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-5 text-base font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 sm:pl-[70px] sm:text-[18px]"
              />
            </label>

            <button
              type="submit"
              disabled={isBusy}
              className="flex h-[64px] w-full items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[18px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0 sm:text-[20px]"
            >
              {loadingAction === "send" ? "Gönderiliyor..." : "Doğrulama kodunu gönder"}
            </button>
          </form>
        ) : null}

        {step === "code" ? (
          <div className="mt-7 space-y-4 [@media(max-height:820px)]:mt-5">
            <div className="rounded-[16px] border border-[#D8C8FF] bg-white/55 px-5 py-3 text-center text-[14px] font-bold text-[#6F5BA8] [overflow-wrap:anywhere]">
              {cleanEmail}
            </div>

            <form className="space-y-4" onSubmit={handleCodeSubmit}>
              <label className="relative block">
                <MailCheck
                  size={24}
                  className="absolute left-5 top-1/2 -translate-y-1/2 text-[#9D78F8] sm:left-6"
                />
                <input
                  value={code}
                  onChange={(event) => setCode(normalizeCode(event.target.value))}
                  onPaste={(event) => {
                    event.preventDefault();
                    setCode(normalizeCode(event.clipboardData.getData("text")));
                  }}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="6 haneli kod"
                  className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-5 text-center text-[24px] font-extrabold tracking-[0.28em] text-[#43367D] outline-none transition placeholder:text-left placeholder:text-[17px] placeholder:font-semibold placeholder:tracking-normal placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 sm:pl-[70px]"
                />
              </label>

              <button
                type="submit"
                disabled={isBusy}
                className="flex h-[60px] w-full items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[18px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
              >
                {loadingAction === "verify" ? "Doğrulanıyor..." : "Kodu doğrula"}
              </button>
            </form>

            <button
              type="button"
              onClick={() => sendRecoveryCode("resend")}
              disabled={!canResend || isBusy}
              className="flex h-[50px] w-full items-center justify-center gap-2 rounded-[16px] border border-[#D8C8FF] bg-white/55 text-[15px] font-extrabold text-[#7C4DFF] transition hover:bg-white/75 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RotateCcw size={17} />
              {loadingAction === "resend"
                ? "Gönderiliyor..."
                : cooldown > 0
                  ? `Yeni kod için ${cooldown}s`
                  : "Yeni kod gönder"}
            </button>
          </div>
        ) : null}

        {step === "password" ? (
          <form className="mt-7 space-y-4 [@media(max-height:820px)]:mt-5" onSubmit={handlePasswordSubmit}>
            <label className="relative block">
              <Lock
                size={24}
                className="absolute left-5 top-1/2 -translate-y-1/2 text-[#9D78F8] sm:left-6"
              />
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Yeni Şifre"
                className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-14 text-base font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 sm:pl-[70px] sm:pr-16 sm:text-[18px]"
              />
              <button
                type="button"
                aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((current) => !current)}
                className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[#9B8CC8] transition hover:bg-white/60 hover:text-[#7C4DFF] sm:right-3"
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
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Yeni Şifre Tekrar"
                className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-14 text-base font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 sm:pl-[70px] sm:pr-16 sm:text-[18px]"
              />
              <button
                type="button"
                aria-label={showConfirmPassword ? "Şifre tekrarını gizle" : "Şifre tekrarını göster"}
                aria-pressed={showConfirmPassword}
                onClick={() => setShowConfirmPassword((current) => !current)}
                className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[#9B8CC8] transition hover:bg-white/60 hover:text-[#7C4DFF] sm:right-3"
              >
                {showConfirmPassword ? <EyeOff size={25} /> : <Eye size={25} />}
              </button>
            </label>

            <button
              type="submit"
              disabled={isBusy}
              className="flex h-[64px] w-full items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[18px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0 sm:text-[20px]"
            >
              {loadingAction === "update" ? "Güncelleniyor..." : "Şifreyi güncelle"}
            </button>
          </form>
        ) : null}

        <p className="mt-7 text-center text-[16px] font-medium text-[#8C7BC8] [@media(max-height:820px)]:mt-5">
          Şifreni hatırladın mı?{" "}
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
          durationMs={toast.type === "success" ? 2600 : 4600}
          onClose={() => setToast(null)}
        />
      ) : null}
    </main>
  );
}
