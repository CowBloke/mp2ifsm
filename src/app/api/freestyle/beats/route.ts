import { NextResponse } from "next/server";
import { utilisateurCourant } from "@/lib/session";
import { ErreurMetier, messageFr } from "@/lib/errors";
import { lireFormulaire, verifierQuota } from "@/lib/uploads";
import { TAILLE_MAX_BEAT, beatsPerso, creerBeat } from "@/lib/freestyle/serveur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Les beats perso de la classe. */
export async function GET() {
  const u = await utilisateurCourant();
  if (!u) return NextResponse.json({ erreur: "Session expirée" }, { status: 401 });
  return NextResponse.json(await beatsPerso(), { headers: { "cache-control": "private, no-store" } });
}

/*
 * Nouveau beat perso : le son d'origine (importé ou enregistré), son
 * titre, le tempo et le premier temps choisis après la détection, et le
 * nombre de mesures à garder (35, ou une boucle 2ⁿ répétée).
 */
export async function POST(request: Request) {
  const u = await utilisateurCourant();
  if (!u) return NextResponse.json({ erreur: "Session expirée" }, { status: 401 });
  try {
    const form = await lireFormulaire(request, TAILLE_MAX_BEAT);
    const fichier = form.get("son");
    if (!(fichier instanceof File) || fichier.size === 0) throw new ErreurMetier("FICHIER_MANQUANT");
    if (fichier.size > TAILLE_MAX_BEAT) throw new ErreurMetier("FICHIER_TROP_GROS");
    const beat = await creerBeat(u, {
      fichier: Buffer.from(await fichier.arrayBuffer()),
      titre: String(form.get("titre") ?? ""),
      bpm: Number(form.get("bpm")),
      debut: Number(form.get("debut")),
      mesures: Number(form.get("mesures")),
    }, verifierQuota);
    return NextResponse.json(beat);
  } catch (err) {
    if (!(err instanceof ErreurMetier)) console.error("beat freestyle :", err);
    return NextResponse.json({ erreur: messageFr(err) }, { status: 400 });
  }
}
