/*
 * MP2I Freestyle : tempo et grille d'une instrumentale importée ou
 * enregistrée, calculés dans le navigateur (aucune dépendance, pas de DOM).
 *
 *  1. Enveloppe d'attaques : flux spectral (log-magnitude, demi-onde) par
 *     trames de 10 ms, plus le même flux limité au grave (< 160 Hz, la
 *     grosse caisse) ; spectre grossier en 24 bandes à côté.
 *  2. Tempo : autocorrélation de l'enveloppe, peigne sur les multiples de
 *     la période, pondérée par un a priori centré sur 90 bpm (le hip-hop
 *     vit entre 70 et 100 ; 140 se lit souvent en demi-temps à 70).
 *  3. Affinage : tempo au 1/20 de bpm et phase au 1/4 de trame, en
 *     maximisant l'attaque moyenne sous une grille fixe sur tout le
 *     morceau (un beat produit ne dérive pas).
 *  4. Premier temps : parmi les 4 temps de la mesure, celui où le son
 *     change le plus (accord, boucle, entrée d'un instrument).
 *  5. Entrée : la première mesure où le grave arrive vraiment.
 */

export type Analyse = {
  bpm: number;
  /** Instant (s) d'un premier temps de mesure ; la grille est premierTemps + k·240/bpm. */
  premierTemps: number;
  /** Première mesure (s, sur la grille) où la batterie est là. */
  entree: number;
  /** 0–1 : netteté du pic de tempo (sous 0,3, mieux vaut vérifier à l'oreille). */
  confiance: number;
};

export const BPM_MIN = 50;
export const BPM_MAX = 200;
/** On n'analyse que le début : 2 min 30 suffisent et la mémoire reste raisonnable. */
const ANALYSE_MAX_S = 150;

type Enveloppes = {
  fps: number;
  /** Retard (s) entre le début d'une trame et l'attaque qu'elle détecte (demi-fenêtre). */
  retard: number;
  attaque: Float32Array; grave: Float32Array;
  /** Spectre grossier : BANDES valeurs log par trame, pour la nouveauté harmonique. */
  bandes: Float32Array;
};

const BANDES = 24;

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    const wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2;
        const tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti;
        re[p] += tr; im[p] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export function enveloppes(son: Float32Array, frequence: number): Enveloppes {
  const hop = Math.max(1, Math.round(frequence / 100));
  const fps = frequence / hop;
  let taille = 256;
  while (taille < frequence * 0.046) taille <<= 1;
  const longueur = Math.min(son.length, Math.floor(ANALYSE_MAX_S * frequence));
  const trames = Math.max(0, Math.floor((longueur - taille) / hop) + 1);
  const fenetre = new Float64Array(taille).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / taille));
  const bins = taille / 2;
  const hz = frequence / taille;
  const kGrave = Math.max(2, Math.round(160 / hz));
  const kMax = Math.min(bins, Math.round(11000 / hz));
  const attaque = new Float32Array(trames), grave = new Float32Array(trames);
  const bandes = new Float32Array(trames * BANDES);
  // Bandes log de 60 Hz à 8 kHz.
  const bandeDe = new Int16Array(bins).map((_, k) => {
    const f = k * hz;
    if (f < 60 || f >= 8000) return -1;
    return Math.min(BANDES - 1, Math.floor((Math.log(f / 60) / Math.log(8000 / 60)) * BANDES));
  });
  const re = new Float64Array(taille), im = new Float64Array(taille);
  let avant = new Float64Array(bins), mag = new Float64Array(bins);
  for (let t = 0; t < trames; t++) {
    const o = t * hop;
    for (let i = 0; i < taille; i++) { re[i] = son[o + i] * fenetre[i]; im[i] = 0; }
    fft(re, im);
    let a = 0, g = 0;
    for (let k = 1; k < kMax; k++) {
      mag[k] = Math.log1p(1000 * Math.hypot(re[k], im[k]) / taille);
      if (bandeDe[k] >= 0) bandes[t * BANDES + bandeDe[k]] += mag[k];
      const d = mag[k] - avant[k];
      if (d > 0 && t > 0) {
        a += d;
        if (k < kGrave) g += d;
      }
    }
    attaque[t] = a; grave[t] = g;
    [avant, mag] = [mag, avant];
  }
  return { fps, retard: taille / 2 / frequence, attaque: detendre(attaque, fps), grave: detendre(grave, fps), bandes };
}

