import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { htmlVersTexte } from "./anki";
import { appelerMbny } from "./cours-mbny";
import { query, tx } from "./db";

/*
 * Paquets de cartes venus de mbny.fr : chapitres de maths (les .apkg du
 * drive de prépa) et paquets intégrés de l'appli Révisions (physique,
 * français, info). mbny.fr les publie sur /api/mp2i/paquets ; la synchro
 * (cron, avec celle des cours) les tient à jour ici comme des paquets
 * partagés ordinaires : chacun les suit et les révise avec son propre FSRS.
 *
 *  - Une carte garde son id tant que son identifiant Révisions (anki_guid)
 *    ne change pas : la progression de chacun survit aux mises à jour.
 *  - Une carte n'est réécrite que si mbny.fr la change (origine_empreinte) :
 *    une correction faite ici par un membre reste en place jusque-là.
 *    Chaque réécriture laisse une version « Mise à jour depuis mbny.fr ».
 *  - Une carte disparue de mbny.fr est retirée (suppression douce) ; les
 *    cartes ajoutées ici à la main ne sont jamais touchées.
 *  - Un paquet disparu de mbny.fr est archivé.
 * Les paquets appartiennent au premier administrateur (créateur affiché).
 */

const Carte = z.object({
  id: z.string().min(1).max(200),
  recto: z.string().max(50_000),
  verso: z.string().max(50_000),
  html: z.boolean(),
});
const Paquet = z.object({
  cle: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  titre: z.string().trim().min(2).max(200),
  matiere: z.string().max(40).nullable().optional(),
  chapitre: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/).nullable().optional(),
  empreinte: z.string().regex(/^[a-f0-9]{64}$/),
  cartes: z.array(Carte).max(5000),
});
type PaquetMbny = z.infer<typeof Paquet>;
const Catalogue = z.object({ decks: z.array(z.unknown()).max(500) });

/** Texte d'une carte tel que le portail l'écrit (LaTeX en $…$, gras en **…**). */
export function texteCarte(source: string, html: boolean): string {
  return (html ? htmlVersTexte(source) : source.replace(/\r\n?/g, "\n").trim()).slice(0, 8000);
}

/** Adresse lisible du paquet (maths-ch7, physique-ch6, francais-platon), sinon la clé de Révisions. */
export function slugDe(cle: string): string {
  return cle.replace(/^mp2i-(\d+)$/, "maths-ch$1").replace(/^phys-(\d+)$/, "physique-ch$1")
    .replace(/^phys-/, "physique-").replace(/^fr-/, "francais-");
}

export type BilanPaquets = {
  paquets: number; crees: number; mis_a_jour: number; archives: number;
  cartes: { ajoutees: number; modifiees: number; retirees: number };
  erreurs: string[];
};

