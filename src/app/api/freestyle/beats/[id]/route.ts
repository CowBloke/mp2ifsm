import { NextResponse } from "next/server";
import { utilisateurCourant } from "@/lib/session";
import { clePerso } from "@/lib/freestyle/beats";
import { beatServeur } from "@/lib/freestyle/serveur";
import { servirAudio } from "@/lib/freestyle/servir";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* Fichier d'un beat perso (AAC 35 mesures), pour tout membre connecté. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await utilisateurCourant();
  if (!u) return new NextResponse("Non autorisé", { status: 401 });
  const numero = Number((await params).id);
  if (!Number.isSafeInteger(numero) || numero <= 0) return new NextResponse("Introuvable", { status: 404 });
  const b = await beatServeur(clePerso(numero));
  if (!b) return new NextResponse("Introuvable", { status: 404 });
  return servirAudio(request, b.chemin);
}
