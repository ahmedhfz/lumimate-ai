"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { Eye, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { assets } from "@/lib/assets";
import { createClient } from "@/lib/supabase/client";
import { AuthToast } from "@/components/ui/AuthToast";

type ToastMessage = {
  type: "error" | "success";
  title: string;
  description: string;
};

const resetMessages = {
  missing_fields: {
    type: "error",
    title: "Şifre gerekli",
    description: "Yeni şifre ve tekrar alanını doldur.",
  },
  mismatch: {
    type: "error",
    title: "Şifreler eşleşmiyor",
    description: "İki şifre alanı aynı olmalı.",
  },
  no_session: {
    type: "error",
    title: "Bağlantı geçerli değil",
    description: "Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş olabilir.",
  },
  weak_password: {
    type: "error",
    title: "Şifre çok kısa",
    description: "Yeni şifre en az 6 karakter olmalı.",
  },
  failed: {
    type: "error",
    title: "Şifre güncellenemedi",
    description: "Bir sorun oluştu. Biraz sonra tekrar dene.",
  },
  success: {
    type: "success",
    title: "Şifre güncellendi",
    description: "Yeni şifrenle giriş yapabilirsin.",
  },
} satisfies Record<string, ToastMessage>;

export default function ResetPasswordPage() {
  const router = useRouter();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    const code = new URLSearchParams(window.location.search).get("code");

    async function prepareRecoverySession() {
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);

        if (error) {
          if (!active) {
            return;
          }

          setReady(false);
          setToast(resetMessages.no_session);
          return;
        }
      }

      const { data } = await supabase.auth.getSession();

      if (!active) {
        return;
      }

      setReady(Boolean(data.session));

      if (!data.session) {
        setToast(resetMessages.no_session);
      }
    }

    prepareRecoverySession();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }

    const timeout = window.setTimeout(() => setToast(null), toast.type === "success" ? 2600 : 4600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") || "");
    const confirmPassword = String(formData.get("confirm_password") || "");

    if (!password || !confirmPassword) {
      setToast(resetMessages.missing_fields);
      return;
    }

    if (password !== confirmPassword) {
      setToast(resetMessages.mismatch);
      return;
    }

    if (password.length < 6) {
      setToast(resetMessages.weak_password);
      return;
    }

    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);

    if (error) {
      setToast({
        ...resetMessages.failed,
        description: error.message || resetMessages.failed.description,
      });
      return;
    }

    await supabase.auth.signOut();
    setToast(resetMessages.success);
    window.setTimeout(() => {
      router.replace("/login");
      router.refresh();
    }, 1000);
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
              alt="LumiMate"
              className="h-20 w-auto max-w-[300px] object-contain"
            />
          </div>
          <h2 className="text-[25px] font-bold leading-tight text-[#40337E] sm:text-[27px]">
            Yeni şifre belirle
          </h2>
          <p className="mt-3 text-[16px] font-medium leading-relaxed text-[#8C7BC8]">
            Sıfırlama bağlantısı geçerliyse yeni şifreni yaz.
          </p>
        </div>

        <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
          <label className="relative block">
            <Lock
              size={24}
              className="absolute left-6 top-1/2 -translate-y-1/2 text-[#9D78F8]"
            />
            <input
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Yeni Şifre"
              disabled={!ready}
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-[70px] pr-16 text-[18px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 disabled:opacity-60"
            />
            <button
              type="button"
              aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((current) => !current)}
              className="absolute right-5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[#9B8CC8] transition hover:bg-white/60 hover:text-[#7C4DFF]"
            >
              <Eye size={25} />
            </button>
          </label>

          <label className="relative block">
            <Lock
              size={24}
              className="absolute left-6 top-1/2 -translate-y-1/2 text-[#9D78F8]"
            />
            <input
              name="confirm_password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Yeni Şifre Tekrar"
              disabled={!ready}
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-[70px] pr-16 text-[18px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82 disabled:opacity-60"
            />
            <button
              type="button"
              aria-label={showConfirmPassword ? "Şifre tekrarını gizle" : "Şifre tekrarını göster"}
              aria-pressed={showConfirmPassword}
              onClick={() => setShowConfirmPassword((current) => !current)}
              className="absolute right-5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[#9B8CC8] transition hover:bg-white/60 hover:text-[#7C4DFF]"
            >
              <Eye size={25} />
            </button>
          </label>

          <button
            type="submit"
            disabled={!ready || loading}
            className="flex h-[64px] w-full items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[20px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)] disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
          >
            {loading ? "Güncelleniyor..." : "Şifreyi Güncelle"}
          </button>
        </form>

        <p className="mt-7 text-center text-[16px] font-medium text-[#8C7BC8]">
          Bağlantı çalışmadı mı?{" "}
          <Link href="/forgot-password" className="font-extrabold text-[#8B5CFF]">
            Yeniden gönder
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
