import { composerCarte, rendreContenu } from "../src/lib/rendu";

let echecs = 0;
const verifier = (nom: string, condition: boolean, detail = "") => {
  console.log(`${condition ? "PASS" : "FAIL"}  ${nom}${condition ? "" : "  <- " + detail}`);
  if (!condition) echecs++;
};

// --- textes à trous -------------------------------------------------
const q = rendreContenu("Capitale : {{c1::Paris}}", "question");
verifier("trou masqué sur la question", q.includes("[…]") && !q.includes("Paris"), q);

const r = rendreContenu("Capitale : {{c1::Paris}}", "reponse");
verifier("trou rempli sur la réponse", r.includes("trou-revele") && r.includes("Paris") && !r.includes("{{"), r);

const indice = rendreContenu("{{c2::Paris::ville lumière}}", "question");
verifier("indice affiché", indice.includes("[ville lumière]") && !indice.includes("Paris"), indice);

const maths = rendreContenu("{{c1::$x^2$}}", "reponse");
verifier("formule dans un trou composée", maths.includes("katex") && !maths.includes("$"), maths);

const echappe = rendreContenu("{{c1::let <id> = <expr>}}", "reponse");
verifier("réponse échappée", echappe.includes("&lt;id&gt;") && !echappe.includes("<id>"), echappe);

// --- gras et code ----------------------------------------------------
const enrichi = rendreContenu("Le **gras** et `let x = <a> in **x**` : $a**b$");
verifier("gras rendu", enrichi.includes("<strong>gras</strong>"), enrichi);
verifier("code rendu et échappé, sans gras dedans",
  enrichi.includes("<code>let x = &lt;a&gt; in **x**</code>"), enrichi);
verifier("formule intacte", enrichi.includes("katex") && !enrichi.includes("<strong>b"), enrichi);
verifier("pas de HTML injecté par le gras", !rendreContenu("**<img src=x>**").includes("<img"), rendreContenu("**<img src=x>**"));

// --- composition d'une carte de session -----------------------------
const importee = composerCarte("• {{c1::Typage fort}} : {{c2::toute expression}}", "(vide)");
verifier("verso de remplissage omis", importee.versoHtml === "", importee.versoHtml);
verifier("question sans réponse", !importee.rectoHtml.includes("Typage fort"), importee.rectoHtml);
verifier("recto révélé avec réponses", importee.rectoReveleHtml.includes("Typage fort"), importee.rectoReveleHtml);

// --- plusieurs trous : révélés un par un pendant la session ----------
const multi = composerCarte("{{c1::Rolle}} : f({{c2::a}}) = f({{c3::b}})", "(vide)");
verifier("chaque trou masqué est numéroté",
  ["0", "1", "2"].every((i) => multi.rectoHtml.includes(`data-trou="${i}"`)), multi.rectoHtml);
verifier("la question ne contient aucune réponse",
  !multi.rectoHtml.includes("Rolle") && !/>a</.test(multi.rectoHtml), multi.rectoHtml);
verifier("une réponse par trou, dans l'ordre",
  multi.trousHtml.length === 3 && multi.trousHtml[0].includes("Rolle")
    && multi.trousHtml[2].includes(">b<"), JSON.stringify(multi.trousHtml));
const formule = composerCarte("{{c1::$x^2$}} et {{c1::$y$}}", "(vide)");
verifier("réponse d'un trou composée par KaTeX", formule.trousHtml[0].includes("katex"), formule.trousHtml[0]);
const echappeTrou = composerCarte("{{c1::<b>}} {{c2::x}}", "(vide)");
verifier("réponse d'un trou échappée", echappeTrou.trousHtml[0].includes("&lt;b&gt;"), echappeTrou.trousHtml[0]);

const basique = composerCarte("Question ?", "Réponse");
verifier("carte basique inchangée",
  basique.rectoHtml === basique.rectoReveleHtml && basique.versoHtml.includes("Réponse")
    && basique.trousHtml.length === 0);

console.log(`\n${echecs === 0 ? "TOUS LES TESTS PASSENT" : echecs + " ÉCHEC(S)"}`);
process.exit(echecs === 0 ? 0 : 1);
