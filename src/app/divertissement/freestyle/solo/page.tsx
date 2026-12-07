import { redirect } from "next/navigation";
import { LienRetour } from "@/components/LienRetour";
import { Solo } from "@/components/freestyle/Solo";
import { utilisateurCourant } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Solo — MP2I Freestyle" };

export default async function PageSolo() {
  const u = await utilisateurCourant();
  if (!u) redirect("/connexion");
  return (
    <main>
      <LienRetour href="/divertissement/freestyle" label="Retour à MP2I Freestyle" />
      <header className="page-heading"><h1>Solo</h1></header>
      <Solo />
    </main>
  );
}
