import { NextResponse } from "next/server";
import { synchroniserCoursMbny } from "@/lib/cours-mbny";
import { refusJetonService } from "@/lib/jeton-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/*
 * Synchronisation de la rubrique Cours avec mbny.fr (catalogue et texte
 * des pages ; les PDF restent là-bas). Appelée par cron sur le Pi :
 *   curl -fsS -X POST -H "authorization: Bearer $CRON_TOKEN" \
 *        http://127.0.0.1:4260/api/cron/sync-cours
 */
export async function POST(request: Request) {
  const refus = refusJetonService(request, "CRON_TOKEN");
  if (refus) return refus;
  try {
    const bilan = await synchroniserCoursMbny();
    if (bilan.erreurs.length) console.error("sync-cours:", bilan.erreurs.slice(0, 20));
    return NextResponse.json(bilan);
  } catch (err) {
    console.error("sync-cours:", err);
    return NextResponse.json({ erreur: "mbny.fr injoignable ou catalogue invalide" }, { status: 502 });
  }
}

export const GET = POST;
