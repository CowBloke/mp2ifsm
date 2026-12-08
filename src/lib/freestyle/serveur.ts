import "server-only";
import { spawn } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { mkdir, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PoolClient } from "pg";
import { query, queryOne, tx } from "../db";
import { ErreurMetier } from "../errors";
import { RACINE } from "../stockage";
import type { Utilisateur } from "../session";
import { BEATS, beatDe, clePerso, dureeManche, dureeMesure, idPerso, type Beat } from "./beats";
import { BPM_MAX, BPM_MIN, MESURES_FICHIER, mesuresValidesBeat } from "./tempo";
import { mesuresValides, motConnu, tirerMots, type ChoixTheme } from "./mots";

/*
 * MP2I Freestyle, côté serveur : mixage de la voix sur le beat, accès aux
 * fichiers, bibliothèque et battles.
 *
 * Le navigateur envoie la voix seule (WAV mono, échantillon 0 = premier
 * temps du fichier du beat) et le décalage choisi à l'écoute. ffmpeg la
 * pose sur le beat et sort un AAC unique : c'est ce fichier qu'on écoute,
 * qu'on publie et qui compte dans le quota.
 */

export const DOSSIER_FREESTYLE = join(RACINE, "freestyle");
export const JOUEURS_MAX = 4;
/** Voix WAV 16 bits : 32 mesures à 60 bpm et 48 kHz font ~13 Mo. */
export const TAILLE_MAX_VOIX = 24 * 1024 * 1024;
export const DECALAGE_MAX_MS = 600;

export function cheminFreestyle(nom: string): string {
  if (!/^[a-f0-9]{32}$/.test(nom)) throw new Error("nom de stockage invalide");
  return join(DOSSIER_FREESTYLE, nom);
}

export const THEMES_VALIDES = new Set<ChoixTheme>(["aleatoire", "maths", "physique", "info"]);

/** Lance ffmpeg ; renvoie la fin de sa sortie d'erreur (mesures d'ebur128). */
function lancer(args: string[], delai = 180_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn("nice", ["-n", "10", "ffmpeg", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let erreurs = "";
    p.stderr.on("data", (d) => { erreurs = (erreurs + d).slice(-3000); });
    const minuteur = setTimeout(() => p.kill("SIGKILL"), delai);
    p.on("error", (e) => { clearTimeout(minuteur); reject(e); });
    p.on("close", (code) => {
      clearTimeout(minuteur);
      if (code === 0) resolve(erreurs);
      else reject(new Error(`ffmpeg a échoué (${code}) : ${erreurs.trim().split("\n").slice(-3).join(" | ")}`));
    });
  });
}

/** En-tête WAV PCM 16 bits mono : fréquence et nombre d'échantillons. */
export function lireWav(buf: Buffer): { frequence: number; echantillons: number } | null {
  if (buf.length < 44 || buf.toString("latin1", 0, 4) !== "RIFF" || buf.toString("latin1", 8, 12) !== "WAVE") return null;
  let i = 12;
  let fmt: { format: number; canaux: number; frequence: number; bits: number } | null = null;
  while (i + 8 <= buf.length) {
    const id = buf.toString("latin1", i, i + 4);
    const taille = buf.readUInt32LE(i + 4);
    if (id === "fmt ") {
      fmt = { format: buf.readUInt16LE(i + 8), canaux: buf.readUInt16LE(i + 10), frequence: buf.readUInt32LE(i + 12), bits: buf.readUInt16LE(i + 22) };
    } else if (id === "data") {
      if (!fmt || fmt.format !== 1 || fmt.canaux !== 1 || fmt.bits !== 16) return null;
      if (fmt.frequence < 8000 || fmt.frequence > 96000) return null;
      return { frequence: fmt.frequence, echantillons: Math.floor(Math.min(taille, buf.length - i - 8) / 2) };
    }
    i += 8 + taille + (taille % 2);
  }
  return null;
}

