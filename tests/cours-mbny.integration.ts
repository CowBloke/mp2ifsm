// Rubrique Cours alimentée par mbny.fr (src/lib/cours-mbny.ts) : synchronisation
// du catalogue et du texte, relais des PDF avec cache, panne de mbny.fr.
// Faux mbny.fr local, schéma et stockage jetables.
//   NEXT_BUILD_DIR=.next-portal-check npm run build
//   node --env-file=.env --conditions=react-server --import tsx tests/cours-mbny.integration.ts   # ports 4267, 4266
import assert from "node:assert/strict";
import { readFile, readdir, mkdtemp, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";

const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const schema = `coursmbny_test_${process.pid}`;
const stockage = await mkdtemp("/tmp/mp2-coursmbny-");
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set("options", `-c search_path=${schema} -c timezone=Europe/Paris`);
process.env.DATABASE_URL = url.toString();
process.env.STORAGE_ROOT = stockage;
process.env.PUBLIC_ORIGIN = "http://127.0.0.1:4267";
process.env.NEXT_BUILD_DIR = ".next-portal-check";
process.env.COURS_TOKEN = "jeton-cours-de-test-0123456789";
process.env.CRON_TOKEN = "jeton-cron-de-test-0123456789";
// Faux mbny.fr (catalogue, texte des pages et PDF), sur le port 4266.
process.env.MBNY_API_URL = "http://127.0.0.1:4266";
process.env.MBNY_API_TOKEN = "jeton-mbny-de-test-0123456789";
type DocFaux = { chemin: string; contenu: string; pages: string[]; chapitre: Record<string, unknown>;
                 cle: string; genre: string; titre: string; position: number };
const mbny = { docs: [] as DocFaux[], enPanne: false, telechargements: 0 };
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const fauxMbny = createServer((req, res) => {
  const u = new URL(req.url!, "http://x");
  const json = (code: number, o: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (mbny.enPanne) return json(502, {});
  if (req.headers.authorization !== `Bearer ${process.env.MBNY_API_TOKEN}`) return json(401, {});
  const doc = mbny.docs.find((d) => d.chemin === u.searchParams.get("p"));
  if (u.pathname === "/api/mp2i/catalogue") {
    return json(200, { v: 1, documents: mbny.docs.map(({ contenu, pages, ...d }) =>
      ({ ...d, sha256: sha(contenu), taille: Buffer.byteLength(contenu), pages: pages.length })) });
  }
  if (u.pathname === "/api/mp2i/pages" && doc) return json(200, { sha256: sha(doc.contenu), pages: doc.pages });
  if (u.pathname === "/api/mp2i/fichier" && doc) {
    mbny.telechargements++;
    res.writeHead(200, { "content-type": "application/pdf" });
    return res.end(doc.contenu);
  }
  json(404, {});
});
await new Promise<void>((ok) => fauxMbny.listen(4266, "127.0.0.1", ok));
const { pool, query } = await import("../src/lib/db");
const { hashMotDePasse, ouvrirSession } = await import("../src/lib/session");

let serveur: ReturnType<typeof spawn> | undefined;
let logs = "";
let n = 0;
function ok(c: unknown, m: string) { assert.ok(c, m); n++; console.log(`PASS ${m}`); }

try {
  await admin.query(`create schema ${schema}`);
  for (const f of ["db/schema.sql", "db/functions.sql", "db/schema-portal.sql", "db/schema-proposals.sql",
                   "db/schema-etudes.sql", "db/schema-dossiers.sql", "db/schema-cours.sql", "db/schema-cours.sql"]) {
    await query(await readFile(f, "utf8"));
  }
  ok(true, "schema-cours.sql rejouable");
  const [{ id: bobId }] = await query<{ id: string }>(`insert into app_user (email, display_name, password_hash)
    values ('b@example.invalid','Test Bob',$1) returning id`, [await hashMotDePasse("motdepasse-test")]);
  const bob = (await ouvrirSession(bobId)).jeton;

  serveur = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "4267", "-H", "127.0.0.1"],
    { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  serveur.stdout!.on("data", d => { logs += d; });
  serveur.stderr!.on("data", d => { logs += d; });
  const base = process.env.PUBLIC_ORIGIN!;
  let pret = false;
  for (let i = 0; i < 150 && !pret; i++) {
    try { pret = (await fetch(`${base}/connexion`)).ok; } catch {}
    if (!pret) await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(pret, logs);
  const appel = (methode: string, chemin: string, jeton?: string) => fetch(base + chemin, {
    method: methode, headers: jeton ? { authorization: `Bearer ${jeton}` } : {}, redirect: "manual" });
  const alice = "jeton-de-membre-invente";
  const publier = (corps: unknown, jeton = process.env.COURS_TOKEN!) => fetch(`${base}/api/cours/publier`, {
    method: "POST", headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
    body: JSON.stringify(corps) });

  // Cours hébergés par mbny.fr : catalogue et texte synchronisés, PDF relayé avec un cache.
  const chMaths7 = { cle: "maths-ch7", matiere: "Mathématiques", numero: 7, titre: "Équations différentielles" };
  const chDm = { cle: "maths-dm", matiere: "Mathématiques", numero: null, titre: "Devoirs maison" };
  mbny.docs = [
    { chemin: "Cours/MP2I - chapitre 7.pdf", contenu: "%PDF-1.4\n%cours7-v1\n", chapitre: chMaths7, cle: "cours",
      genre: "cours", titre: "Cours", position: 0, pages: ["Méthode de variation de la constante.", "Wronskien."] },
    { chemin: "Corrections_exercices/Chapitre_7/Exercice 7.1 - correction.pdf", contenu: "%PDF-1.4\n%ex71\n",
      chapitre: chMaths7, cle: "exercice-7.1", genre: "correction", titre: "Exercice 7.1 — Ordre 1", position: 1,
      pages: ["Solution homogène puis particulière."] },
    { chemin: "DM/DM01 - correction.pdf", contenu: "%PDF-1.4\n%dm01\n", chapitre: chDm, cle: "dm01",
      genre: "dm", titre: "DM01 — Fibonacci", position: 0, pages: ["Suite de Fibonacci et nombre d'or."] },
  ];
  // Un ancien envoi manuel du même cours (même chapitre, même clé) : mbny.fr prend sa place.
  ok((await publier({ action: "chapitre", cle: "maths-ch7", titre: "Équa diff (titre manuel)", numero: 7 })).status === 200,
     "chapitre publié à la main avant la synchronisation");
  {
    const form = new FormData();
    form.set("meta", JSON.stringify({ chapitre: "maths-ch7", cle: "cours", genre: "cours", titre: "Cours" }));
    form.set("pages", "[]");
    form.set("fichier", new File([Buffer.from("%PDF-1.4\n%local\n")], "c.pdf", { type: "application/pdf" }));
    ok((await fetch(`${base}/api/cours/publier`, { method: "POST", headers: { authorization: `Bearer ${process.env.COURS_TOKEN}` },
       body: form })).status === 200 && (await readdir(`${stockage}/cours`)).length === 1, "PDF local publié à la main");
  }
  const synchro = async () => {
    const r = await fetch(`${base}/api/cron/sync-cours`, { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_TOKEN}` } });
    return { status: r.status, bilan: await r.json() };
  };
  ok((await fetch(`${base}/api/cron/sync-cours`, { method: "POST", headers: { authorization: `Bearer ${alice}` } })).status === 401,
     "synchro : jeton cron obligatoire");
  const s1 = await synchro();
  ok(s1.status === 200 && s1.bilan.ajoutes === 3 && s1.bilan.erreurs.length === 0, "synchro : trois PDF ajoutés");
  ok((await readdir(`${stockage}/cours`)).length === 0, "le PDF local remplacé par celui de mbny.fr est effacé du disque");
  ok((await synchro()).bilan.ajoutes === 0 && (await synchro()).bilan.modifies === 0, "synchro rejouée : rien ne change");
  const catMbny = (await (await appel("GET", "/api/app/cours", bob)).json()).chapitres as
    { cle: string; titre: string; fichiers: { id: number; cle: string; titre: string; pages: number }[] }[];
  const ch7 = catMbny.find((c) => c.cle === "maths-ch7")!;
  ok(ch7.titre === "Équa diff (titre manuel)" && ch7.fichiers.map((f) => f.cle).join() === "cours,exercice-7.1"
     && ch7.fichiers[0].pages === 2, "chapitre manuel : titre gardé, fichiers de mbny.fr dans l'ordre");
  ok(catMbny.some((c) => c.cle === "maths-dm" && c.fichiers.length === 1), "DM rangés dans leur section");
  ok((await (await appel("GET", `/api/app/cours/recherche?q=${encodeURIComponent("wronskien")}`, bob)).json()).resultats[0]?.page === 2,
     "assistant : texte des pages de mbny.fr cherchable");
  const idCours7 = ch7.fichiers[0].id;
  const lu = await appel("GET", `/api/cours/fichier/${idCours7}`, bob);
  ok(lu.status === 200 && (await lu.text()).includes("cours7-v1") && mbny.telechargements === 1, "PDF relayé depuis mbny.fr");
  const plage = await fetch(`${base}/api/cours/fichier/${idCours7}`, { headers: { authorization: `Bearer ${bob}`, range: "bytes=0-3" } });
  ok(plage.status === 206 && (await plage.text()) === "%PDF" && mbny.telechargements === 1, "deuxième lecture : cache, plages d'octets");
  ok((await readdir(`${stockage}/cours-cache`)).join() === `${sha("%PDF-1.4\n%cours7-v1\n")}.pdf`, "cache nommé par l'empreinte");
  ok((await publier({ action: "retirer-fichier", chapitre: "maths-ch7", cle: "cours" })).status === 400,
     "COURS_TOKEN ne retire pas un PDF de mbny.fr");
  mbny.enPanne = true;
  ok((await appel("GET", `/api/cours/fichier/${idCours7}`, bob)).status === 200, "mbny.fr en panne : PDF en cache toujours servi");
  ok((await appel("GET", `/api/cours/fichier/${ch7.fichiers[1].id}`, bob)).status === 503, "mbny.fr en panne : 503 hors cache");
  ok((await synchro()).status === 502 && (await (await appel("GET", "/api/app/cours", bob)).json()).chapitres.length === catMbny.length,
     "mbny.fr en panne : synchro en échec, rubrique intacte");
  mbny.enPanne = false;
  mbny.docs[0].contenu = "%PDF-1.4\n%cours7-v2\n";
  mbny.docs[0].pages = ["Variation de la constante, version 2."];
  mbny.docs = mbny.docs.filter((d) => d.genre !== "dm");
  const s2 = await synchro();
  ok(s2.bilan.modifies === 1 && s2.bilan.retires === 1, "synchro : PDF modifié et PDF disparu");
  const apresSynchro = (await (await appel("GET", "/api/app/cours", bob)).json()).chapitres as typeof catMbny;
  ok(!apresSynchro.some((c) => c.cle === "maths-dm") && apresSynchro.find((c) => c.cle === "maths-ch7")!.fichiers[0].pages === 1,
     "section vide retirée, pages du PDF modifié remplacées");
  ok((await (await appel("GET", `/api/cours/fichier/${idCours7}`, bob)).text()).includes("cours7-v2"), "nouvelle version servie");
  mbny.docs = [];
  ok((await synchro()).bilan.retires === 0 && (await (await appel("GET", "/api/app/cours", bob)).json()).chapitres.length === apresSynchro.length,
     "catalogue vide : rien n'est retiré");

  console.log(`${n} vérifications passées`);
} catch (err) {
  console.error(logs.slice(-4000));
  throw err;
} finally {
  serveur?.kill();
  fauxMbny.close();
  await pool.end();
  await admin.query(`drop schema if exists ${schema} cascade`);
  await admin.end();
  await rm(stockage, { recursive: true, force: true });
}
