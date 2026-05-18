import { VerifyEmailClient } from "./VerifyEmailClient";

type VerifyMode = "signup" | "recovery";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; mode?: string }>;
}) {
  const params = await searchParams;
  const mode: VerifyMode = params.mode === "recovery" ? "recovery" : "signup";

  return (
    <VerifyEmailClient
      initialEmail={params.email || ""}
      mode={mode}
    />
  );
}