export async function synchroniserPaquetsMbny(): Promise<BilanPaquets> {
  const brut = Catalogue.parse(await (await appelerMbny("/api/mp2i/paquets", 60_000)).json());
  const bilan: BilanPaquets = {
    paquets: 0, crees: 0, mis_a_jour: 0, archives: 0, cartes: { ajoutees: 0, modifiees: 0, retirees: 0 }, erreurs: [],
  };
  const [auteur] = await query<{ id: string }>(
    `select id from app_user where role = 'admin' order by created_at, id limit 1`);
  if (!auteur) throw new Error("aucun administrateur pour porter les paquets de mbny.fr");

  const paquets: PaquetMbny[] = [];
  for (const d of brut.decks) {
    const r = Paquet.safeParse(d);
    if (r.success) paquets.push(r.data);
    else bilan.erreurs.push(`paquet ignoré : ${JSON.stringify((d as { cle?: unknown })?.cle ?? "?")}`);
  }
  bilan.paquets = paquets.length;

  for (const p of paquets) {
    try {
      const r = await tx((c) => enregistrerPaquet(c, p, auteur.id));
      if (r.cree) bilan.crees++;
      else if (r.modifie) bilan.mis_a_jour++;
      bilan.cartes.ajoutees += r.ajoutees;
      bilan.cartes.modifiees += r.modifiees;
      bilan.cartes.retirees += r.retirees;
    } catch (err) {
      bilan.erreurs.push(`${p.cle} : ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Un catalogue vide (fichier d'export absent) n'archive rien.
  if (paquets.length > 0) {
    bilan.archives = (await query(
      `update deck set archived_at = now()
        where origine is not null and archived_at is null and not (origine = any($1::text[])) returning id`,
      [paquets.map((p) => p.cle)])).length;
  }
  return bilan;
}

async function enregistrerPaquet(c: PoolClient, p: PaquetMbny, auteur: string) {
  const res = { cree: false, modifie: false, ajoutees: 0, modifiees: 0, retirees: 0 };
  const titre = p.titre.slice(0, 120).trim();
  const avant = (await c.query<{ id: number; origine_empreinte: string | null; archived_at: string | null }>(
    `select id, origine_empreinte, archived_at from deck where origine = $1 for update`, [p.cle])).rows[0];

  let deckId: number;
  if (avant && avant.origine_empreinte === p.empreinte && !avant.archived_at) {
    deckId = avant.id;
  } else {
    const matiere = p.matiere ? (await c.query<{ id: number }>(
      `select id from subject where lower(btrim(nom)) = lower(btrim($1)) order by archived_at nulls first, id limit 1`,
      [p.matiere])).rows[0]?.id ?? null : null;
    if (avant) {
      deckId = avant.id;
      await c.query(
        `update deck set titre = $2, chapitre = $2, subject_id = $3, archived_at = null, origine_empreinte = $4 where id = $1`,
        [deckId, titre, matiere, p.empreinte]);
      res.modifie = true;
    } else {
      const base = slugDe(p.cle);
      let slug = base;
      for (let n = 2; (await c.query(`select 1 from deck where slug = $1`, [slug])).rowCount; n++) {
        slug = `${base.slice(0, 54)}-mbny${n > 2 ? `-${n}` : ""}`;
      }
      deckId = (await c.query<{ id: number }>(
        `insert into deck (slug, titre, chapitre, subject_id, description, created_by, origine, origine_empreinte)
         values ($1, $2, $2, $3, $4, $5::uuid, $6, $7) returning id`,
        [slug, titre, matiere, "Paquet de l’appli Révisions (mbny.fr), mis à jour automatiquement.",
         auteur, p.cle, p.empreinte])).rows[0].id;
      res.cree = true;
    }
    Object.assign(res, await fusionnerCartes(c, deckId, p, auteur));
  }

  // Proposé dans la rubrique Cours quand le chapitre existe (il peut arriver après le paquet).
  if (p.chapitre) {
    await c.query(
      `insert into cours_paquet (chapitre_id, deck_id, position)
       select id, $2, 100 from cours_chapitre where cle = $1
       on conflict do nothing`, [p.chapitre, deckId]);
  }
  return res;
}

async function fusionnerCartes(c: PoolClient, deckId: number, p: PaquetMbny, auteur: string) {
  const existantes = new Map((await c.query<{ id: number; anki_guid: string; origine_empreinte: string | null; deleted_at: string | null }>(
    `select id, anki_guid, origine_empreinte, deleted_at from card where deck_id = $1 and anki_guid is not null`,
    [deckId])).rows.map((k) => [k.anki_guid, k]));
  const vus = new Set<string>();
  let ajoutees = 0, modifiees = 0, retirees = 0;

  for (const carte of p.cartes) {
    if (vus.has(carte.id)) continue;
    const recto = texteCarte(carte.recto, carte.html);
    const verso = texteCarte(carte.verso, carte.html) || "(vide)";
    if (!recto) continue;
    vus.add(carte.id);
    const h = createHash("sha256").update(`${recto}\x1f${verso}`).digest("hex");
    const k = existantes.get(carte.id);
    if (!k) {
      await c.query(
        `insert into card (deck_id, recto, verso, author_id, anki_guid, origine_empreinte)
         values ($1, $2, $3, $4::uuid, $5, $6)`, [deckId, recto, verso, auteur, carte.id, h]);
      ajoutees++;
    } else if (k.origine_empreinte !== h) {
      // Changée sur mbny.fr (ou retirée puis revenue) : la version de mbny.fr l'emporte.
      await c.query(
        `update card set recto = $2, verso = $3, origine_empreinte = $4, updated_at = now(),
                deleted_at = null, deleted_by = null where id = $1`, [k.id, recto, verso, h]);
      await c.query(
        `insert into card_revision (card_id, recto, verso, edited_by, motif)
         values ($1, $2, $3, $4::uuid, 'Mise à jour depuis mbny.fr')`, [k.id, recto, verso, auteur]);
      modifiees++;
    }
  }

  const absentes = [...existantes.values()]
    .filter((k) => k.origine_empreinte !== null && !k.deleted_at && !vus.has(k.anki_guid)).map((k) => k.id);
  if (absentes.length) {
    await c.query(
      `update card set deleted_at = now(), deleted_by = $2::uuid, origine_empreinte = null where id = any($1::bigint[])`,
      [absentes, auteur]);
    retirees = absentes.length;
  }
  return { ajoutees, modifiees, retirees };
}
