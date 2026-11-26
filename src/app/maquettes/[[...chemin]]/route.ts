import { readFile } from "node:fs/promises";
import path from "node:path";
import { redirect } from "next/navigation";
import { utilisateurCourant } from "@/lib/session";

export const dynamic = "force-dynamic";

/*
 * Maquettes de refonte : cinq prototypes autonomes (HTML/CSS/JS, données
 * factices) servis aux administrateurs seulement. Rien n'est lu ni écrit
 * en base à part la session ; les fichiers vivent dans /maquettes à la
 * racine du dépôt, hors de public/, pour rester privés.
 */
const POLICES = "node_modules/geist/dist/fonts";
const FICHIERS: Record<string, { chemin: string; type: string }> = {
  "": { chemin: "maquettes/index.html", type: "text/html; charset=utf-8" },
  "1": { chemin: "maquettes/1-encre.html", type: "text/html; charset=utf-8" },
  "2": { chemin: "maquettes/2-calme.html", type: "text/html; charset=utf-8" },
  "3": { chemin: "maquettes/3-mono.html", type: "text/html; charset=utf-8" },
  "4": { chemin: "maquettes/4-focus.html", type: "text/html; charset=utf-8" },
  "5": { chemin: "maquettes/5-affiche.html", type: "text/html; charset=utf-8" },
  "commun.js": { chemin: "maquettes/commun.js", type: "text/javascript; charset=utf-8" },
  "commun.css": { chemin: "maquettes/commun.css", type: "text/css; charset=utf-8" },
  "geist.woff2": { chemin: `${POLICES}/geist-sans/Geist-Variable.woff2`, type: "font/woff2" },
  "geist-mono.woff2": { chemin: `${POLICES}/geist-mono/GeistMono-Variable.woff2`, type: "font/woff2" },
};

export async function GET(_req: Request, { params }: { params: Promise<{ chemin?: string[] }> }) {
  const u = await utilisateurCourant();
  if (!u) redirect("/connexion");
  const fichier = FICHIERS[((await params).chemin ?? []).join("/")];
  if (u.role !== "admin" || !fichier) return new Response("Introuvable", { status: 404 });

  let corps: Buffer | string = await readFile(path.join(process.cwd(), fichier.chemin));
  if (fichier.chemin.endsWith("commun.js")) {
    // Le prénom affiché dans les maquettes est celui du compte connecté.
    corps = corps.toString("utf8").replace('"__NOM__"', JSON.stringify(u.display_name).replace(/</g, "\\u003c"));
  }
  return new Response(corps as BodyInit, {
    headers: {
      "Content-Type": fichier.type,
      "Cache-Control": fichier.type === "font/woff2" ? "private, max-age=86400" : "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