/* Un mixage à la fois : quatre joueurs d'une battle envoient en même temps. */
let fileMixage: Promise<unknown> = Promise.resolve();

function enFile<T>(f: () => Promise<T>): Promise<T> {
  const tache = fileMixage.then(f);
  fileMixage = tache.catch(() => {});
  return tache;
}

/** Un beat (du site ou perso) et son fichier sur disque. */
export type BeatServeur = { beat: Beat; chemin: string };

/**
 * Pose la voix sur le beat. `decalageMs` > 0 avance la voix (latence du
 * casque et du micro), < 0 la retarde. Renvoie le nom de stockage du AAC.
 */
export async function mixer(voix: Buffer, { beat, chemin }: BeatServeur, mesures: number, decalageMs: number): Promise<{ nom: string; dureeMs: number; taille: number }> {
  return enFile(async () => {
    await mkdir(DOSSIER_FREESTYLE, { recursive: true, mode: 0o700 });
    const brut = randomBytes(16).toString("hex");
    const nom = randomBytes(16).toString("hex");
    const temps = 60 / beat.bpm;
    // Fin : la dernière mesure, puis deux temps en fondu.
    const duree = dureeManche(beat, mesures) + temps;
    const d = Math.max(-DECALAGE_MAX_MS, Math.min(DECALAGE_MAX_MS, Math.round(decalageMs))) / 1000;
    const calage = d >= 0 ? `atrim=start=${d},asetpts=PTS-STARTPTS` : `adelay=${Math.round(-d * 1000)}:all=1`;
    await writeFile(cheminFreestyle(brut), voix, { mode: 0o600, flag: "wx" });
    try {
      await lancer([
        "-v", "error", "-y",
        "-i", chemin,
        "-i", cheminFreestyle(brut),
        "-filter_complex",
        `[0:a]atrim=0:${duree.toFixed(3)},afade=t=out:st=${(duree - 2 * temps).toFixed(3)}:d=${(2 * temps).toFixed(3)},volume=0.62[b];` +
        `[1:a]aformat=channel_layouts=mono,${calage},highpass=f=90,` +
        `acompressor=threshold=0.08:ratio=3:attack=5:release=120:makeup=2.5,aresample=44100,pan=stereo|c0=c0|c1=c0[v];` +
        `[b][v]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[m]`,
        "-map", "[m]", "-ac", "2", "-ar", "44100", "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", "-f", "mp4", cheminFreestyle(nom),
      ]);
      const taille = (await stat(cheminFreestyle(nom))).size;
      return { nom, dureeMs: Math.round(duree * 1000), taille };
    } catch (err) {
      await unlink(cheminFreestyle(nom)).catch(() => {});
      throw err;
    } finally {
      await unlink(cheminFreestyle(brut)).catch(() => {});
    }
  });
}

/** La voix couvre-t-elle (à peu près) la durée de la manche ? */
export function voixPlausible(voix: Buffer, beat: Beat, mesures: number): boolean {
  const wav = lireWav(voix);
  if (!wav) return false;
  const secondes = wav.echantillons / wav.frequence;
  return secondes >= 1 && secondes <= dureeManche(beat, mesures) + dureeMesure(beat) + 2;
}

/* --- Beats perso -------------------------------------------------------- */

/** Fichier importé ou enregistré : une chanson entière en WAV tient dedans. */
export const TAILLE_MAX_BEAT = 60 * 1024 * 1024;
export const TITRE_MAX_BEAT = 60;

/**
 * Format reconnu à la signature, imposé à ffmpeg (-f) : jamais de
 * détection automatique sur un fichier venu d'un membre (une playlist HLS
 * ou un ffconcat irait lire d'autres fichiers du Pi).
 */
