import { NextResponse } from "next/server";
import { synchroniserCoursMbny } from "@/lib/cours-mbny";
import { refusJetonService } from "@/lib/jeton-service";
import { synchroniserPaquetsMbny } from "@/lib/paquets-mbny";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/*
 * Synchronisation avec mbny.fr : rubrique Cours (catalogue et texte des
 * pages ; les PDF restent là-bas), puis paquets de cartes (maths, physique,
 * français, info), proposés dans les chapitres. Appelée par cron sur le Pi :
 *   curl -fsS -X POST -H "authorization: Bearer $CRON_TOKEN" \
 *        http://127.0.0.1:4260/api/cron/sync-cours
 */
export async function POST(request: Request) {
  const refus = refusJetonService(request, "CRON_TOKEN");
  if (refus) return refus;
  // Cours d'abord (les paquets se rattachent à ses chapitres) ; l'échec de l'un n'empêche pas l'autre.
  const [cours] = await Promise.allSettled([synchroniserCoursMbny()]);
  const [paquets] = await Promise.allSettled([synchroniserPaquetsMbny()]);
  const bilan = (r: PromiseSettledResult<{ erreurs: string[] }>, nom: string) => {
    if (r.status === "rejected") { console.error(`sync-cours (${nom}):`, r.reason); return { erreur: "mbny.fr injoignable ou catalogue invalide" }; }
    if (r.value.erreurs.length) console.error(`sync-cours (${nom}):`, r.value.erreurs.slice(0, 20));
    return r.value;
  };
  const corps = { cours: bilan(cours, "cours"), paquets: bilan(paquets, "paquets") };
  return NextResponse.json(corps, { status: cours.status === "rejected" && paquets.status === "rejected" ? 502 : 200 });
}

export const GET = POST;
