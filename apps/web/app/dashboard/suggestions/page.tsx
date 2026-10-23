import { redirect } from "next/navigation";

// Seri, raporlar ve öneriler İlerleme sayfasında tek akışta (SPEC §2); eski bağlantılar oraya yönlenir.
export default function LegacyProgressRedirect() {
  redirect("/dashboard/progress");
}
