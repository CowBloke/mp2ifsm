import { NextResponse } from "next/server";
import { utilisateurCourant } from "@/lib/session";
import { cheminFreestyle, freestyleLisible } from "@/lib/freestyle/serveur";
import { servirAudio } from "@/lib/freestyle/servir";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* Lecture d'un freestyle (AAC, plages d'octets pour le lecteur audio). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await utilisateurCourant();
  if (!u) return new NextResponse("Non autorisé", { status: 401 });
  const numero = Number((await params).id);
  if (!Number.isSafeInteger(numero) || numero <= 0) return new NextResponse("Introuvable", { status: 404 });
  const f = await freestyleLisible(u, numero);
  if (!f) return new NextResponse("Introuvable", { status: 404 });
  return servirAudio(request, cheminFreestyle(f.storage_name));
}
