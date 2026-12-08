import { notFound, redirect } from "next/navigation";
import { LienRetour } from "@/components/LienRetour";
import { Battle } from "@/components/freestyle/Battle";
import { ErreurMetier } from "@/lib/errors";
import { beatsPerso, codeBattle, etatBattle } from "@/lib/freestyle/serveur";
import { utilisateurCourant } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Battle — MP2I Freestyle" };

export default async function PageBattle({ params }: { params: Promise<{ code: string }> }) {
  const u = await utilisateurCourant();
  if (!u) redirect("/connexion");
  const code = codeBattle((await params).code);
  let etat;
  try {
    etat = await etatBattle(u, code);
  } catch (err) {
    if (err instanceof ErreurMetier) notFound();
    throw err;
  }
  return (
    <main>
      <LienRetour href="/divertissement/freestyle" label="Retour à MP2I Freestyle" />
      <header className="page-heading"><h1>Battle</h1></header>
      <Battle code={code} initial={etat} beatsPerso={await beatsPerso()} />
    </main>
  );
}
