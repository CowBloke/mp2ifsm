import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, stat, statfs, unlink, utimes } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { query, tx } from "./db";
import { DOSSIER_COURS, TAILLE_MAX_COURS } from "./cours";
import { RACINE, supprimerDuDisque } from "./stockage";

/*
 * PDF de la rubrique Cours hébergés par mbny.fr (corrigés, DM, cours de
 * maths et de physique). mbny.fr reste la source : on y range les PDF, son
 * indexeur en extrait le texte, et il publie le catalogue sur /api/mp2i/*
 * (jeton MBNY_API_TOKEN, machine à machine).
 *
 *  - synchroniserCoursMbny (cron, toutes les 10 min) recopie le catalogue
 *    et le texte des pages : la recherche reste en base, ici.
 *  - fichierMbny relaie le PDF à un membre connecté, en passant par un
 *    cache sur le disque du Pi (nom = sha256, éviction du moins récemment
 *    ouvert) : une panne de mbny.fr ne prive pas la classe des PDF déjà lus.
 */

const URL_MBNY = (process.env.MBNY_API_URL ?? "https://mbny.fr").replace(/\/+$/, "");
export const DOSSIER_CACHE = join(RACINE, "cours-cache");
const QUOTA_CACHE = Number(process.env.QUOTA_CACHE_COURS ?? 2 * 1024 ** 3);
/** Espace disque laissé libre quoi qu'il arrive (comme pour les dépôts). */
const MARGE_DISQUE = 5 * 1024 ** 3;

function jeton(): string | null {
  return process.env.MBNY_API_TOKEN || null;
}

export async function appelerMbny(chemin: string, delai: number): Promise<Response> {
  const t = jeton();
  if (!t) throw new Error("MBNY_API_TOKEN non configuré");
  const res = await fetch(URL_MBNY + chemin, {
    headers: { authorization: `Bearer ${t}` },
    signal: AbortSignal.timeout(delai),
    redirect: "error",
  });
  if (!res.ok) throw new Error(`mbny.fr ${chemin.split("?")[0]} : HTTP ${res.status}`);
  return res;
}

// MARK: Synchronisation du catalogue

const Chapitre = z.object({
  cle: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  matiere: z.string().max(40).nullable().optional(),
  numero: z.number().int().min(0).max(999).nullable(),
  titre: z.string().trim().min(1).max(160),
});
const Document = z.object({
  chemin: z.string().min(1).max(500),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  taille: z.number().int().positive().max(TAILLE_MAX_COURS),
  pages: z.number().int().min(0).max(2000),
  chapitre: Chapitre,
  cle: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/),
  genre: z.enum(["cours", "correction", "dm", "td", "autre"]),
  titre: z.string().trim().min(1).max(160),
  position: z.number().int().min(0).max(1_000_000),
});
type DocumentMbny = z.infer<typeof Document>;
const Catalogue = z.object({ documents: z.array(z.unknown()).max(20_000) });
const Pages = z.object({ sha256: z.string(), pages: z.array(z.string()).max(2000) });

export type BilanSynchro = {
  documents: number; ajoutes: number; modifies: number; retires: number; ignores: number; erreurs: string[];
};

let enCours: Promise<BilanSynchro> | null = null;

/** Une seule synchronisation à la fois dans le processus ; un second appel attend la première. */
export function synchroniserCoursMbny(): Promise<BilanSynchro> {
  enCours ??= synchroniser().finally(() => { enCours = null; });
  return enCours;
}

