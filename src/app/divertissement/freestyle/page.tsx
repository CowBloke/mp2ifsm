import Link from "next/link";
import { redirect } from "next/navigation";
import { LienRetour } from "@/components/LienRetour";
import { Jouer } from "@/components/freestyle/Jouer";
import { Liste } from "@/components/freestyle/Liste";
import { bibliotheque, mesFreestyles } from "@/lib/freestyle/serveur";
import { utilisateurCourant } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "MP2I Freestyle — MP2I/FSM" };

/*
 * MP2I Freestyle : solo ou battle sur une instrumentale, un mot imposé
 * par mesure. Dessous, la bibliothèque de la classe (publiés) et ses
 * propres freestyles (privés tant qu'ils ne sont pas publiés).
 */
export default async function PageFreestyle({ searchParams }: {
  searchParams: Promise<{ onglet?: string; tri?: string }>;
}) {
  const u = await utilisateurCourant();
  if (!u) redirect("/connexion");
  const { onglet, tri } = await searchParams;
  const moi = onglet === "moi";
  const ordre = tri === "aimes" ? "aimes" : "recents";
  const lignes = moi ? await mesFreestyles(u) : await bibliotheque(u, ordre);
  const base = "/divertissement/freestyle";

  return (
    <main>
      <LienRetour href="/divertissement" label="Retour au divertissement" />
      <header className="page-heading">
        <h1>MP2I Freestyle</h1>
      </header>
      <div className="page-stack">
        <Jouer />
        <section>
          <nav className="fs-onglets" aria-label="Freestyles">
            <Link href={base} className="puce" aria-current={!moi ? "page" : undefined}>Bibliothèque</Link>
            <Link href={`${base}?onglet=moi`} className="puce" aria-current={moi ? "page" : undefined}>Mes freestyles</Link>
            {!moi && (
              <span className="fs-tri">
                <Link href={base} className="lien-discret" aria-current={ordre === "recents" ? "true" : undefined}>Récents</Link>
                <Link href={`${base}?tri=aimes`} className="lien-discret" aria-current={ordre === "aimes" ? "true" : undefined}>Les plus aimés</Link>
              </span>
            )}
          </nav>
          <Liste lignes={lignes} moi={moi} />
        </section>
      </div>
    </main>
  );
}
