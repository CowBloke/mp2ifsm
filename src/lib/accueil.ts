import "server-only";
import { queryOne } from "./db";

const horloge = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23",
});

export function salutationAccueil(instant: Date): string {
  // En français l’heure seule peut s’afficher « 10 h ». Lire la partie numérique.
  const heure = Number(horloge.formatToParts(instant).find((p) => p.type === "hour")!.value);
  return heure < 5 ? "Bonne nuit" : heure < 18 ? "Bonjour" : "Bonsoir";
}

/** Message d'accueil affiché à toute la classe ; chaîne vide = aucun. */
export async function lireMessageAccueil(): Promise<{ texte: string; updated_at: string | null; auteur: string | null }> {
  const r = await queryOne<{ texte: string; updated_at: string; auteur: string | null }>(
    `select m.texte, m.updated_at, u.display_name as auteur
       from message_accueil m left join app_user u on u.id = m.updated_by
      where m.id = 1`,
  );
  return r ?? { texte: "", updated_at: null, auteur: null };
}
