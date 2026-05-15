import { redirect } from "next/navigation";

// Ana rota: kullanıcıyı doğrudan login ekranına yönlendirir.
export default function HomePage() {
  redirect("/login");
}
