import Link from "next/link";
import { Eye, Lock, Mail, Sparkles } from "lucide-react";

export default function LoginPage() {
  return (
    <main className="relative grid min-h-screen overflow-hidden bg-[#f5efff] px-5 py-8 text-[#4D3D8E]">
      {/* Tam ekran login arka planı: yüklenen webp tasarım görseli. */}
      <img
        src="/assets/login-background.webp"
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      {/* Hafif beyaz perde: formun referans görseldeki yumuşak kontrastını korur. */}
      <div className="pointer-events-none absolute inset-0 bg-white/10" />

      {/* Login kartı: referans görseldeki merkezi cam panel. */}
      <section className="relative z-10 m-auto w-full max-w-[458px] rounded-[36px] border border-white/70 bg-white/45 px-8 py-10 shadow-[0_30px_90px_rgba(108,74,190,0.20)] backdrop-blur-[18px] sm:px-9 sm:py-11">
        <div className="text-center">
          {/* Marka alanı: görseldeki N işareti ve başlık düzeni. */}
          <div className="mb-5 flex items-center justify-center gap-3 text-[#8F5CFF]">
            <span className="relative inline-flex h-12 w-12 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#B58CFF] to-[#7A4CFF] text-4xl font-black leading-none text-white shadow-[0_14px_28px_rgba(130,82,255,0.30)]">
              N
              <Sparkles
                size={18}
                className="absolute -right-3 -top-2 text-[#A173FF]"
                fill="currentColor"
              />
            </span>
            <h1 className="text-[34px] font-extrabold leading-none tracking-normal text-[#8B5CFF] sm:text-[36px]">
              NoraMate AI
            </h1>
          </div>

          <h2 className="text-[25px] font-bold leading-tight text-[#40337E] sm:text-[27px]">
            Tekrar hoş geldin!
          </h2>
          <p className="mt-3 text-[17px] font-medium text-[#8C7BC8]">
            Hesabına giriş yaparak devam et.
          </p>
        </div>

        {/* Login formu: şimdilik demo giriş, buton dashboarda yönlendirir. */}
        <form className="mt-7 space-y-4">
          <label className="relative block">
            <Mail
              size={24}
              className="absolute left-6 top-1/2 -translate-y-1/2 text-[#9D78F8]"
            />
            <input
              type="email"
              placeholder="E-Posta"
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-[70px] pr-5 text-[18px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82"
            />
          </label>

          <label className="relative block">
            <Lock
              size={24}
              className="absolute left-6 top-1/2 -translate-y-1/2 text-[#9D78F8]"
            />
            <input
              type="password"
              placeholder="Şifre"
              className="h-[64px] w-full rounded-[16px] border border-[#D8C8FF] bg-white/70 pl-[70px] pr-16 text-[18px] font-semibold text-[#43367D] outline-none transition placeholder:text-[#9B8CC8] focus:border-[#9B73FF] focus:bg-white/82"
            />
            <Eye
              size={25}
              className="absolute right-6 top-1/2 -translate-y-1/2 text-[#9B8CC8]"
            />
          </label>

          <Link
            href="/dashboard/today"
            className="flex h-[64px] items-center justify-center rounded-[16px] bg-gradient-to-br from-[#B58BFF] to-[#7C4DFF] text-[20px] font-bold text-white shadow-[0_18px_36px_rgba(126,77,255,0.34)] transition hover:-translate-y-0.5 hover:shadow-[0_22px_42px_rgba(126,77,255,0.40)]"
          >
            Giriş Yap
          </Link>
        </form>

        {/* Ayırıcı: iki çizgi arasında "veya" etiketi. */}
        <div className="my-7 grid grid-cols-[1fr_auto_1fr] items-center gap-4 text-[18px] font-medium text-[#8C7BC8]">
          <span className="h-px bg-[#D9CDF8]" />
          veya
          <span className="h-px bg-[#D9CDF8]" />
        </div>

        <button className="flex h-[64px] w-full items-center justify-center gap-5 rounded-full border border-[#CDB9FF] bg-white/42 text-[18px] font-bold text-[#4E438C] transition hover:bg-white/62 hover:shadow-[0_14px_32px_rgba(108,74,190,0.12)]">
          <img
            src="/assets/icons8-google.svg"
            alt=""
            className="h-8 w-8"
          />
          Google ile Giriş Yap
        </button>

        <p className="mt-7 text-center text-[17px] font-medium text-[#8C7BC8]">
          Hesabın yok mu?{" "}
          <Link href="/login" className="font-extrabold text-[#8B5CFF]">
            Kayıt Ol
          </Link>
        </p>
      </section>
    </main>
  );
}
