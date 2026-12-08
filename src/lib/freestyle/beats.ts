/*
 * MP2I Freestyle : les instrumentales (public/freestyle/<cle>.m4a).
 *
 * Toutes viennent de Wikimedia Commons sous licence libre (voir
 * scripts/preparer-beats.sh : source, découpe et réglage de chaque fichier).
 * Chaque fichier commence exactement sur le premier temps de la mesure de
 * décompte, juste avant l'entrée de la batterie : le temps n tombe à
 * n × 60 / bpm secondes. Il dure 35 mesures (décompte, 32 mesures, puis
 * deux mesures de fin en fondu).
 */

export type Beat = {
  cle: string;
  titre: string;
  artiste: string;
  licence: string;
  source: string;
  bpm: number;
  /** Beat importé ou enregistré par un membre (clé « u<id> »). */
  perso?: { id: number; auteurId: string };
};

export const BEATS: Beat[] = [
  { cle: "gangsta", titre: "Friendly Evil Gangsta Synth Hip Hop", artiste: "Mesostic", licence: "CC0", bpm: 80,
    source: "https://commons.wikimedia.org/wiki/File:Friendly_Evil_Gangsta_Synth_Hip_Hop.ogg" },
  { cle: "cookup1", titre: "Beat Cook Up 1", artiste: "JBlanked ft. Bastardboy Production", licence: "CC BY 4.0", bpm: 84,
    source: "https://commons.wikimedia.org/wiki/File:JBlanked_-_02_-_Beat_Cook_Up_1_ft_Bastardboy_Production.ogg" },
  { cle: "cookup3", titre: "Beat Cook Up 3", artiste: "JBlanked", licence: "CC BY 4.0", bpm: 84,
    source: "https://commons.wikimedia.org/wiki/File:JBlanked_-_03_-_Beat_Cook_Up_3.ogg" },
  { cle: "cookup4", titre: "Beat Cook Up 4", artiste: "JBlanked", licence: "CC BY 4.0", bpm: 85,
    source: "https://commons.wikimedia.org/wiki/File:JBlanked_-_08_-_Beat_Cook_Up_4.ogg" },
  { cle: "cookup5", titre: "Beat Cook Up 5", artiste: "JBlanked", licence: "CC BY 4.0", bpm: 80,
    source: "https://commons.wikimedia.org/wiki/File:JBlanked_-_05_-_Beat_Cook_Up_5.ogg" },
  { cle: "piano", titre: "Simple Piano On Hip Hop Beat", artiste: "Antti Luode", licence: "CC BY 3.0", bpm: 93,
    source: "https://commons.wikimedia.org/wiki/File:Simple_Piano_On_Hip_Hop_Beat_(Antti_Luode).mp3" },
  { cle: "hophip", titre: "Hop Hip Beat", artiste: "Antti Luode", licence: "CC BY 3.0", bpm: 86,
    source: "https://commons.wikimedia.org/wiki/File:Hop_Hip_Beat_(Antti_Luode).mp3" },
  { cle: "calm", titre: "Calm", artiste: "Soulker", licence: "CC BY-SA 3.0", bpm: 60,
    source: "https://commons.wikimedia.org/wiki/File:Soulker_-_Calm_(Cloud_Rap_Instrumental).opus" },
  { cle: "clouds", titre: "Clouds", artiste: "Soulker", licence: "CC BY-SA 3.0", bpm: 63,
    source: "https://commons.wikimedia.org/wiki/File:Soulker_-_Clouds_(Cloud_Rap_Instrumental).opus" },
  { cle: "memories", titre: "Memories", artiste: "Soulker", licence: "CC BY-SA 3.0", bpm: 70,
    source: "https://commons.wikimedia.org/wiki/File:Soulker_-_Memories_(Cloud_Rap_Instrumental_Xavier_Wulf_Type_Beat).opus" },
];

/** Beat du site (pas un beat perso, qui vit en base). */
export function beatDe(cle: string): Beat | null {
  return BEATS.find((b) => b.cle === cle) ?? null;
}

/*
 * Beats perso : importés ou enregistrés par un membre, tempo et premier
 * temps détectés dans le navigateur (tempo.ts), puis coupés par le serveur
 * au même format que les autres (35 mesures depuis le premier temps du
 * décompte). Clé « u<id> », fichier servi par /api/freestyle/beats/<id>.
 */
export const clePerso = (id: number) => `u${id}`;

export function idPerso(cle: string): number | null {
  const m = /^u([1-9][0-9]{0,15})$/.exec(cle);
  const id = m ? Number(m[1]) : NaN;
  return Number.isSafeInteger(id) ? id : null;
}

/** Un beat du site ou l'un des beats perso connus. */
export function trouverBeat(cle: string, perso: Beat[] = []): Beat | null {
  return beatDe(cle) ?? perso.find((b) => b.cle === cle) ?? null;
}

export const urlBeat = (cle: string) => {
  const id = idPerso(cle);
  return id ? `/api/freestyle/beats/${id}` : `/freestyle/${cle}.m4a`;
};

/** Durée d'une mesure (4 temps), en secondes. */
export const dureeMesure = (b: Beat) => 240 / b.bpm;

/**
 * Durée de l'enregistrement : la mesure de décompte, les N mesures, puis un
 * temps pour finir la dernière phrase.
 */
export const dureeManche = (b: Beat, mesures: number) => (mesures + 1) * dureeMesure(b) + 60 / b.bpm;