/** Retire la moyenne locale (±0,4 s), garde le positif, normalise. */
function detendre(x: Float32Array, fps: number): Float32Array {
  const r = Math.max(1, Math.round(0.4 * fps));
  const cumul = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) cumul[i + 1] = cumul[i] + x[i];
  const y = new Float32Array(x.length);
  let max = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.max(0, i - r), b = Math.min(x.length, i + r + 1);
    y[i] = Math.max(0, x[i] - (cumul[b] - cumul[a]) / (b - a));
    if (y[i] > max) max = y[i];
  }
  if (max > 0) for (let i = 0; i < y.length; i++) y[i] /= max;
  // Lissage léger : une attaque reste visible à ±1 trame de la grille.
  const z = new Float32Array(y.length);
  for (let i = 0; i < y.length; i++) z[i] = 0.5 * y[i] + 0.25 * ((y[i - 1] ?? 0) + (y[i + 1] ?? 0));
  return z;
}

function lire(x: Float32Array, p: number): number {
  const i = Math.floor(p);
  if (i < 0 || i + 1 >= x.length) return i >= 0 && i < x.length ? x[i] : 0;
  const f = p - i;
  return x[i] * (1 - f) + x[i + 1] * f;
}

/** Moyenne de x sous la grille phase + k·periode (k ≥ 0). */
function sousGrille(x: Float32Array, periode: number, phase: number, pas = 1, decalage = 0): number {
  let s = 0, n = 0;
  for (let p = phase + decalage * periode; p < x.length - 1; p += pas * periode) { s += lire(x, p); n++; }
  return n ? s / n : 0;
}

const prior = (bpm: number) => Math.exp(-0.5 * (Math.log2(bpm / 90) / 0.75) ** 2);

/** Tempo seul, à partir d'une enveloppe d'attaques. */
export function tempoGrossier(attaque: Float32Array, fps: number): { bpm: number; confiance: number } {
  const n = attaque.length;
  const lagMax = Math.min(n - 1, Math.ceil((60 * fps) / BPM_MIN) * 4);
  const ac = new Float64Array(lagMax + 2);
  for (let l = 0; l <= lagMax; l++) {
    let s = 0;
    for (let i = 0; i + l < n; i++) s += attaque[i] * attaque[i + l];
    ac[l] = s / (n - l);
  }
  const acAt = (l: number) => {
    if (l >= lagMax) return 0;
    const i = Math.floor(l), f = l - i;
    return ac[i] * (1 - f) + ac[i + 1] * f;
  };
  let meilleur = 90, max = -Infinity;
  const scores: number[] = [];
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const l = (60 * fps) / bpm;
    // Peigne : la période, ses multiples (mesure) et la croche.
    const s = (acAt(l) + 0.5 * acAt(2 * l) + 0.35 * acAt(4 * l) + 0.25 * acAt(l / 2)) * prior(bpm);
    scores.push(s);
    if (s > max) { max = s; meilleur = bpm; }
  }
  const tries = [...scores].sort((a, b) => a - b);
  const mediane = tries[Math.floor(tries.length / 2)];
  const confiance = max > 0 ? Math.max(0, Math.min(1, (max - mediane) / max)) : 0;
  return { bpm: meilleur, confiance };
}

/** Tempo et phase (en trames, depuis le début) affinés autour de `bpm`. */
export function affiner(attaque: Float32Array, fps: number, bpm: number): { bpm: number; phase: number } {
  let best = { bpm, phase: 0, s: -Infinity };
  const essai = (b: number, phases: Iterable<number>) => {
    const periode = (60 * fps) / b;
    for (const ph of phases) {
      const s = sousGrille(attaque, periode, ph);
      if (s > best.s) best = { bpm: b, phase: ph, s };
    }
  };
  const balayage = (periode: number, pas: number) => {
    const r: number[] = [];
    for (let ph = 0; ph < periode; ph += pas) r.push(ph);
    return r;
  };
  // Grossier : ±3 % par 0,25 bpm, phase par trame ; puis fin autour du
  // meilleur (la phase se compte au début : un tempo un peu faux la décale).
  for (let b = bpm * 0.97; b <= bpm * 1.03; b += 0.25) essai(b, balayage((60 * fps) / b, 1));
  const b0 = best.bpm, p0 = best.phase;
  for (let b = b0 - 0.3; b <= b0 + 0.3; b += 0.05) {
    const periode = (60 * fps) / b;
    const autour: number[] = [];
    for (let ph = p0 - 8; ph <= p0 + 8; ph += 0.25) autour.push(((ph % periode) + periode) % periode);
    essai(b, autour);
  }
  return { bpm: Math.round(best.bpm * 100) / 100, phase: best.phase };
}

