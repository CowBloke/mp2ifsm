import { NextResponse } from "next/server";
import { cheminCours, lireFichierCours } from "@/lib/cours";
import { MbnyIndisponible, fichierMbny } from "@/lib/cours-mbny";
import { envoyerFichier } from "@/lib/flux";
import { utilisateurCourant } from "@/lib/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PDF d'un chapitre, pour les membres (plages d'octets pour la visionneuse).
 * Un PDF hébergé par mbny.fr passe par le cache local (cours-mbny.ts).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await utilisateurCourant())) return new NextResponse("Non autorisé", { status: 401 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return new NextResponse("Introuvable", { status: 404 });
  const f = await lireFichierCours(id);
  if (!f) return new NextResponse("Introuvable", { status: 404 });
  let chemin: string;
  if (f.origine === null) {
    chemin = cheminCours(f.storage_name);
  } else {
    try {
      chemin = await fichierMbny(f.origine, f.sha256);
    } catch (err) {
      console.error(`cours ${id} (${f.origine}) :`, err);
      if (err instanceof MbnyIndisponible) {
        return new NextResponse("Le serveur des cours ne répond pas pour l’instant, réessaie dans quelques minutes.", {
          status: 503, headers: { "retry-after": "120", "content-type": "text/plain; charset=utf-8" },
        });
      }
      return new NextResponse("Erreur", { status: 500 });
    }
  }
  return envoyerFichier(request, chemin, { mime: "application/pdf", nom: `${f.titre}.pdf`, enLigne: true });
}
