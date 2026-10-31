import type { Metadata } from "next";
import { VerifyEmailClient } from "./VerifyEmailClient";

export const metadata: Metadata = { title: "E-posta doğrulama" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string | string[]; sent?: string | string[] }>;
}) {
  const params = await searchParams;
  // Aynı parametre birden çok kez gelirse (?email=a&email=b) dizi olur; yalnız tek değer kabul edilir.
  const email = typeof params.email === "string" ? params.email : "";

  // sent=1: kayıttan yeni gelindi, kod az önce gönderildi (yeniden gönderme bekleme süresiyle başlar).
  return <VerifyEmailClient initialEmail={email} codeJustSent={params.sent === "1"} />;
}
