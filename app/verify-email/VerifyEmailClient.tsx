"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { MailCheck, Send } from "lucide-react";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { AuthToast } from "@/components/ui/AuthToast";

type VerifyMode = "signup" | "recovery";
type ToastMessage = {
  type: "error" | "success";
  title: string;
  description: string;
};

const verifyMessages = {
  missing_email: {
    type: "error",
    title: "E-posta gerekli",
    description: "Doğrulama bağlantısı göndermek için e-posta adresini yaz.",
  },
  sent: {
    type: "success",
    title: "Doğrulama e-postası gönderildi",
    description: "Gelen kutunu kontrol et. Bağlantı birkaç dakika içinde ulaşabilir.",
  },
  failed: {
    type: "error",
    title: "E-posta gönderilemedi",
    description: "Biraz sonra tekrar dene.",
  },
} satisfies Record<string, ToastMessage>;

export function VerifyEmailClient({
  initialEmail,
  mode,
}: {
  initialEmail: string;
  mode: VerifyMode;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    if (!toast) {
      return;
    }

    const timeout = window.setTimeout(() => setToast(null), 4600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  async function handleResend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanEmail = email.trim();

    if (!cleanEmail) {
      setToast(verifyMessages.missing_email);
      return;
    }

    setLoading(true);
    setToast(null);

    const supabase = createClient();
    const redirectTo =
      mode === "recovery"
        ? `${window.location.origin}/auth/callback?next=/reset-password`
        : `${window.location.origin}/auth/callback?next=/dashboard/today`;

    const { error } =
      mode === "recovery"
        ? await supabase.auth.resetPasswordForEmail(cleanEmail, {
            redirectTo,
          })
        : await supabase.auth.resend({
            type: "signup",
            email: cleanEmail,
            options: {
              emailRedirectTo: redirectTo,
            },
          });

    setLoading(false);

    if (error) {
      setToast({
        ...verifyMessages.failed,
        description: error.message || verifyMessages.failed.description,
      });
      return;
    }

    setToast(verifyMessages.sent);
  }

  const copy =
    mode === "recovery"
      ? {
          title: "E-postanı doğrula",
          body: "Şifre yenileme bağlantısını gönderdik. Bağlantıyı açınca yeni şifre belirleme ekranına geçeceksin.",
          cta: "Şifre e-postasını tekrar gönder",
        }
      : {
          title: "E-postanı doğrula",
          body: "Hesabını tamamlamak için gelen kutundaki doğrulama bağlantısını aç.",
          cta: "Doğrulama e-postasını tekrar gönder",
        };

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
              alt="NoraMate AI"
              className="h-20 w-auto max-w-[300px] object-contain"
            />
          </div>
          <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-full bg-white/70 text-[#7C4DFF] shadow-[0_16px_38px_rgba(126,77,255,0.18)]">
            <MailCheck size={31} />
          </div>
          <h2 className="text-[25px] font-bold leading-tight text-[#40337E] sm:text-[27px]">
            {copy.title}
          </h2>
          <p className="mt-3 text-[16px] font-medium leading-relaxed text-[#8C7BC8]">
            {copy.body}
          </p>
        </div>

        <form className="mt-7 space-y-4" onSubmit={handleResend}>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="E-Posta"
            className="h-[60px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 px-5 text-[17px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82"
          />
          <button
            type="submit"
            disabled={loading}
            className="flex h-[60px] w-full items-center justify-center gap-2 rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[18px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
          >
            <Send size={19} />
            {loading ? "Gönderiliyor..." : copy.cta}
          </button>
        </form>

        <p className="mt-7 text-center text-[16px] font-medium text-[#8C7BC8]">
          Doğruladıktan sonra{" "}
          <Link href="/login" className="font-extrabold text-[#8B5CFF]">
            giriş yap
          </Link>
        </p>
      </section>

      {toast ? (
        <AuthToast
          type={toast.type}
          title={toast.title}
          description={toast.description}
          onClose={() => setToast(null)}
        />
      ) : null}
    </main>
  );
}
