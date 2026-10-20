import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    redirect("/dashboard/today");
  }

  return (
    <main className="min-h-screen bg-bg px-5 py-6 text-ink">
      <section className="mx-auto flex min-h-[calc(100vh-48px)] w-full max-w-5xl flex-col justify-center gap-8">
        <div className="max-w-2xl">
          <p lang="en" className="text-sm font-bold uppercase tracking-[0.16em] text-primary">LumiMate AI</p>
          <h1 className="mt-4 text-[42px] font-semibold leading-tight sm:text-[56px] [@media(max-height:500px)]:text-[40px]">
            Gununu tek kucuk adima indiren gorev arkadasi.
          </h1>
          <p className="mt-5 max-w-xl text-base font-medium leading-7 text-muted">
            Once kisa bir tercih akisiyle LumiMate AI&apos;ı ayarla. Hesap olusturduktan sonra tercihler
            DB&apos;ye kaydedilir ve Today ekraninda devam edersin.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            href="/onboarding"
            className="inline-flex h-12 items-center justify-center rounded-button bg-primary-soft px-5 text-sm font-semibold text-white shadow-button transition hover:shadow-[0_16px_28px_rgba(109,74,255,0.28)]"
          >
            Onboarding&apos;e basla
          </Link>
          <Link
            href="/login"
            className="inline-flex h-12 items-center justify-center rounded-button border border-border bg-[var(--surface-card)] px-5 text-sm font-semibold text-ink transition hover:border-primary/30 hover:text-primary hover:shadow-soft"
          >
            Giris yap
          </Link>
        </div>
      </section>
    </main>
  );
}