async function synchroniser(): Promise<BilanSynchro> {
  const brut = Catalogue.parse(await (await appelerMbny("/api/mp2i/catalogue", 30_000)).json());
  const bilan: BilanSynchro = { documents: 0, ajoutes: 0, modifies: 0, retires: 0, ignores: 0, erreurs: [] };
  const docs: DocumentMbny[] = [];
  for (const d of brut.documents) {
    const r = Document.safeParse(d);
    if (r.success) docs.push(r.data);
    else bilan.ignores++;
  }
  bilan.documents = docs.length;

  const matieres = new Map((await query<{ id: number; nom: string }>(
    `select distinct on (lower(nom)) id, nom from subject order by lower(nom), archived_at nulls first, id`,
  )).map((m) => [m.nom.toLowerCase(), m.id]));
  const chapitres = new Map<string, number>();
  const vus = new Set<string>();

  for (const doc of docs) {
    vus.add(doc.chemin);
    try {
      let chapitre = chapitres.get(doc.chapitre.cle);
      if (chapitre === undefined) {
        chapitre = await chapitreSynchronise(doc.chapitre, matieres.get(doc.chapitre.matiere?.toLowerCase() ?? "") ?? null);
        chapitres.set(doc.chapitre.cle, chapitre);
      }
      const r = await enregistrer(doc, chapitre);
      if (r === "ajoute") bilan.ajoutes++;
      else if (r === "modifie") bilan.modifies++;
    } catch (err) {
      bilan.erreurs.push(`${doc.chemin} : ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Un catalogue vide (index absent, dossier démonté) ne doit pas vider la rubrique.
  if (docs.length > 0) {
    const retires = await query<{ id: number }>(
      `delete from cours_fichier where origine is not null and not (origine = any($1::text[])) returning id`, [[...vus]]);
    bilan.retires = retires.length;
    await query(
      `delete from cours_chapitre c where c.synchronise
          and not exists (select 1 from cours_fichier f where f.chapitre_id = c.id)
          and not exists (select 1 from cours_paquet p where p.chapitre_id = c.id)`);
  }
  return bilan;
}

/**
 * Chapitre (section) d'un document. Créé et tenu à jour par la synchronisation ;
 * un chapitre de même clé publié à la main (COURS_TOKEN) reçoit les fichiers
 * mais garde son titre, sa matière et son résumé.
 */
async function chapitreSynchronise(c: z.infer<typeof Chapitre>, subject: number | null): Promise<number> {
  const [r] = await query<{ id: number }>(
    `insert into cours_chapitre (cle, subject_id, numero, titre, position, synchronise)
     values ($1, $2, $3::smallint, $4, coalesce($3::smallint, 1000), true)
     on conflict (cle) do update set subject_id = excluded.subject_id, numero = excluded.numero,
       titre = excluded.titre, position = excluded.position, updated_at = now()
       where cours_chapitre.synchronise
         and (cours_chapitre.subject_id, cours_chapitre.numero, cours_chapitre.titre, cours_chapitre.position)
             is distinct from (excluded.subject_id, excluded.numero, excluded.titre, excluded.position)
     returning id`,
    [c.cle, subject, c.numero, c.titre]);
  if (r) return r.id;
  const [e] = await query<{ id: number }>(`select id from cours_chapitre where cle = $1`, [c.cle]);
  return e.id;
}

type Ligne = { id: number; h: string; chapitre_id: number; cle: string; genre: string; titre: string; taille: number; position: number };

async function enregistrer(doc: DocumentMbny, chapitre: number): Promise<"ajoute" | "modifie" | "inchange"> {
  const [avant] = await query<Ligne>(
    `select id, encode(sha256, 'hex') as h, chapitre_id, cle, genre, titre, taille, position
       from cours_fichier where origine = $1`, [doc.chemin]);
  const memeContenu = avant?.h === doc.sha256;
  if (memeContenu && avant.chapitre_id === chapitre && avant.cle === doc.cle && avant.genre === doc.genre
      && avant.titre === doc.titre && avant.position === doc.position) return "inchange";

  // Texte des pages seulement quand le PDF a changé (c'est le gros du transfert).
  let textes: string[] | null = null;
  if (!memeContenu) {
    const p = Pages.parse(await (await appelerMbny(`/api/mp2i/pages?p=${encodeURIComponent(doc.chemin)}`, 30_000)).json());
    if (p.sha256 !== doc.sha256) throw new Error("le PDF a changé pendant la synchronisation");
    textes = p.pages.map((t) => t.slice(0, 100_000));
  }

  const remplaces = await tx(async (c) => {
    // La place (chapitre, clé) appartient au document de mbny.fr : un PDF publié
    // à la main sous la même clé (ancien envoi du même cours) lui cède la place.
    const r = await c.query<{ storage_name: string | null }>(
      `delete from cours_fichier where chapitre_id = $1 and cle = $2 and origine is distinct from $3
       returning storage_name`, [chapitre, doc.cle, doc.chemin]);
    const valeurs = [chapitre, doc.cle, doc.genre, doc.titre, doc.taille, Buffer.from(doc.sha256, "hex"), doc.position];
    let id: number;
    if (avant) {
      id = avant.id;
      await c.query(
        `update cours_fichier set chapitre_id = $1, cle = $2, genre = $3, titre = $4, taille = $5, sha256 = $6,
           position = $7, updated_at = now() ${textes ? ", pages = $9" : ""}
         where id = $8`, textes ? [...valeurs, id, textes.length] : [...valeurs, id]);
    } else {
      id = (await c.query<{ id: number }>(
        `insert into cours_fichier (chapitre_id, cle, genre, titre, taille, sha256, position, origine, pages)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [...valeurs, doc.chemin, textes?.length ?? 0])).rows[0].id;
    }
    if (textes) {
      await c.query(`delete from cours_page where fichier_id = $1`, [id]);
      if (textes.length) {
        await c.query(
          `insert into cours_page (fichier_id, numero, texte)
           select $1, n, t from unnest($2::text[]) with ordinality as x(t, n)`, [id, textes]);
      }
    }
    return r.rows.flatMap((x) => x.storage_name ?? []);
  });
  for (const s of remplaces) await supprimerDuDisque(DOSSIER_COURS, s).catch(console.error);
  return avant ? "modifie" : "ajoute";
}

