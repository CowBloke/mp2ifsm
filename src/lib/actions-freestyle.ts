"use server";

import { revalidatePath } from "next/cache";
import { randomInt } from "node:crypto";
import { unlink } from "node:fs/promises";
import { query, queryOne, tx } from "./db";
import { ErreurMetier, messageFr } from "./errors";
import { exigerUtilisateur } from "./session";
import { BEATS, clePerso } from "./freestyle/beats";
import { cheminFreestyle } from "./freestyle/serveur";
import type { Reponse } from "./actions";

function echec(err: unknown): { ok: false; erreur: string } {
  if (!(err instanceof ErreurMetier)) console.error(err);
  return { ok: false, erreur: messageFr(err) };
}

const idValide = (id: number) => {
  if (!Number.isSafeInteger(id) || id <= 0) throw new ErreurMetier("FREESTYLE_INTROUVABLE");
  return id;
};

/** Publier dans la bibliothèque de la classe, ou retirer : l'auteur seul. */
export async function publierFreestyle(id: number, publie: boolean): Promise<Reponse> {
  try {
    const u = await exigerUtilisateur();
    const r = await queryOne(
      `update freestyle set publie_at = case when $3 then coalesce(publie_at, now()) end
        where id = $1 and auteur = $2::uuid returning id`, [idValide(id), u.id, publie]);
    if (!r) throw new ErreurMetier("FREESTYLE_INTROUVABLE");
    revalidatePath("/divertissement/freestyle", "layout");
    return { ok: true };
  } catch (err) { return echec(err); }
}

/** L'auteur ou un administrateur ; le fichier part tout de suite. */
export async function supprimerFreestyle(id: number): Promise<Reponse> {
  try {
    const u = await exigerUtilisateur();
    const r = await queryOne<{ storage_name: string }>(
      `delete from freestyle where id = $1 and (auteur = $2::uuid or $3) returning storage_name`,
      [idValide(id), u.id, u.role === "admin"]);
    if (!r) throw new ErreurMetier("FREESTYLE_INTROUVABLE");
    await unlink(cheminFreestyle(r.storage_name)).catch(() => {});
    revalidatePath("/divertissement/freestyle", "layout");
    return { ok: true };
  } catch (err) { return echec(err); }
}

export async function aimerFreestyle(id: number, aime: boolean): Promise<Reponse<{ likes: number; aime: boolean }>> {
  try {
    const u = await exigerUtilisateur();
    const f = await queryOne(`select 1 from freestyle where id = $1 and publie_at is not null`, [idValide(id)]);
    if (!f) throw new ErreurMetier("FREESTYLE_INTROUVABLE");
    if (aime) await query(`insert into freestyle_like (user_id, freestyle_id) values ($1::uuid, $2) on conflict do nothing`, [u.id, id]);
    else await query(`delete from freestyle_like where user_id = $1::uuid and freestyle_id = $2`, [u.id, id]);
    const n = await queryOne<{ n: number }>(`select count(*)::int as n from freestyle_like where freestyle_id = $1`, [id]);
    return { ok: true, data: { likes: n?.n ?? 0, aime } };
  } catch (err) { return echec(err); }
}

/**
 * Beat perso : l'auteur ou un administrateur. Les freestyles déjà mixés
 * gardent leur son ; une battle pas encore lancée repasse sur un beat du site.
 */
export async function supprimerBeat(id: number): Promise<Reponse> {
  try {
    const u = await exigerUtilisateur();
    if (!Number.isSafeInteger(id) || id <= 0) throw new ErreurMetier("BEAT_INTROUVABLE");
    const r = await tx(async (c) => {
      const d = await c.query<{ storage_name: string }>(
        `delete from freestyle_beat where id = $1 and (auteur = $2::uuid or $3) returning storage_name`,
        [id, u.id, u.role === "admin"]);
      if (!d.rows[0]) throw new ErreurMetier("BEAT_INTROUVABLE");
      await c.query(`update freestyle_battle set beat = $2 where beat = $1 and depart is null`,
        [clePerso(id), BEATS[randomInt(BEATS.length)].cle]);
      return d.rows[0];
    });
    await unlink(cheminFreestyle(r.storage_name)).catch(() => {});
    revalidatePath("/divertissement/freestyle", "layout");
    return { ok: true };
  } catch (err) { return echec(err); }
}
