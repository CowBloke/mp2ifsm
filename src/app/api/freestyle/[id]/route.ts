import { NextResponse } from "next/server";
import { Readable } from "node:stream";
import { open } from "node:fs/promises";
import { utilisateurCourant } from "@/lib/session";
import { cheminFreestyle, freestyleLisible } from "@/lib/freestyle/serveur";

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

  let fichier;
  try {
    fichier = await open(cheminFreestyle(f.storage_name), "r");
  } catch {
    return new NextResponse("Fichier absent", { status: 410 });
  }
  const taille = (await fichier.stat()).size;
  let debut = 0, fin = taille - 1;
  const range = request.headers.get("range");
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m && (m[1] || m[2])) {
      if (m[1]) { debut = Number(m[1]); fin = m[2] ? Math.min(fin, Number(m[2])) : fin; }
      else debut = Math.max(0, taille - Number(m[2]));
    }
    if (!m || (!m[1] && !m[2]) || debut > fin || debut >= taille) {
      await fichier.close();
      return new NextResponse(null, { status: 416, headers: { "content-range": `bytes */${taille}` } });
    }
  }
  const flux = Readable.toWeb(fichier.createReadStream({ start: debut, end: fin })) as ReadableStream;
  return new NextResponse(flux, {
    status: range ? 206 : 200,
    headers: {
      "content-type": "audio/mp4",
      "content-length": String(fin - debut + 1),
      "accept-ranges": "bytes",
      ...(range ? { "content-range": `bytes ${debut}-${fin}/${taille}` } : {}),
      // Le droit d'écoute change (publication retirée) : pas de cache partagé.
      "cache-control": "private, no-cache",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; frame-ancestors 'self'",
    },
  });
}