// MARK: Relais des PDF (cache sur le disque du Pi)

export class MbnyIndisponible extends Error {}

const telechargements = new Map<string, Promise<string>>();

/**
 * Chemin local d'un PDF de mbny.fr : depuis le cache, sinon téléchargé
 * (vérifié par son sha256) puis mis en cache. Lève MbnyIndisponible si
 * mbny.fr ne répond pas et que le PDF n'est pas en cache.
 */
export async function fichierMbny(origine: string, sha256: string): Promise<string> {
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error("empreinte invalide");
  const chemin = join(DOSSIER_CACHE, `${sha256}.pdf`);
  try {
    const maintenant = new Date();
    await utimes(chemin, maintenant, maintenant); // marque « récemment ouvert » pour l'éviction
    return chemin;
  } catch { /* pas en cache */ }
  let p = telechargements.get(sha256);
  if (!p) {
    p = telecharger(origine, sha256, chemin).finally(() => telechargements.delete(sha256));
    telechargements.set(sha256, p);
  }
  return p;
}

async function telecharger(origine: string, sha256: string, chemin: string): Promise<string> {
  await mkdir(DOSSIER_CACHE, { recursive: true, mode: 0o700 });
  const disque = await statfs(DOSSIER_CACHE);
  if (disque.bavail * disque.bsize < TAILLE_MAX_COURS + MARGE_DISQUE) await evincer(0);

  let res: Response;
  try {
    res = await appelerMbny(`/api/mp2i/fichier?p=${encodeURIComponent(origine)}`, 120_000);
  } catch (err) {
    throw new MbnyIndisponible(err instanceof Error ? err.message : String(err));
  }
  if (!res.body) throw new MbnyIndisponible("réponse vide");
  const temp = join(DOSSIER_CACHE, `${sha256}.${randomBytes(6).toString("hex")}.part`);
  const h = createHash("sha256");
  let octets = 0;
  try {
    await pipeline(
      Readable.fromWeb(res.body as never),
      new Transform({
        transform(bloc: Buffer, _enc, suite) {
          octets += bloc.length;
          if (octets > TAILLE_MAX_COURS) return suite(new Error("PDF trop gros"));
          h.update(bloc);
          suite(null, bloc);
        },
      }),
      createWriteStream(temp, { mode: 0o600 }),
    );
  } catch (err) {
    await unlink(temp).catch(() => {});
    throw new MbnyIndisponible(err instanceof Error ? err.message : String(err));
  }
  const recu = h.digest("hex");
  if (recu !== sha256) {
    // Le PDF a été modifié sur mbny.fr depuis la dernière synchronisation : on sert
    // la nouvelle version, rangée sous sa vraie empreinte (la synchro suivra).
    const vrai = join(DOSSIER_CACHE, `${recu}.pdf`);
    await rename(temp, vrai);
    await evincer(QUOTA_CACHE).catch(console.error);
    return vrai;
  }
  await rename(temp, chemin);
  await evincer(QUOTA_CACHE).catch(console.error);
  return chemin;
}

/** Retire les PDF les moins récemment ouverts jusqu'à passer sous `plafond` octets. */
async function evincer(plafond: number): Promise<void> {
  const noms = (await readdir(DOSSIER_CACHE)).filter((n) => /^[a-f0-9]{64}\.pdf$/.test(n));
  const fichiers = (await Promise.all(noms.map(async (n) => {
    const s = await stat(join(DOSSIER_CACHE, n)).catch(() => null);
    return s ? { n, taille: s.size, vu: s.mtimeMs } : null;
  }))).filter((f) => f !== null).sort((a, b) => a.vu - b.vu);
  let total = fichiers.reduce((s, f) => s + f.taille, 0);
  for (const f of fichiers) {
    if (total <= plafond) break;
    await unlink(join(DOSSIER_CACHE, f.n)).catch(() => {});
    total -= f.taille;
  }
}