export function analyser(son: Float32Array, frequence: number): Analyse {
  const env = enveloppes(son, frequence);
  const { fps, attaque, grave } = env;
  if (attaque.length < fps * 2) return { bpm: 90, premierTemps: 0, entree: 0, confiance: 0 };
  const g = tempoGrossier(attaque, fps);
  // La grille se cale sur les attaques, grosse caisse comptée double : en
  // demi-temps, elle tombe sur la grosse caisse plutôt que sur la claire.
  const calage = attaque.map((v, i) => v + grave[i]);
  const { bpm, phase } = affiner(calage, fps, g.bpm);
  const temps = (60 * fps) / bpm;

  // Premier temps : là où le son change (accord, boucle, entrée d'un
  // instrument). Nouveauté du spectre moyen d'un temps au précédent, et
  // d'une demi-mesure à la précédente ; la batterie, la même à chaque
  // temps, s'y annule.
  const nb = Math.floor((attaque.length - phase) / temps);
  const vecteurs: Float64Array[] = [];
  for (let i = 0; i < nb; i++) {
    const v = new Float64Array(BANDES);
    const a = Math.round(phase + i * temps), z = Math.min(attaque.length, Math.round(phase + (i + 1) * temps));
    for (let f = a; f < z; f++) for (let k = 0; k < BANDES; k++) v[k] += env.bandes[f * BANDES + k];
    for (let k = 0; k < BANDES; k++) v[k] /= Math.max(1, z - a);
    vecteurs.push(v);
  }
  const ecart = (i: number, l: number) => {
    let d = 0;
    for (let k = 0; k < BANDES; k++) {
      let x = 0;
      for (let m = 0; m < l; m++) x += vecteurs[i + m][k] - vecteurs[i - 1 - m][k];
      d += Math.abs(x) / l;
    }
    return d;
  };
  const parTemps = [0, 0, 0, 0], parDemi = [0, 0, 0, 0], n1 = [0, 0, 0, 0], n2 = [0, 0, 0, 0];
  for (let i = 1; i < nb; i++) { parTemps[i % 4] += ecart(i, 1); n1[i % 4]++; }
  for (let i = 2; i + 1 < nb; i++) { parDemi[i % 4] += ecart(i, 2); n2[i % 4]++; }
  const norme = (x: number[], n: number[]) => {
    const m = x.map((v, j) => v / Math.max(1, n[j]));
    const moy = m.reduce((a, b) => a + b, 0) / 4 || 1;
    return m.map((v) => v / moy);
  };
  const s1 = norme(parTemps, n1), s2 = norme(parDemi, n2);
  let premier = 0;
  for (let j = 1; j < 4; j++) if (s1[j] + s2[j] > s1[premier] + s2[premier]) premier = j;
  const mesure = 4 * temps;
  let debut = phase + premier * temps;
  while (debut - mesure >= -env.retard * fps) debut -= mesure;

  // Entrée : première mesure dont le grave atteint 40 % de la médiane.
  const energies: number[] = [];
  for (let p = debut; p + mesure <= grave.length; p += mesure) {
    let s = 0;
    for (let i = Math.floor(p); i < p + mesure; i++) s += grave[i] + 0.5 * attaque[i];
    energies.push(s);
  }
  const tries = [...energies].sort((a, b) => a - b);
  const seuil = 0.4 * (tries[Math.floor(tries.length / 2)] ?? 0);
  const k = Math.max(0, energies.findIndex((e) => e >= seuil));

  return {
    bpm,
    premierTemps: debut / fps + env.retard,
    entree: (debut + k * mesure) / fps + env.retard,
    confiance: g.confiance,
  };
}

/* --- Découpe ----------------------------------------------------------- */

/** Mesures du fichier final : décompte, 32 mesures, deux de fin (cf. beats.ts). */
export const MESURES_FICHIER = 35;
export const BOUCLES = [1, 2, 4, 8, 16, 32] as const;

/**
 * Combien de mesures prendre à partir de `debut` : tout (35) si le morceau
 * est assez long, sinon la plus grande boucle 2ⁿ qui tient, répétée.
 * 0 : pas même une mesure.
 */
export function mesuresDisponibles(dureeS: number, debut: number, bpm: number): number {
  const mesure = 240 / bpm;
  const n = Math.floor((dureeS - debut + 0.02) / mesure);
  if (n >= MESURES_FICHIER) return MESURES_FICHIER;
  return [...BOUCLES].reverse().find((b) => b <= n) ?? 0;
}

export const mesuresValidesBeat = (n: number) => n === MESURES_FICHIER || (BOUCLES as readonly number[]).includes(n);
