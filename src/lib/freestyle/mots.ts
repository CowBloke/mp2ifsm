/*
 * MP2I Freestyle : les mots imposés.
 *
 * Lexique écrit à la main d'après les paquets de la classe (maths, physique-
 * chimie, informatique), rangé par rime : chaque groupe partage le même son
 * final. Une manche de N mesures enchaîne N/2 couplets (rimes AABB) : les
 * mesures 1 et 2 riment, puis 3 et 4, etc. Le mot tombe sur le 4ᵉ temps.
 *
 * Module pur, utilisé par le navigateur (solo) comme par le serveur
 * (battle, contrôle des mots envoyés).
 */

export type Theme = "maths" | "physique" | "info";
export type ChoixTheme = Theme | "aleatoire";

export const THEMES: { cle: ChoixTheme; nom: string }[] = [
  { cle: "aleatoire", nom: "Aléatoire" },
  { cle: "maths", nom: "Maths" },
  { cle: "physique", nom: "Physique-chimie" },
  { cle: "info", nom: "Info" },
];

type Groupe = Partial<Record<Theme, string[]>>;

export const RIMES: Groupe[] = [
  { // [sjɔ̃]
    maths: ["fonction", "équation", "injection", "surjection", "bijection", "relation", "composition", "induction", "démonstration", "division", "dimension", "intégration", "application", "contraposition"],
    physique: ["accélération", "réfraction", "réflexion", "tension", "oscillation", "propagation", "diffraction", "oxydation", "réduction", "solution", "polarisation"],
    info: ["récursion", "compilation", "allocation", "itération", "exception", "instruction", "déclaration", "fonction"],
  },
  { // [ik]
    maths: ["arithmétique", "géométrique", "logique", "algébrique", "harmonique", "logarithmique", "cyclique", "numérique"],
    physique: ["cinétique", "électrique", "mécanique", "optique", "dynamique", "magnétique", "physique", "statique", "chimique"],
    info: ["informatique", "logique", "numérique", "dynamique", "unique", "lexicographique"],
  },
  { // [ɑ̃s]
    maths: ["convergence", "divergence", "récurrence", "équivalence", "différence", "existence", "puissance", "appartenance"],
    physique: ["puissance", "résistance", "inductance", "fréquence", "interférence", "distance", "résonance", "absorbance"],
    info: ["dépendance", "instance", "récurrence", "inférence", "séquence"],
  },
  { // [te]
    maths: ["continuité", "linéarité", "parité", "unicité", "égalité", "inégalité", "intégrabilité", "commutativité", "associativité", "périodicité"],
    physique: ["célérité", "densité", "quantité", "conductivité", "intensité", "viscosité", "électricité"],
    info: ["complexité", "propriété", "parité", "priorité"],
  },
  { // [œʁ]
    maths: ["vecteur", "facteur", "diviseur", "opérateur", "dénominateur", "numérateur", "valeur"],
    physique: ["condensateur", "générateur", "récepteur", "oscillateur", "conducteur", "chaleur", "moteur", "interrupteur", "longueur"],
    info: ["pointeur", "processeur", "compilateur", "erreur", "compteur", "accumulateur", "valeur", "constructeur"],
  },
  { // [ɑ̃]
    maths: ["coefficient", "argument", "déterminant", "invariant", "élément", "quotient", "segment", "majorant", "minorant", "représentant"],
    physique: ["courant", "mouvement", "moment", "gradient", "isolant"],
    info: ["invariant", "argument", "élément", "variant", "parent", "descendant", "enfant"],
  },
  { // [ism]
    maths: ["morphisme", "isomorphisme", "endomorphisme", "automorphisme", "homomorphisme"],
    physique: ["magnétisme", "électromagnétisme", "déterminisme", "mécanisme"],
    info: ["polymorphisme", "parallélisme", "déterminisme", "mécanisme"],
  },
  { // [itm]
    maths: ["logarithme", "algorithme"],
    info: ["algorithme", "logarithme"],
  },
  { // [ɛm]
    maths: ["théorème", "système", "problème", "lemme", "extrême"],
    physique: ["système", "problème", "extrême"],
    info: ["système", "problème"],
  },
  { // [al]
    maths: ["intégrale", "normale", "diagonale", "intervalle", "décimale", "totale", "locale", "globale"],
    physique: ["signal", "normale", "horizontale", "verticale", "initiale", "finale", "spirale"],
    info: ["terminal", "signal", "décimal", "canal", "optimal", "local", "total"],
  },
  { // [ɛʁ]
    maths: ["linéaire", "élémentaire", "supplémentaire", "scalaire", "polaire", "unitaire", "entière", "frontière", "première"],
    physique: ["lumière", "matière", "molaire", "scalaire", "polaire", "circulaire", "barrière", "solaire"],
    info: ["binaire", "unitaire", "élémentaire", "dernière", "première", "itinéraire"],
  },
  { // [waʁ]
    maths: ["aléatoire", "trajectoire"],
    physique: ["trajectoire", "oscillatoire", "rotatoire"],
    info: ["mémoire", "aléatoire"],
  },
  { // [yʁ]
    maths: ["structure", "mesure", "nature", "fermeture", "ouverture", "courbure"],
    physique: ["température", "mesure", "courbure", "ouverture", "nature"],
    info: ["structure", "lecture", "écriture", "architecture", "signature"],
  },
  { // [aʒ]
    maths: ["image", "langage", "passage", "découpage"],
    physique: ["voltage", "déphasage", "montage", "filtrage", "sillage", "passage"],
    info: ["codage", "stockage", "hachage", "typage", "filtrage", "langage", "partage"],
  },
  { // [abl]
    maths: ["variable", "dérivable", "intégrable", "dénombrable", "mesurable", "négligeable"],
    physique: ["stable", "instable", "négligeable", "variable", "câble"],
    info: ["variable", "table", "stable", "mutable", "calculable", "décidable"],
  },
  { // [o]
    maths: ["anneau", "zéro", "morceau", "tableau"],
    physique: ["créneau", "faisceau", "niveau", "plateau", "zéro"],
    info: ["tableau", "réseau", "niveau", "zéro", "drapeau"],
  },
  { // [i]
    maths: ["infini", "défini", "série", "symétrie", "géométrie", "fini"],
    physique: ["inertie", "énergie", "entropie", "symétrie", "enthalpie"],
    info: ["tri", "fini", "infini"],
  },
  { // [ɔ̃]
    maths: ["raison", "horizon"],
    physique: ["électron", "photon", "neutron", "proton", "ion", "Newton", "boson", "liaison"],
    info: ["union", "raison", "horizon"],
  },
  { // [e]
    maths: ["dérivée", "majorée", "minorée", "bornée", "fermée", "ordonnée"],
    physique: ["poussée", "durée", "portée", "entrée"],
    info: ["donnée", "entrée", "durée", "triée", "chaînée"],
  },
  { // [yl]
    maths: ["formule", "module", "calcule"],
    physique: ["pendule", "molécule", "particule", "formule", "calcule"],
    info: ["virgule", "module", "cellule", "formule"],
  },
  { // [as]
    maths: ["espace", "trace", "classe", "surface"],
    physique: ["masse", "surface", "espace"],
    info: ["interface", "classe", "espace", "trace"],
  },
  { // [az]
    maths: ["base"],
    physique: ["phase", "gaz", "base"],
    info: ["base", "case"],
  },
  { // [ɛl]
    maths: ["réel", "naturel", "rationnel", "vectoriel", "parallèle", "exponentielle", "différentielle", "matriciel"],
    physique: ["potentiel", "parallèle", "ciel", "réel", "universel"],
    info: ["logiciel", "séquentiel", "parallèle", "réel", "naturel"],
  },
  { // [id]
    maths: ["vide", "Euclide", "valide", "rigide"],
    physique: ["solide", "fluide", "liquide", "rigide", "vide"],
    info: ["rapide", "valide", "vide", "hybride"],
  },
  { // [ɔʁ]
    maths: ["corps", "rapport", "support"],
    physique: ["ressort", "effort", "transport", "corps", "record"],
    info: ["port", "support", "record"],
  },
  { // [ɔm]
    maths: ["polynôme", "axiome", "somme", "binôme"],
    physique: ["atome", "somme"],
    info: ["somme", "palindrome", "axiome", "binôme"],
  },
];

