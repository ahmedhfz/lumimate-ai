"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, MailCheck, RotateCcw, ShieldCheck } from "lucide-react";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { AuthToast } from "@/components/ui/AuthToast";

type ToastMessage = {
  type: "error" | "success";
  title: string;
  description: string;
};

const RESEND_COOLDOWN_SECONDS = 45;

const verifyMessages = {
  missing_email: {
    type: "error",
    title: "E-posta gerekli",
    description: "Doğrulama kodu için e-posta adresini yaz.",
  },
  missing_code: {
    type: "error",
    title: "Kod eksik",
    description: "E-postana gelen 6 haneli doğrulama kodunu gir.",
  },
  invalid_code: {
    type: "error",
    title: "Kod geçerli değil",
    description: "Kod geçersiz veya süresi dolmuş olabilir.",
  },
  verified: {
    type: "success",
    title: "E-posta doğrulandı",
    description: "Dashboard hazırlanıyor.",
  },
  resend_sent: {
    type: "success",
    title: "Yeni kod gönderildi",
    description: "Gelen kutunu kontrol et. Kod birkaç dakika içinde ulaşabilir.",
  },
  resend_failed: {
    type: "error",
    title: "Kod gönderilemedi",
    description: "Kod gönderilemedi. Biraz sonra tekrar dene.",
  },
} satisfies Record<string, ToastMessage>;

function normalizeCode(value: string) {
  return value.replace(/\D/g, "").slice(0, 6);
}

export function VerifyEmailClient({ initialEmail }: { initialEmail: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const cleanEmail = useMemo(() => email.trim(), [email]);
  const canResend = Boolean(cleanEmail) && cooldown === 0 && !resending;

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setCooldown((current) => Math.max(0, current - 1));
    }, 1000);

    return () => window.clearTimeout(timeout);
  }, [cooldown]);

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!cleanEmail) {
      setToast(verifyMessages.missing_email);
      return;
    }

    if (code.length !== 6) {
      setToast(verifyMessages.missing_code);
      return;
    }

    setVerifying(true);
    setToast(null);

    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: code,
      type: "signup",
    });

    setVerifying(false);

    if (error) {
      setToast(verifyMessages.invalid_code);
      return;
    }

    setToast(verifyMessages.verified);
    window.setTimeout(() => {
      router.replace("/dashboard/today");
      router.refresh();
    }, 450);
  }

  async function handleResend() {
    if (!cleanEmail) {
      setToast(verifyMessages.missing_email);
      return;
    }

    if (!canResend) {
      return;
    }

    setResending(true);
    setToast(null);

    const supabase = createClient();
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: cleanEmail,
    });

    setResending(false);

    if (error) {
      setToast(verifyMessages.resend_failed);
      return;
    }

    setCooldown(RESEND_COOLDOWN_SECONDS);
    setToast(verifyMessages.resend_sent);
  }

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
            <ShieldCheck size={31} />
          </div>
          <h2 className="text-[25px] font-bold leading-tight text-[#40337E] sm:text-[27px]">
            E-postanı doğrula
          </h2>
          <p className="mt-3 text-[16px] font-medium leading-relaxed text-[#8C7BC8] max-sm:text-balance">
            6 haneli doğrulama kodunu e-posta adresine gönderdik.
          </p>
        </div>

        <form className="mt-7 space-y-4 [@media(max-height:820px)]:mt-5" onSubmit={handleVerify}>
          <label className="relative block">
            <Mail
              size={24}
              className="absolute left-5 top-1/2 -translate-y-1/2 text-[#9D78F8] sm:left-6"
            />
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="E-Posta"
              className="h-[60px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-14 pr-5 text-[17px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 sm:pl-[70px]"
            />
          </label>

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
            disabled={verifying}
            className="flex h-[60px] w-full items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[18px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
          >
            {verifying ? "Doğrulanıyor..." : "Kodu doğrula"}
          </button>
        </form>

        <button
          type="button"
          onClick={handleResend}
          disabled={!canResend}
          className="mt-4 flex h-[50px] w-full items-center justify-center gap-2 rounded-[16px] border border-[#D8C8FF] bg-white/55 text-[15px] font-extrabold text-[#7C4DFF] transition hover:bg-white/75 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RotateCcw size={17} />
          {resending
            ? "Gönderiliyor..."
            : cooldown > 0
              ? `Yeni kod için ${cooldown}s`
              : "Yeni kod gönder"}
        </button>

        <p className="mt-7 text-center text-[16px] font-medium text-[#8C7BC8] [@media(max-height:820px)]:mt-5">
          Hesabın doğrulandı mı?{" "}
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
