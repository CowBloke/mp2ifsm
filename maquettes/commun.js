/*
 * Moteur commun aux maquettes : données factices, routes (#/…), séance de
 * révision et thème. Chaque maquette fournit seulement son rendu :
 *   MP.start((route) => "<html de l'écran>")
 * Liens : <a href="#/fiches">. Actions : data-act="reveal|grade|theme|toggle".
 */
(() => {
  const NOM = "__NOM__";
  const nom = NOM.startsWith("__") ? "Camille" : NOM;
  const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const now = new Date();

  /** Un moment à j jours d'ici : libellés prêts à afficher. */
  function dans(j, h) {
    const d = new Date(now);
    d.setDate(d.getDate() + j);
    if (d.getDay() === 0) d.setDate(d.getDate() + 1); // jamais le dimanche
    const jour = JOURS[d.getDay()];
    return {
      j, h,
      rel: j === 0 ? "Aujourd’hui" : j === 1 ? "Demain" : cap(jour),
      jour, abr: jour.slice(0, 3) + ".", num: d.getDate(), mois: MOIS[d.getMonth()],
    };
  }

  const mat = {
    maths: { nom: "Mathématiques", court: "Maths", t: 262 },
    physique: { nom: "Physique", court: "Physique", t: 25 },
    info: { nom: "Informatique", court: "Info", t: 155 },
    anglais: { nom: "Anglais", court: "Anglais", t: 80 },
    lettres: { nom: "Français-Philo", court: "Lettres", t: 330 },
    si: { nom: "Sciences de l’ingénieur", court: "SI", t: 205 },
  };

  const semaine = [
    { type: "colle", titre: "Colle de maths", m: "maths", qui: "M. Lefèvre", salle: "B204", ...dans(0, "17:00") },
    { type: "echeance", titre: "DM n°7", m: "maths", ...dans(1, "08:00") },
    { type: "colle", titre: "Colle d’anglais", m: "anglais", qui: "Mme Hart", salle: "C12", ...dans(2, "13:00") },
    { type: "echeance", titre: "TP noté — tri fusion", m: "info", ...dans(3, "10:00") },
    { type: "echeance", titre: "DS n°4", m: "physique", ...dans(5, "08:00") },
  ];

  const paquets = [
    { slug: "groupes", titre: "Groupes et sous-groupes", m: "maths", n: 42, dues: 8, neuves: 4, suivi: true, aime: 17 },
    { slug: "thermo", titre: "Premier principe", m: "physique", n: 28, dues: 5, neuves: 0, suivi: true, aime: 9 },
    { slug: "series", titre: "Séries numériques", m: "maths", n: 36, dues: 0, neuves: 0, suivi: true, aime: 12 },
    { slug: "ocaml", titre: "OCaml — types et filtrage", m: "info", n: 31, dues: 0, neuves: 6, suivi: false, aime: 21 },
    { slug: "graphes", titre: "Graphes et parcours", m: "info", n: 24, dues: 0, neuves: 0, suivi: false, aime: 14 },
    { slug: "optique", titre: "Optique géométrique", m: "physique", n: 19, dues: 0, neuves: 0, suivi: false, aime: 6 },
    { slug: "verbes", titre: "Irregular verbs", m: "anglais", n: 60, dues: 0, neuves: 0, suivi: false, aime: 11 },
  ];

  const cartes = {
    maths: [
      ["Qu’est-ce qu’un sous-groupe distingué ?", "Un sous-groupe H de G tel que gHg⁻¹ = H pour tout g ∈ G."],
      ["Énoncer le théorème de Lagrange.", "Dans un groupe fini, l’ordre de tout sous-groupe divise l’ordre du groupe."],
      ["Quand dit-on que ∑uₙ converge absolument ?", "Quand ∑|uₙ| converge. La convergence absolue entraîne la convergence."],
    ],
    physique: [
      ["Énoncer le premier principe.", "ΔU = W + Q : la variation d’énergie interne est la somme du travail et du transfert thermique reçus."],
      ["Qu’est-ce qu’une transformation adiabatique ?", "Une transformation sans transfert thermique : Q = 0."],
    ],
    info: [
      ["Complexité du tri fusion ?", "O(n log n) dans tous les cas, avec O(n) de mémoire auxiliaire."],
      ["Que vaut le type de List.map ?", "('a -> 'b) -> 'a list -> 'b list"],
    ],
    anglais: [
      ["to seek — prétérit et participe passé ?", "sought, sought"],
      ["to strive — prétérit et participe passé ?", "strove, striven"],
    ],
  };

  const colles = [
    { m: "maths", qui: "M. Lefèvre", salle: "B204", sem: "Cette semaine", ...dans(0, "17:00") },
    { m: "anglais", qui: "Mme Hart", salle: "C12", sem: "Cette semaine", ...dans(2, "13:00") },
    { m: "physique", qui: "M. Moreau", salle: "A107", sem: "Semaine prochaine", ...dans(7, "18:00") },
    { m: "maths", qui: "Mme Roussel", salle: "B201", sem: "Semaine prochaine", ...dans(9, "16:00") },
    { m: "lettres", qui: "M. Garnier", salle: "C05", sem: "Dans deux semaines", ...dans(14, "17:00") },
    { m: "maths", qui: "M. Lefèvre", salle: "B204", sem: "Dans deux semaines", ...dans(16, "17:00") },
  ];

  const docs = {
    maths: [
      { nom: "Chapitre 9 — Groupes", t: "PDF", poids: "1,2 Mo", q: "il y a 2 j" },
      { nom: "TD 9 — corrigé", t: "PDF", poids: "640 ko", q: "il y a 3 j" },
      { nom: "DS n°3 — sujet et corrigé", t: "PDF", poids: "2,1 Mo", q: "12 nov." },
      { nom: "Programme de colle 11", t: "PDF", poids: "180 ko", q: "10 nov." },
    ],
    physique: [
      { nom: "Thermodynamique — cours", t: "PDF", poids: "3,4 Mo", q: "hier" },
      { nom: "TP calorimétrie", t: "PDF", poids: "900 ko", q: "18 nov." },
      { nom: "Formulaire d’optique", t: "PDF", poids: "220 ko", q: "4 nov." },
    ],
    info: [
      { nom: "tri_fusion.ml", t: "ML", poids: "3 ko", q: "il y a 4 j" },
      { nom: "Cours — graphes", t: "PDF", poids: "1,8 Mo", q: "15 nov." },
    ],
    anglais: [{ nom: "Vocabulary — sciences", t: "PDF", poids: "310 ko", q: "8 nov." }],
    lettres: [{ nom: "Fiche — « Faire croire »", t: "PDF", poids: "450 ko", q: "2 nov." }],
    si: [{ nom: "TD asservissements", t: "PDF", poids: "1,1 Mo", q: "20 nov." }],
  };

  const jeux = [
    { id: "marche", nom: "Marché", d: "Moyenne du DS n°4 au-dessus de 10 ?", plus: "Oui 62 %" },
    { id: "videos", nom: "Vidéos", d: "Les explications filmées par la classe", plus: "3 nouvelles" },
    { id: "reels", nom: "Réels", d: "Le fil des blagues de la classe", plus: "" },
    { id: "curve", nom: "Curve Fight", d: "Jusqu’à six sur le même écran", plus: "4 en ligne" },
    { id: "toile", nom: "La Toile", d: "Un pixel toutes les cinq minutes", plus: "" },
    { id: "taupe", nom: "Taupe Fighter", d: "Le jeu de combat de la classe", plus: "" },
  ];

  const h = now.getHours();
  const MP = (window.MP = {
    nom, initiale: nom.trim().charAt(0).toUpperCase() || "?",
    salut: h < 5 ? "Bonne nuit" : h < 18 ? "Bonjour" : "Bonsoir",
    auj: dans(0, ""),
    message: "DS de maths déplacé à samedi, 8 h, salle B12.",
    mat, semaine, paquets, colles, docs, jeux,
    profil: { groupe: 7, pricoups: "1 240", serie: 12, retention: 91 },
    route: { nom: "accueil", arg: "" },
    session: null,
    /** Échappe un texte pour le HTML. */
    e: (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]),
    /** Cartes à voir aujourd'hui, tous paquets suivis confondus. */
    total: () => paquets.reduce((s, p) => s + p.dues + p.neuves, 0),
    aVoir: (p) => p.dues + p.neuves,
    /** Le paquet par lequel commencer, ou null quand tout est fait. */
    prochain: () => paquets.find((p) => p.dues + p.neuves > 0) ?? null,
    sombre: () => document.documentElement.classList.contains("dark"),
    start,
  });

  let rendu = () => "";

  function lireRoute() {
    const [, a = "", b = ""] = location.hash.replace(/^#/, "").split("/");
    const noms = ["fiches", "reviser", "colles", "documents", "jeux", "profil"];
    return { nom: noms.includes(a) ? a : "accueil", arg: decodeURIComponent(b) };
  }

  function ouvrirSession(slug) {
    const p = paquets.find((x) => x.slug === slug) ?? paquets[0];
    if (MP.session && MP.session.p === p && !MP.session.fini) return;
    const lot = cartes[p.m] ?? cartes.maths;
    MP.session = { p, cartes: lot.map(([q, r]) => ({ q, r })), i: 0, vue: false, fini: false };
  }

  function peindre(transition) {
    const faire = () => {
      document.documentElement.dataset.ecran = MP.route.nom;
      document.getElementById("app").innerHTML = rendu(MP.route);
    };
    if (transition && document.startViewTransition) document.startViewTransition(faire);
    else faire();
  }

  function naviguer() {
    MP.route = lireRoute();
    if (MP.route.nom === "reviser") ouvrirSession(MP.route.arg);
    document.documentElement.classList.remove("menu");
    peindre(true);
    scrollTo(0, 0);
  }

  const actions = {
    reveal() {
      const s = MP.session;
      if (!s || s.fini || s.vue) return;
      s.vue = true;
      peindre(false);
    },
    grade() {
      const s = MP.session;
      if (!s || s.fini || !s.vue) return;
      s.i += 1;
      s.vue = false;
      if (s.i >= s.cartes.length) { s.fini = true; s.p.dues = 0; s.p.neuves = 0; }
      peindre(true);
    },
    theme() {
      const d = !MP.sombre();
      document.documentElement.classList.toggle("dark", d);
      try { localStorage.setItem("mp2-maquette-theme", d ? "dark" : "light"); } catch {}
      peindre(false);
    },
    toggle(el) { document.documentElement.classList.toggle(el.dataset.cls || "menu"); },
  };

  function start(fn) {
    rendu = fn;
    let t = null;
    try { t = localStorage.getItem("mp2-maquette-theme"); } catch {}
    const d = t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", d);

    addEventListener("hashchange", naviguer);
    document.addEventListener("click", (ev) => {
      const el = ev.target.closest("[data-act]");
      if (el && actions[el.dataset.act]) { ev.preventDefault(); actions[el.dataset.act](el); }
    });
    addEventListener("keydown", (ev) => {
      if (MP.route.nom !== "reviser") return;
      if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); MP.session?.vue ? actions.grade() : actions.reveal(); }
      else if ("1234".includes(ev.key)) actions.grade();
      else if (ev.key === "Escape") location.hash = "#/fiches";
    });
    naviguer();
  }
})();