export function formatAudio(buf: Buffer): string | null {
  if (buf.length < 16) return null;
  const a = (o: number, s: string) => buf.toString("latin1", o, o + s.length) === s;
  if (a(0, "RIFF") && a(8, "WAVE")) return "wav";
  if (a(0, "FORM") && (a(8, "AIFF") || a(8, "AIFC"))) return "aiff";
  if (a(0, "OggS")) return "ogg";
  if (a(0, "fLaC")) return "flac";
  if (a(4, "ftyp")) return "mov";
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return "matroska";
  if (buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) return "aac";
  if (a(0, "ID3") || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return "mp3";
  return null;
}

type LigneBeat = { id: number; titre: string; auteur: string; auteurId: string; bpm: number; storage_name: string };

const SELECT_BEAT = `
  select b.id::int as id, b.titre, u.display_name as auteur, b.auteur as "auteurId", b.bpm::float8 as bpm, b.storage_name
    from freestyle_beat b join app_user u on u.id = b.auteur`;

const versBeat = (r: LigneBeat): Beat => ({
  cle: clePerso(r.id), titre: r.titre, artiste: r.auteur, licence: "Perso", source: "", bpm: r.bpm,
  perso: { id: r.id, auteurId: r.auteurId },
});

/** Les beats perso de la classe, les plus récents d'abord. */
export async function beatsPerso(): Promise<Beat[]> {
  return (await query<LigneBeat>(`${SELECT_BEAT} order by b.created_at desc limit 200`)).map(versBeat);
}

/** Un beat du site ou perso, avec son fichier ; null s'il n'existe pas (ou plus). */
export async function beatServeur(cle: string): Promise<BeatServeur | null> {
  const site = beatDe(cle);
  if (site) return { beat: site, chemin: join(process.cwd(), "public/freestyle", `${site.cle}.m4a`) };
  const id = idPerso(cle);
  if (!id) return null;
  const r = await queryOne<LigneBeat>(`${SELECT_BEAT} where b.id = $1`, [id]);
  return r ? { beat: versBeat(r), chemin: cheminFreestyle(r.storage_name) } : null;
}

export type NouveauBeat = { fichier: Buffer; titre: string; bpm: number; debut: number; mesures: number };

export function verifierNouveauBeat(e: Omit<NouveauBeat, "fichier">): string {
  const titre = e.titre.replace(/\s+/g, " ").trim();
  if (!titre || [...titre].length > TITRE_MAX_BEAT) throw new ErreurMetier("BEAT_INVALIDE");
  if (!Number.isFinite(e.bpm) || e.bpm < BPM_MIN || e.bpm > BPM_MAX) throw new ErreurMetier("BEAT_INVALIDE");
  if (!Number.isFinite(e.debut) || e.debut < 0 || e.debut > 1800) throw new ErreurMetier("BEAT_INVALIDE");
  if (!mesuresValidesBeat(e.mesures)) throw new ErreurMetier("BEAT_INVALIDE");
  return titre;
}

/**
 * Coupe le beat au format du site : `mesures` mesures à partir de `debut`
 * (premier temps du décompte), complétées de silence si le fichier est
 * plus court, répétées jusqu'à 35 mesures, -16 LUFS, fondu sur la fin.
 */
export async function preparerBeat(e: NouveauBeat): Promise<{ nom: string; taille: number }> {
  const format = formatAudio(e.fichier);
  if (!format) throw new ErreurMetier("BEAT_INVALIDE");
  const mesure = 240 / e.bpm;
  const boucle = (e.mesures * mesure).toFixed(4);
  const total = MESURES_FICHIER * mesure;
  return enFile(async () => {
    await mkdir(DOSSIER_FREESTYLE, { recursive: true, mode: 0o700 });
    const brut = randomBytes(16).toString("hex");
    const morceau = randomBytes(16).toString("hex");
    const nom = randomBytes(16).toString("hex");
    await writeFile(cheminFreestyle(brut), e.fichier, { mode: 0o600, flag: "wx" });
    try {
      await lancer([
        "-v", "error", "-y", "-protocol_whitelist", "file", "-f", format,
        "-ss", e.debut.toFixed(4), "-i", cheminFreestyle(brut),
        "-map", "0:a:0", "-vn", "-sn", "-dn", "-t", boucle,
        "-af", `aresample=44100,apad=whole_dur=${boucle}`,
        "-ac", "2", "-c:a", "pcm_s16le", "-f", "wav", cheminFreestyle(morceau),
      ]);
      // Volume ramené à -16 LUFS comme les beats du site (mesure, puis gain fixe).
      const mesureVolume = await lancer([
        "-nostats", "-hide_banner", "-f", "wav", "-i", cheminFreestyle(morceau), "-af", "ebur128", "-f", "null", "-",
      ]);
      const integre = Number(/I:\s+(-?[\d.]+) LUFS(?![\s\S]*I:\s)/.exec(mesureVolume)?.[1]);
      const gain = Number.isFinite(integre) ? Math.max(-20, Math.min(20, -16 - integre)) : 0;
      await lancer([
        "-v", "error", "-y", "-protocol_whitelist", "file", "-stream_loop", "-1", "-f", "wav", "-i", cheminFreestyle(morceau),
        "-t", total.toFixed(4),
        "-af", `volume=${gain.toFixed(2)}dB,alimiter=limit=0.89:level=false,` +
          `afade=t=out:st=${(33.5 * mesure).toFixed(4)}:d=${(1.5 * mesure).toFixed(4)}`,
        "-ac", "2", "-ar", "44100", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-f", "mp4", cheminFreestyle(nom),
      ]);
      return { nom, taille: (await stat(cheminFreestyle(nom))).size };
    } catch (err) {
      await unlink(cheminFreestyle(nom)).catch(() => {});
      // Fichier illisible : la faute du fichier, pas du serveur.
      if (err instanceof Error && err.message.startsWith("ffmpeg a échoué")) {
        console.error("beat freestyle :", err.message);
        throw new ErreurMetier("BEAT_INVALIDE");
      }
      throw err;
    } finally {
      await unlink(cheminFreestyle(brut)).catch(() => {});
      await unlink(cheminFreestyle(morceau)).catch(() => {});
    }
  });
}

export async function creerBeat(
  u: Utilisateur, e: NouveauBeat,
  verifierQuota: (c: PoolClient, userId: string, taille: number) => Promise<void>,
): Promise<Beat> {
  const titre = verifierNouveauBeat(e);
  const bpm = Math.round(e.bpm * 100) / 100;
  const f = await preparerBeat({ ...e, bpm });
  try {
    return await tx(async (c) => {
      await verifierQuota(c, u.id, f.taille);
      const r = await c.query<{ id: number }>(
        `insert into freestyle_beat (auteur, titre, bpm, storage_name, taille) values ($1::uuid, $2, $3, $4, $5) returning id::int as id`,
        [u.id, titre, bpm, f.nom, f.taille]);
      return versBeat({ id: r.rows[0].id, titre, auteur: u.display_name, auteurId: u.id, bpm, storage_name: f.nom });
    });
  } catch (err) {
    await unlink(cheminFreestyle(f.nom)).catch(() => {});
    throw err;
  }
}

/* --- Accès ------------------------------------------------------------- */

/** Publié, à soi, ou d'une battle à laquelle on participe. */
export async function freestyleLisible(u: Utilisateur, id: number): Promise<{ storage_name: string } | null> {
  return queryOne<{ storage_name: string }>(
    `select f.storage_name from freestyle f
      where f.id = $1
        and (f.publie_at is not null or f.auteur = $2::uuid
             or exists (select 1 from freestyle_battle_joueur j
                         where j.battle_id = f.battle_id and j.user_id = $2::uuid))`,
    [id, u.id]);
}

/* --- Bibliothèque ------------------------------------------------------ */

export type LigneFreestyle = {
  id: number;
  auteur: string;
  auteurId: string;
  beat: string;
  /** Titre d'un beat perso (« Beat supprimé » s'il n'existe plus). */
  beatTitre: string | null;
  theme: string;
  mesures: number;
  mots: string[];
  dureeMs: number;
  publie: boolean;
  likes: number;
  aime: boolean;
  battle: string | null;
  date: string;
};

const SELECT_LIGNE = `
  select f.id, u.display_name as auteur, f.auteur as "auteurId", f.beat,
         case when f.beat ~ '^u[0-9]+$' then coalesce(fb.titre, 'Beat supprimé') end as "beatTitre",
         f.theme, f.mesures, f.mots,
         f.duree_ms as "dureeMs", f.publie_at is not null as publie,
         (select count(*) from freestyle_like l where l.freestyle_id = f.id)::int as likes,
         exists (select 1 from freestyle_like l where l.freestyle_id = f.id and l.user_id = $1::uuid) as aime,
         b.code as battle, coalesce(f.publie_at, f.created_at)::text as date
    from freestyle f
    join app_user u on u.id = f.auteur
    left join freestyle_battle b on b.id = f.battle_id
    left join freestyle_beat fb on 'u' || fb.id = f.beat`;

export async function bibliotheque(u: Utilisateur, tri: "recents" | "aimes"): Promise<LigneFreestyle[]> {
  return query<LigneFreestyle>(
    `${SELECT_LIGNE}
      where f.publie_at is not null
      order by ${tri === "aimes" ? "likes desc, f.publie_at desc" : "f.publie_at desc"}
      limit 100`, [u.id]);
}

export async function mesFreestyles(u: Utilisateur): Promise<LigneFreestyle[]> {
  return query<LigneFreestyle>(`${SELECT_LIGNE} where f.auteur = $1::uuid order by f.created_at desc limit 200`, [u.id]);
}

/* --- Battles ------------------------------------------------------------ */

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type EtatBattle = {
  code: string;
  hote: string;
  theme: ChoixTheme;
  beat: string;
  /** Le beat perso choisi par l'hôte (les invités ne l'ont pas forcément). */
  beatPerso: Beat | null;
  mesures: number;
  mots: string[];
  /** Instant de départ (ms epoch), null tant que l'hôte n'a pas lancé. */
  depart: number | null;
  maintenant: number;
  moi: { id: string; membre: boolean; hote: boolean };
  joueurs: {
    id: string; nom: string; pret: boolean;
    freestyle: { id: number; publie: boolean; dureeMs: number } | null;
  }[];
};

export async function creerBattle(u: Utilisateur): Promise<string> {
  const beat = BEATS[randomInt(BEATS.length)].cle;
  const mots = tirerMots("aleatoire", 16);
  for (let essai = 0; essai < 8; essai++) {
    const code = Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const r = await tx(async (c) => {
      const b = await c.query<{ id: number }>(
        `insert into freestyle_battle (code, hote, theme, beat, mesures, mots)
         values ($1, $2::uuid, 'aleatoire', $3, 16, $4) on conflict (code) do nothing returning id`,
        [code, u.id, beat, mots]);
      if (!b.rows[0]) return null;
      await c.query(`insert into freestyle_battle_joueur (battle_id, user_id) values ($1, $2::uuid)`, [b.rows[0].id, u.id]);
      return code;
    });
    if (r) return r;
  }
  throw new Error("aucun code de battle libre");
}

export const codeBattle = (brut: string) => brut.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);

