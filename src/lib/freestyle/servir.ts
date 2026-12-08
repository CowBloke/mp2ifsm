import "server-only";
import { NextResponse } from "next/server";
import { Readable } from "node:stream";
import { open } from "node:fs/promises";

/** Sert un AAC avec les plages d'octets (Safari les exige pour <audio>). */
export async function servirAudio(request: Request, chemin: string): Promise<NextResponse> {
  let fichier;
  try {
    fichier = await open(chemin, "r");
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
      // Le droit d'écoute change (publication retirée, suppression) : pas de cache partagé.
      "cache-control": "private, no-cache",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; frame-ancestors 'self'",
    },
  });
}