/** Tous les mots possibles d'un thème, par groupe de rime. */
function groupes(theme: ChoixTheme): string[][] {
  return RIMES.map((g) => {
    const mots = theme === "aleatoire"
      ? [...new Set([...(g.maths ?? []), ...(g.physique ?? []), ...(g.info ?? [])])]
      : g[theme] ?? [];
    return mots;
  }).filter((m) => m.length >= 2);
}

const MOTS_CONNUS = new Set(RIMES.flatMap((g) => [...(g.maths ?? []), ...(g.physique ?? []), ...(g.info ?? [])]));

export function motConnu(m: string): boolean {
  return MOTS_CONNUS.has(m);
}

export const MESURES_MIN = 8;
export const MESURES_MAX = 32;
export const CHOIX_MESURES = [8, 16, 24, 32];

export function mesuresValides(n: number): boolean {
  return Number.isInteger(n) && n >= MESURES_MIN && n <= MESURES_MAX && n % 2 === 0;
}

function melanger<T>(t: T[], rnd: () => number): T[] {
  const r = [...t];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

/**
 * Les mots d'une manche : un par mesure, rimes AABB. Chaque couplet prend
 * une rime différente tant qu'il en reste, et aucun mot ne revient tant
 * que le groupe en a d'autres.
 */
export function tirerMots(theme: ChoixTheme, mesures: number, rnd: () => number = Math.random): string[] {
  const gs = groupes(theme);
  const mots: string[] = [];
  const utilises = new Set<string>();
  let ordre: string[][] = [];
  let precedent: string[] | null = null;
  for (let c = 0; c < mesures / 2; c++) {
    if (ordre.length === 0) {
      ordre = melanger(gs, rnd);
      // Pas deux fois la même rime d'affilée quand la liste recommence.
      if (ordre[0] === precedent && ordre.length > 1) ordre.push(ordre.shift()!);
    }
    const g = ordre.shift()!;
    precedent = g;
    let libres = g.filter((m) => !utilises.has(m));
    if (libres.length < 2) libres = g;
    const [a, b] = melanger(libres, rnd);
    utilises.add(a);
    utilises.add(b);
    mots.push(a, b);
  }
  return mots;
}

/** Les deux mots d'un couplet riment-ils (même groupe) ? Sert aux tests. */
export function rimeAvec(a: string, b: string): boolean {
  return RIMES.some((g) => {
    const tous = [...(g.maths ?? []), ...(g.physique ?? []), ...(g.info ?? [])];
    return tous.includes(a) && tous.includes(b);
  });
}