export async function etatBattle(u: Utilisateur, code: string): Promise<EtatBattle> {
  const b = await queryOne<{ id: number; code: string; hote: string; theme: ChoixTheme; beat: string; mesures: number; mots: string[]; depart: Date | null }>(
    `select id, code, hote, theme, beat, mesures, mots, depart from freestyle_battle where code = $1`, [code]);
  if (!b) throw new ErreurMetier("BATTLE_INTROUVABLE");
  const joueurs = await query<{ id: string; nom: string; pret: boolean; fid: number | null; publie: boolean; duree: number | null }>(
    `select j.user_id as id, u.display_name as nom, j.pret, f.id as fid, f.publie_at is not null as publie, f.duree_ms as duree
       from freestyle_battle_joueur j
       join app_user u on u.id = j.user_id
       left join freestyle f on f.battle_id = j.battle_id and f.auteur = j.user_id
      where j.battle_id = $1
      order by j.rejoint_at`, [b.id]);
  const membre = joueurs.some((j) => j.id === u.id);
  const perso = idPerso(b.beat) ? (await beatServeur(b.beat))?.beat ?? null : null;
  return {
    code: b.code, hote: b.hote, theme: b.theme, beat: b.beat, beatPerso: perso, mesures: b.mesures,
    // Les mots restent cachés à qui n'est pas dans la battle.
    mots: membre ? b.mots : [],
    depart: b.depart ? b.depart.getTime() : null,
    maintenant: Date.now(),
    moi: { id: u.id, membre, hote: b.hote === u.id },
    joueurs: joueurs.map((j) => ({
      id: j.id, nom: j.nom, pret: j.pret,
      // Sans être de la battle, on n'entend que les freestyles publiés.
      freestyle: j.fid && (membre || j.publie) ? { id: j.fid, publie: j.publie, dureeMs: j.duree ?? 0 } : null,
    })),
  };
}

