import { NextResponse } from "next/server";
import { utilisateurCourant } from "@/lib/session";
import { ErreurMetier, messageFr } from "@/lib/errors";
import { lireFormulaire, verifierQuota } from "@/lib/uploads";
import { TAILLE_MAX_VOIX, codeBattle, enregistrerFreestyle } from "@/lib/freestyle/serveur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
 * Envoi d'un freestyle : la voix (WAV mono) et le décalage choisi à
 * l'écoute, plus soit le code de la battle, soit les réglages du solo
 * (thème, beat, mesures, mots). Mixé sur le Pi avant de répondre.
 */
export async function POST(request: Request) {
  const u = await utilisateurCourant();
  if (!u) return NextResponse.json({ erreur: "Session expirée" }, { status: 401 });
  try {
    const form = await lireFormulaire(request, TAILLE_MAX_VOIX);
    const fichier = form.get("voix");
    if (!(fichier instanceof File) || fichier.size === 0) throw new ErreurMetier("FICHIER_MANQUANT");
    if (fichier.size > TAILLE_MAX_VOIX) throw new ErreurMetier("FICHIER_TROP_GROS");
    const voix = Buffer.from(await fichier.arrayBuffer());
    const decalageMs = Number(form.get("decalage") ?? 0);
    if (!Number.isFinite(decalageMs)) throw new ErreurMetier("FREESTYLE_INVALIDE");
    const battle = codeBattle(String(form.get("battle") ?? ""));
    let id: number;
    if (battle) {
      id = await enregistrerFreestyle(u, { voix, decalageMs, battle }, verifierQuota);
    } else {
      let mots: unknown;
      try { mots = JSON.parse(String(form.get("mots") ?? "")); } catch { mots = null; }
      if (!Array.isArray(mots) || !mots.every((m) => typeof m === "string")) throw new ErreurMetier("FREESTYLE_INVALIDE");
      id = await enregistrerFreestyle(u, {
        voix, decalageMs, mots: mots as string[],
        theme: String(form.get("theme") ?? ""), beat: String(form.get("beat") ?? ""), mesures: Number(form.get("mesures")),
      }, verifierQuota);
    }
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    if (!(err instanceof ErreurMetier)) console.error("envoi freestyle :", err);
    return NextResponse.json({ erreur: messageFr(err) }, { status: 400 });
  }
}
