"use client";

import { versWav, type Prise } from "./moteur";

/** Envoie la voix ; le serveur la mixe sur le beat et renvoie l'id du freestyle. */
export async function envoyerPrise(prise: Prise, decalageMs: number,
  cible: { battle: string } | { theme: string; beat: string; mesures: number; mots: string[] }): Promise<number> {
  const f = new FormData();
  f.set("voix", versWav(prise), "voix.wav");
  f.set("decalage", String(Math.round(decalageMs)));
  if ("battle" in cible) f.set("battle", cible.battle);
  else {
    f.set("theme", cible.theme);
    f.set("beat", cible.beat);
    f.set("mesures", String(cible.mesures));
    f.set("mots", JSON.stringify(cible.mots));
  }
  const r = await fetch("/api/freestyle", { method: "POST", body: f });
  const d = await r.json().catch(() => ({ erreur: "Envoi impossible" }));
  if (!r.ok) throw new Error(d.erreur ?? "Envoi impossible");
  return d.id as number;
}