export type ActionBattle =
  | { t: "rejoindre" }
  | { t: "pret" }
  | { t: "reglages"; theme?: string; beat?: string; mesures?: number }
  | { t: "melanger" }
  | { t: "lancer" };

async function verrouiller(c: PoolClient, code: string) {
  const r = await c.query<{ id: number; hote: string; theme: ChoixTheme; mesures: number; depart: Date | null }>(
    `select id, hote, theme, mesures, depart from freestyle_battle where code = $1 for update`, [code]);
  if (!r.rows[0]) throw new ErreurMetier("BATTLE_INTROUVABLE");
  return r.rows[0];
}

/** Délai entre le « Lancer » de l'hôte et le premier temps, pour tous. */
export const DELAI_DEPART_MS = 4000;

export async function agirBattle(u: Utilisateur, code: string, a: ActionBattle): Promise<void> {
  await tx(async (c) => {
    const b = await verrouiller(c, code);
    const membre = (await c.query(`select 1 from freestyle_battle_joueur where battle_id = $1 and user_id = $2::uuid`, [b.id, u.id])).rowCount! > 0;
    switch (a.t) {
      case "rejoindre": {
        if (membre) return;
        const n = (await c.query<{ n: number }>(`select count(*)::int as n from freestyle_battle_joueur where battle_id = $1`, [b.id])).rows[0].n;
        if (n >= JOUEURS_MAX) throw new ErreurMetier("BATTLE_PLEINE");
        await c.query(`insert into freestyle_battle_joueur (battle_id, user_id) values ($1, $2::uuid)`, [b.id, u.id]);
        return;
      }
      case "pret":
        if (!membre) throw new ErreurMetier("NON_AUTORISE");
        await c.query(`update freestyle_battle_joueur set pret = true where battle_id = $1 and user_id = $2::uuid`, [b.id, u.id]);
        return;
      case "reglages":
      case "melanger":
      case "lancer": {
        if (b.hote !== u.id) throw new ErreurMetier("NON_AUTORISE");
        if (b.depart) throw new ErreurMetier("BATTLE_LANCEE");
        if (a.t === "lancer") {
          await c.query(`update freestyle_battle set depart = now() + make_interval(secs => $2) where id = $1`, [b.id, DELAI_DEPART_MS / 1000]);
          return;
        }
        let theme = b.theme, mesures = b.mesures;
        if (a.t === "reglages") {
          if (a.theme !== undefined) {
            if (!THEMES_VALIDES.has(a.theme as ChoixTheme)) throw new ErreurMetier("CHAMPS_MANQUANTS");
            theme = a.theme as ChoixTheme;
          }
          if (a.mesures !== undefined) {
            if (!mesuresValides(a.mesures)) throw new ErreurMetier("CHAMPS_MANQUANTS");
            mesures = a.mesures;
          }
          if (a.beat !== undefined) {
            if (typeof a.beat !== "string" || !(await beatServeur(a.beat))) throw new ErreurMetier("CHAMPS_MANQUANTS");
            await c.query(`update freestyle_battle set beat = $2 where id = $1`, [b.id, a.beat]);
          }
          // Le beat seul ne change pas les mots.
          if (a.theme === undefined && a.mesures === undefined) return;
        }
        await c.query(`update freestyle_battle set theme = $2, mesures = $3, mots = $4 where id = $1`,
          [b.id, theme, mesures, tirerMots(theme, mesures)]);
        return;
      }
    }
  });
}

