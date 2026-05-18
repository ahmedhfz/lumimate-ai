"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { AuthToast } from "@/components/ui/AuthToast";

type ToastMessage = {
  type: "error" | "success";
  title: string;
  description: string;
};

const forgotMessages = {
  missing_email: {
    type: "error",
    title: "E-posta gerekli",
    description: "Şifre yenileme bağlantısı göndermek için e-posta adresini yaz.",
  },
  sent: {
    type: "success",
    title: "E-posta gönderildi",
    description: "Gelen kutundaki bağlantıyı açınca yeni şifre belirleyebilirsin.",
  },
  failed: {
    type: "error",
    title: "Gönderilemedi",
    description: "Bir sorun oluştu. Biraz sonra tekrar dene.",
  },
} satisfies Record<string, ToastMessage>;

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    if (!toast) {
      return;
    }

    const timeout = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") || "").trim();

    if (!email) {
      setToast(forgotMessages.missing_email);
      return;
    }

    setLoading(true);
    setToast(null);

    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });

    setLoading(false);

    if (error) {
      setToast({
        ...forgotMessages.failed,
        description: error.message || forgotMessages.failed.description,
      });
      return;
    }

    setToast(forgotMessages.sent);
    router.push(`/verify-email?mode=recovery&email=${encodeURIComponent(email)}`);
  }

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
          <h2 className="text-[25px] font-bold leading-tight text-[#40337E] sm:text-[27px]">
            Şifreni yenile
          </h2>
          <p className="mt-3 text-[16px] font-medium leading-relaxed text-[#8C7BC8]">
            Önce e-posta adresini doğrulayacağız. Sonra yeni şifreni belirleyebilirsin.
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
              placeholder="E-Posta"
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-[70px] pr-5 text-[18px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="flex h-[64px] w-full items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[20px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
          >
            {loading ? "Gönderiliyor..." : "Doğrulama e-postası gönder"}
          </button>
        </form>

        <p className="mt-7 text-center text-[16px] font-medium text-[#8C7BC8]">
          Şifreni hatırladın mı?{" "}
          <Link href="/login" className="font-extrabold text-[#8B5CFF]">
            Giriş yap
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