/* --- Enregistrement ------------------------------------------------------ */

export type Envoi = {
  voix: Buffer;
  decalageMs: number;
} & ({ battle: string } | { theme: string; beat: string; mesures: number; mots: string[] });

/** Mixe puis range le freestyle ; renvoie son id. Fichier effacé si la base refuse. */
export async function enregistrerFreestyle(
  u: Utilisateur, e: Envoi,
  verifierQuota: (c: PoolClient, userId: string, taille: number) => Promise<void>,
): Promise<number> {
  let reglage: { battleId: number | null; theme: string; beat: string; mesures: number; mots: string[] };
  let beat: BeatServeur | null;
  if ("battle" in e) {
    const b = await queryOne<{ id: number; theme: string; beat: string; mesures: number; mots: string[]; depart: Date | null; membre: boolean; envoye: boolean }>(
      `select b.id, b.theme, b.beat, b.mesures, b.mots, b.depart,
              exists (select 1 from freestyle_battle_joueur j where j.battle_id = b.id and j.user_id = $2::uuid) as membre,
              exists (select 1 from freestyle f where f.battle_id = b.id and f.auteur = $2::uuid) as envoye
         from freestyle_battle b where b.code = $1`, [e.battle, u.id]);
    if (!b) throw new ErreurMetier("BATTLE_INTROUVABLE");
    if (!b.membre || !b.depart) throw new ErreurMetier("NON_AUTORISE");
    if (b.envoye) throw new ErreurMetier("BATTLE_DEJA_ENVOYE");
    reglage = { battleId: b.id, theme: b.theme, beat: b.beat, mesures: b.mesures, mots: b.mots };
    beat = await beatServeur(b.beat);
  } else {
    if (!THEMES_VALIDES.has(e.theme as ChoixTheme) || !mesuresValides(e.mesures)
        || e.mots.length !== e.mesures || !e.mots.every(motConnu)) throw new ErreurMetier("FREESTYLE_INVALIDE");
    reglage = { battleId: null, theme: e.theme, beat: e.beat, mesures: e.mesures, mots: e.mots };
    beat = await beatServeur(e.beat);
  }
  if (!beat) throw new ErreurMetier("BEAT_INTROUVABLE");
  if (!voixPlausible(e.voix, beat.beat, reglage.mesures)) throw new ErreurMetier("FREESTYLE_INVALIDE");

  const mix = await mixer(e.voix, beat, reglage.mesures, e.decalageMs);
  try {
    return await tx(async (c) => {
      await verifierQuota(c, u.id, mix.taille);
      const r = await c.query<{ id: number }>(
        `insert into freestyle (auteur, battle_id, theme, beat, mesures, mots, storage_name, duree_ms, taille)
         values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [u.id, reglage.battleId, reglage.theme, reglage.beat, reglage.mesures, reglage.mots, mix.nom, mix.dureeMs, mix.taille]);
      return r.rows[0].id;
    });
  } catch (err) {
    await unlink(cheminFreestyle(mix.nom)).catch(() => {});
    if (err instanceof Error && err.message.includes("freestyle_battle_auteur_idx")) throw new ErreurMetier("BATTLE_DEJA_ENVOYE");
    throw err;
  }
}
