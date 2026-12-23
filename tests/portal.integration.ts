// Isolated schema + storage: no class data is changed by this suite.
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { randomBytes, createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import pg from "pg";

const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const schema = `portal_test_${process.pid}`;
const stockage = await mkdtemp("/tmp/mp2-portal-");
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set("options", `-c search_path=${schema} -c timezone=Europe/Paris`);
process.env.DATABASE_URL = url.toString();
process.env.STORAGE_ROOT = stockage;
process.env.QUOTA_UTILISATEUR = "1000";
process.env.QUOTA_GLOBAL = "1800";
process.env.PUBLIC_ORIGIN = "http://127.0.0.1:4261";
process.env.NEXT_BUILD_DIR = ".next-portal-check";
const { pool, query, tx } = await import("../src/lib/db");
const { statsPaquet, heatmapClasse, prochaineCarte, listerPaquets } = await import("../src/lib/fiches");
const { purgerDocuments } = await import("../src/lib/purge");
const { jetonRevision } = await import("../src/lib/revision-token");
const { verifierMotDePasse } = await import("../src/lib/session");
const { ecrireApkg, lireApkg } = await import("../src/lib/anki");
let serveur: ReturnType<typeof spawn> | undefined;
let logs = "";
let assertions = 0;
function ok(condition: unknown, message: string) { assert.ok(condition, message); assertions++; console.log(`PASS ${message}`); }
try {
  await admin.query(`create schema ${schema}`);
  for (const fichier of ["db/schema.sql", "db/functions.sql", "db/schema-portal.sql", "db/schema-proposals.sql", "db/schema-etudes.sql", "db/schema-dossiers.sql", "db/schema-kcmaths.sql", "db/schema-toilet.sql"]) {
    await query(await readFile(fichier, "utf8"));
  }
  const membres = await query<{ id: string }>(`insert into app_user (email, display_name, password_hash, partage_stats)
    values ('test-a@example.invalid','Test Alice','unused',true),
           ('test-b@example.invalid','Test Bob','unused',false) returning id`);
  const [alice, bob] = membres.map(m => m.id);
  const token = randomBytes(32).toString("base64url");
  const tokenBob = randomBytes(32).toString("base64url");
  for (const [uid, tok] of [[alice, token], [bob, tokenBob]]) {
    await query("insert into user_session(token_hash,user_id,expires_at) values ($1,$2,now()+interval '1 hour')", [createHash("sha256").update(tok).digest(), uid]);
  }
  const [deck] = await query<{ id: number }>(`insert into deck(slug,titre,matiere,chapitre,created_by)
    values ('integration','Intégration','Maths','Analyse',$1) returning id`, [alice]);
  const [card] = await query<{ id: number }>(`insert into card(deck_id,recto,verso,author_id)
    values ($1,'Dérivée de $x^2$','$2x$',$2) returning id`, [deck.id, alice]);
  const [maths] = await query<{ id: number; subject_id: number }>(
    "select s.id, d.subject_id from subject s, deck d where s.legacy='Maths' and d.id=$1", [deck.id]);
  ok(maths.subject_id === maths.id, "legacy enum insert is mapped to its subject");
  ok((await prochaineCarte(alice, deck.id)) === null, "unsubscribed deck yields no card to review");
  ok((await listerPaquets(alice)).every(p => !p.abonne), "new members follow no deck");
  await query("insert into deck_subscription(user_id,deck_id) values ($1,$3),($2,$3)", [alice, bob, deck.id]);
  const first = await prochaineCarte(alice, deck.id);
  ok(first?.apercu.length === 4, "first card returns four server intervals");
  ok((await statsPaquet(deck.id, alice)).a_venir.length === 7, "empty forecast retains all seven days");
  serveur = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "4261", "-H", "127.0.0.1"], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  serveur.stdout!.on("data", d => { logs += d; });
  serveur.stderr!.on("data", d => { logs += d; });
  const base = process.env.PUBLIC_ORIGIN;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/connexion`)).ok) { ready = true; break; } } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(ready, logs);
  const auth = { cookie: `mp2_session=${token}` };
  const manifest = JSON.parse(await readFile(".next-portal-check/server/server-reference-manifest.json", "utf8"));
  async function action(name: string, args: unknown[], cookie = auth.cookie) {
    const found = Object.entries(manifest.node).find(([, v]) => (v as { exportedName: string }).exportedName === name);
    assert.ok(found, name);
    const res = await fetch(base + "/fiches/integration", { method: "POST", headers: {
      cookie, origin: base, "next-action": found[0], "content-type": "text/plain;charset=UTF-8",
    }, body: JSON.stringify(args) });
    const body = await res.text();
    const result = body.split("\n").find(l => /^\d+:\{"ok":/.test(l));
    assert.ok(result, `${name}: ${res.status} ${body.slice(0, 500)}`);
    return JSON.parse(result.slice(result.indexOf(":") + 1));
  }
  for (const path of ["/", "/fiches", "/fiches/integration", "/fiches/integration/reviser", "/documents", "/profil", "/marche", "/marche/classement", "/colles", "/colles?groupe=4&semaine=2026-09-21"]) {
    const r = await fetch(base + path, { headers: auth });
    const html = await r.text();
    ok(r.ok && !html.includes('"digest":'), `authenticated page ${path}`);
  }
  const { submitProposal } = await import("../src/lib/proposals");
  const suggestion = { question: 'Un pari amusant pour vendredi ?', description: 'Résultat annoncé en classe.', closesAt: new Date(Date.now()+86400000).toISOString(), issues: ['Oui','Non'] };
  ok((await action("proposerPari", [suggestion])).ok, "member submits a proposal");
  const [proposal] = await query<{id:number}>("select id from market_proposal");
  ok((await query("select 1 from market")).length===0, "pending proposal is not a live market");
  ok(!(await action("examinerProposition", [proposal.id,true,''])).ok, "member cannot approve proposals");
  ok(!(await action("revoquerSessions", [bob])).ok, "member cannot revoke sessions");
  const memberAdmin = await fetch(base+'/profil?onglet=admin', {headers:auth});
  ok(!(await memberAdmin.text()).includes('test-b@example.invalid'), "member cannot view account directory");
  await query("update app_user set role='admin' where id=$1",[bob]);
  const adminCookie = `mp2_session=${tokenBob}`;
  const approvals = await Promise.all([action('examinerProposition',[proposal.id,true,'Amusez-vous !'],adminCookie),action('examinerProposition',[proposal.id,true,''],adminCookie)]);
  ok(approvals.filter(r=>r.ok).length===1, "concurrent approval publishes exactly once");
  ok((await query('select 1 from market')).length===1 && (await query('select 1 from outcome')).length===2, "approved market has its outcomes");
  await submitProposal(alice,suggestion);
  const [expired] = await query<{id:number}>("update market_proposal set closes_at=now()-interval '1 hour' where status='pending' returning id");
  ok(!(await action('examinerProposition',[expired.id,true,''],adminCookie)).ok, "expired proposal cannot be published");
  ok((await action('examinerProposition',[expired.id,false,'Date dépassée'],adminCookie)).ok, "admin can reject with feedback");
  ok(!(await action('proposerPari',[{...suggestion,issues:['Oui','oui']}])).ok, "duplicate outcomes rejected");
  ok(!(await action('proposerPari',[suggestion],'')).ok, "anonymous proposals rejected");
  const adminPage = await fetch(base+'/profil?onglet=admin',{headers:{cookie:adminCookie}});
  ok((await adminPage.text()).includes('test-a@example.invalid'), "admin profile contains account directory");
  const [carol] = await query<{ id: string }>(`insert into app_user (email, display_name, password_hash)
    values ('test-c@example.invalid', 'Test C', 'ancien') returning id`);
  await query("insert into user_session(token_hash,user_id,expires_at) values ($1,$2,now()+interval '1 hour')", [randomBytes(32), carol.id]);
  const hashCarol = async () => (await query<{ password_hash: string }>("select password_hash from app_user where id=$1", [carol.id]))[0].password_hash;
  ok(!(await action("reinitialiserMotDePasse", [carol.id, "nouveau-secret"])).ok, "member cannot reset a password");
  ok(!(await action("reinitialiserMotDePasse", [carol.id, "court"], adminCookie)).ok, "short reset password rejected");
  ok(!(await action("reinitialiserMotDePasse", [bob, "nouveau-secret"], adminCookie)).ok, "admin cannot reset their own password here");
  ok(await hashCarol() === "ancien", "refused resets leave the password unchanged");
  ok((await action("reinitialiserMotDePasse", [carol.id, "nouveau-secret"], adminCookie)).ok, "admin resets a member password");
  ok(await verifierMotDePasse("nouveau-secret", await hashCarol()), "reset password is stored hashed and verifies");
  ok((await query("select 1 from user_session where user_id=$1", [carol.id])).length === 0, "reset closes the member sessions");
  await query("update app_user set role='member' where id=$1",[bob]);
  ok((await fetch(base + "/api/documents/1")).status === 401, "unauthenticated download rejected");
  const revs = await Promise.all([action("reviserCarte", [card.id, "good", first!.jeton, 1000]), action("reviserCarte", [card.id, "good", first!.jeton, 1000])]);
  ok(revs.filter(r => r.ok).length === 1, "concurrent first reviews schedule exactly once");
  ok(revs.find(r => r.ok).data.intervalle === first!.apercu[2].intervalle, "stored interval matches signed preview");
  ok((await query("select 1 from review_log")).length === 1, "duplicate review creates no extra log");
  ok((await query("select 1 from card_state where user_id=$1", [bob])).length === 0, "learning state stays personal");
  const bobFirst = await prochaineCarte(bob, deck.id);
  await action("reviserCarte", [card.id, "easy", bobFirst!.jeton, 500], `mp2_session=${tokenBob}`);
  ok((await heatmapClasse(deck.id)).every(r => r.user_id === alice), "heatmap excludes non-consenting member");
  ok((await action("suivrePaquet", [deck.id, false], `mp2_session=${tokenBob}`)).ok, "member can unsubscribe");
  ok((await query("select 1 from card_state where user_id=$1", [bob])).length === 1, "unsubscribing keeps review history");
  const bobToken = (await import("../src/lib/revision-token")).jetonRevision(bob, card.id, 1, new Date());
  ok((await action("reviserCarte", [card.id, "good", bobToken, 500], `mp2_session=${tokenBob}`)).erreur?.includes("Abonnez"),
    "reviews are refused on unsubscribed decks");
  ok((await action("suivrePaquet", [deck.id, true], `mp2_session=${tokenBob}`)).ok, "member can resubscribe");
  ok((await action("envoyerRetour", ["bug", "Le bouton ne répond pas", "/fiches"])).ok, "member sends feedback");
  ok(!(await action("envoyerRetour", ["spam", "Catégorie inconnue"])).ok, "unknown feedback category rejected");
  const [retour] = await query<{ id: number; page: string }>("select id, page from feedback");
  ok(retour.page === "/fiches", "feedback records the page");
  ok(!(await action("traiterRetour", [retour.id, "prevu", "Merci"])).ok, "member cannot triage feedback");
  ok(!(await action("creerMatiere", ["Informatique", "cyan"])).ok, "member cannot create subjects");
  ok(!(await action("definirGroupe", [42])).ok, "out-of-range colle group rejected");
  ok((await action("definirGroupe", [10])).ok, "member sets a colle group");
  await query("update app_user set role='admin' where id=$1", [bob]);
  ok((await action("traiterRetour", [retour.id, "prevu", "Prévu pour la semaine prochaine"], adminCookie)).ok, "admin updates feedback status");
  const creee = await action("creerMatiere", ["Informatique", "cyan"], adminCookie);
  ok(creee.ok, "admin creates a subject");
  ok(!(await action("creerMatiere", [" informatique ", "bleu"], adminCookie)).ok, "duplicate subject name rejected");
  ok((await action("archiverMatiere", [creee.data.id, true], adminCookie)).ok, "admin archives a subject");
  ok(!(await action("changerMatierePaquet", [deck.id, String(creee.data.id)], adminCookie)).ok, "archived subject refused for content");
  ok((await action("changerMatierePaquet", [deck.id, ""], adminCookie)).ok, "deck can move to no subject");
  ok((await query("select 1 from deck where id=$1 and subject_id is null and matiere is null", [deck.id])).length === 1,
    "legacy column follows subject changes");
  await query("update deck set matiere='Maths' where id=$1", [deck.id]);
  ok((await query("select 1 from deck where id=$1 and subject_id=$2", [deck.id, maths.id])).length === 1,
    "legacy writes still set the subject (rollback compatibility)");
  await query("update app_user set role='member' where id=$1", [bob]);
  const profil = await (await fetch(base + "/profil", { headers: auth })).text();
  ok(profil.includes("Prévu pour la semaine prochaine"), "author sees the feedback status and reply");
  ok((await action("modifierCarte", [card.id, "Recto corrigé", "Verso corrigé", "Correction de test"], `mp2_session=${tokenBob}`)).ok, "classmate can correct a shared card");
  const history = await query<{ edited_by: string }>("select edited_by from card_revision where card_id=$1 order by id", [card.id]);
  ok(history.length === 2 && history[1].edited_by === bob, "edit history records the actual editor");
  async function upload(name: string, bytes: Buffer, cookie = auth.cookie) {
    const fd = new FormData();
    fd.set("fichier", new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
    fd.set("matiere", String(maths.id)); fd.set("chapitre", "Analyse"); fd.set("tags", "intégrale, corrigé");
    return fetch(base + "/api/documents/upload", { method: "POST", headers: { cookie, origin: base }, body: fd });
  }
  ok(!(await upload("fake.pdf", Buffer.from("not a pdf"))).ok, "forged PDF rejected");
  const pdf = Buffer.alloc(700, 32); pdf.write("%PDF-1.7\n");
  const uploads = await Promise.all([upload("A.pdf", pdf), upload("B.pdf", pdf)]);
  ok(uploads.filter(r => r.ok).length === 1, "concurrent uploads cannot exceed user quota");
  const doc = await uploads.find(r => r.ok)!.json();
  const download = await fetch(base + `/api/documents/${doc.id}`, { headers: auth });
  ok(download.ok && Buffer.from(await download.arrayBuffer()).equals(pdf), "authenticated download streams original bytes");
  const range = await fetch(base + `/api/documents/${doc.id}`, { headers: { ...auth, range: "bytes=0-7" } });
  ok(range.status === 206 && (await range.arrayBuffer()).byteLength === 8, "PDF viewer can request byte ranges");
  ok(!(await action("supprimerDocument", [doc.id], `mp2_session=${tokenBob}`)).ok, "other member cannot delete a document");
  ok((await action("supprimerDocument", [doc.id])).ok, "uploader can soft-delete");
  ok((await fetch(base + `/api/documents/${doc.id}`, { headers: auth })).status === 404, "soft-deleted content is hidden");
  ok(!(await upload("C.pdf", pdf)).ok, "trash still consumes physical quota");
  ok((await action("restaurerDocument", [doc.id])).ok, "uploader can restore within grace period");
  await action("supprimerDocument", [doc.id]);
  ok((await purgerDocuments()).purges === 0, "purge preserves files before 30 days");
  await query("update document set purge_after = now()-interval '1 second' where id=$1", [doc.id]);
  ok((await purgerDocuments()).purges === 1, "expired trash is removed from disk and database");
  // --- Dossiers ---------------------------------------------------------
  const bobCookie = `mp2_session=${tokenBob}`;
  const racine = await action("creerDossier", ["document", null, "  Cours  ", String(maths.id)]);
  ok(racine.ok && typeof racine.data.id === "number", "member creates a document folder");
  ok(!(await action("creerDossier", ["document", null, "cours", String(maths.id)], bobCookie)).ok, "sibling folder names are unique (case-insensitive)");
  ok((await action("creerDossier", ["document", null, "Cours", ""], bobCookie)).ok, "same name allowed in another subject");
  ok(!(await action("creerDossier", ["document", null, "   ", ""])).ok, "blank folder name refused");
  ok(!(await action("creerDossier", ["document", racine.data.id, "x".repeat(61)])).ok, "overlong folder name refused");
  let parent = racine.data.id;
  const niveaux = [racine.data.id];
  for (const nom of ["Analyse", "Séries"]) {
    const r = await action("creerDossier", ["document", parent, nom]);
    ok(r.ok, `nested folder ${nom}`);
    parent = r.data.id; niveaux.push(parent);
  }
  const quatrieme = await action("creerDossier", ["document", parent, "Critères"]);
  ok(quatrieme.ok, "fourth level is allowed");
  ok(!(await action("creerDossier", ["document", quatrieme.data.id, "Trop profond"])).ok, "fifth level refused");
  const [{ subject_id: heritee }] = await query<{ subject_id: number }>("select subject_id from dossier where id=$1", [quatrieme.data.id]);
  ok(heritee === maths.id, "subfolders inherit the subject of their root");
  ok(!(await action("creerDossier", ["deck", racine.data.id, "Mauvais type"])).ok, "a deck folder cannot sit under a document folder");

  ok(!(await action("deplacerDossier", [racine.data.id, quatrieme.data.id])).ok, "a folder cannot move into its own subtree");
  ok(!(await action("deplacerDossier", [niveaux[1], niveaux[1]])).ok, "a folder cannot move into itself");
  ok(!(await action("modifierDossier", [racine.data.id, "Piraté"], bobCookie)).ok, "other member cannot rename someone's folder");
  ok(!(await action("supprimerDossier", [racine.data.id], bobCookie)).ok, "other member cannot delete someone's folder");

  await query(`insert into document (storage_name, original_name, mime, taille, uploaded_by)
    values (repeat('a',32),'plan.pdf','application/pdf',10,$1) returning id`, [alice]);
  const [{ id: planId }] = await query<{ id: number }>("select id from document where storage_name=repeat('a',32)");
  ok((await action("classerDocument", [planId, niveaux[1]])).ok, "uploader files a document in a folder");
  ok(!(await action("classerDocument", [planId, null], bobCookie)).ok, "other member cannot move someone's document");
  ok(!(await action("classerDocument", [planId, 999999])).ok, "unknown folder refused");
  ok((await query("select 1 from document where id=$1 and folder_id=$2 and subject_id=$3", [planId, niveaux[1], maths.id])).length === 1,
    "document takes the subject of its folder");

  const envoi = new FormData();
  envoi.set("fichier", new File([new Uint8Array(pdf)], "dans-dossier.pdf", { type: "application/pdf" }));
  envoi.set("dossier", String(niveaux[2]));
  const televerse = await fetch(base + "/api/documents/upload", { method: "POST", headers: { ...auth, origin: base }, body: envoi });
  const televerseJson = await televerse.json();
  ok(televerse.ok && (await query("select 1 from document where id=$1 and folder_id=$2", [televerseJson.id, niveaux[2]])).length === 1,
    "upload lands in the chosen folder");
  const mauvais = new FormData();
  mauvais.set("fichier", new File([new Uint8Array(pdf)], "x.pdf", { type: "application/pdf" }));
  mauvais.set("dossier", "999999");
  ok(!(await fetch(base + "/api/documents/upload", { method: "POST", headers: { ...auth, origin: base }, body: mauvais })).ok,
    "upload into an unknown folder is refused");

  const pageDossier = await fetch(base + `/documents?dossier=${niveaux[1]}`, { headers: auth });
  ok(pageDossier.ok && (await pageDossier.text()).includes("plan.pdf"), "folder page renders and lists its documents");

  ok((await action("deplacerDossier", [niveaux[2], racine.data.id])).ok, "folder moves up a level");
  ok((await action("supprimerDossier", [niveaux[1]])).ok, "owner deletes a folder");
  ok((await query("select 1 from document where id=$1 and folder_id is not distinct from $2", [planId, racine.data.id])).length === 1,
    "deleting a folder lifts its documents to the parent");
  ok((await query("select 1 from dossier where id=$1 and parent_id=$2", [niveaux[2], racine.data.id])).length === 1,
    "deleting a folder lifts its subfolders to the parent");
  await query("update app_user set role='admin' where id=$1", [bob]);
  ok((await action("modifierDossier", [racine.data.id, "Cours (maths)"], bobCookie)).ok, "admin can rename any folder");

  // Paquets : un paquet rangé dans un dossier prend la matière du dossier.
  const [physique] = await query<{ id: number }>("select id from subject where legacy='Physique'");
  const dossierPaquets = await action("creerDossier", ["deck", null, "Optique", String(physique.id)]);
  const sousPaquets = await action("creerDossier", ["deck", dossierPaquets.data.id, "Lentilles"]);
  ok(dossierPaquets.ok && sousPaquets.ok, "deck folders are created");
  ok((await action("classerPaquet", [deck.id, sousPaquets.data.id])).ok, "deck owner files a deck in a folder");
  ok((await query("select 1 from deck where id=$1 and folder_id=$2 and subject_id=$3", [deck.id, sousPaquets.data.id, physique.id])).length === 1,
    "deck follows the subject of its folder");
  ok(!(await action("classerPaquet", [deck.id, racine.data.id])).ok, "a deck cannot go in a document folder");
  ok((await action("changerMatierePaquet", [deck.id, String(maths.id)])).ok, "deck can change subject");
  ok((await query("select 1 from deck where id=$1 and folder_id is null", [deck.id])).length === 1,
    "changing subject takes the deck out of a folder of another subject");
  await action("classerPaquet", [deck.id, sousPaquets.data.id]);
  ok((await action("modifierDossier", [dossierPaquets.data.id, "Optique", String(maths.id)])).ok, "root deck folder changes subject");
  ok((await query("select 1 from deck d join dossier f on f.id=d.folder_id where d.id=$1 and d.subject_id=$2 and f.subject_id=$2", [deck.id, maths.id])).length === 1,
    "subject change cascades to subfolders and decks");
  const page = await (await fetch(base + "/fiches", { headers: auth })).text();
  ok(page.includes("Optique"), "deck catalogue renders folders");
  await query("update app_user set role='member' where id=$1", [bob]);

  const image = Buffer.from([137,80,78,71,13,10,26,10]);
  const apkg = await ecrireApkg("Schémas", [{ recto: "![](figure.png)", verso: "$x$" }], new Map([["figure.png", image]]));
  const fd = new FormData(); fd.set("apkg", new File([new Uint8Array(apkg)], "test.apkg")); fd.set("matiere", "");
  const imp = await fetch(base + "/api/fiches/import", { method: "POST", headers: { ...auth, origin: base }, body: fd });
  const imported = await imp.json();
  ok(imp.ok && imported.images === 1, "Anki import stores images");
  const [meta] = await query<{ taille: number; mime: string }>("select taille,mime from card_image");
  ok(meta.taille === image.length && meta.mime === "image/png", "imported image metadata reflects disk bytes");
  const exp = await fetch(base + `/api/fiches/export/${imported.slug}`, { headers: auth });
  const exported = await lireApkg(Buffer.from(await exp.arrayBuffer()));
  ok(exported.medias.size === 1 && exported.notes[0].recto.includes("anki-media:"), "Anki export includes referenced image bytes");
  const [importe] = await query<{ id: number }>("select id from deck where slug=$1", [imported.slug]);
  const [avantMaj] = await query<{ id: number; anki_guid: string }>("select id, anki_guid from card where deck_id=$1", [importe.id]);
  const majApkg = await ecrireApkg("Schémas", [
    { recto: "![](figure.png) modifié", verso: "$x$", guid: avantMaj.anki_guid },
    { recto: "Nouvelle", verso: "carte" },
  ], new Map([["figure.png", image]]));
  const fdMaj = new FormData(); fdMaj.set("apkg", new File([new Uint8Array(majApkg)], "maj.apkg")); fdMaj.set("deck", String(importe.id));
  const maj = await fetch(base + "/api/fiches/import", { method: "POST", headers: { ...auth, origin: base }, body: fdMaj });
  const bilan = await maj.json();
  ok(maj.ok && bilan.ajoutees === 1 && bilan.modifiees === 1, `Anki update matches cards by GUID (${JSON.stringify(bilan)})`);
  ok((await query("select 1 from card where id=$1 and recto like '%modifié'", [avantMaj.id])).length === 1, "Anki update keeps the card id");
  ok((await query("select 1 from card_image")).length === 1, "Anki update reuses identical images");
  ok((await query("select 1 from card_revision where card_id=$1 and motif='Mise à jour depuis Anki'", [avantMaj.id])).length === 1,
    "Anki update records a revision");
  const like = await action("aimerPaquet", [importe.id, true]);
  ok(like.ok && like.data.likes === 1 && like.data.aime, "deck can be liked");
  ok((await action("aimerPaquet", [importe.id, true])).data.likes === 1, "liking twice counts once");
  ok((await action("aimerPaquet", [importe.id, false])).data.likes === 0, "deck can be unliked");
  const pageFiches = await (await fetch(base + "/fiches", { headers: auth })).text();
  ok(pageFiches.includes("Récemment ajoutés") && pageFiches.includes("Suivis"), "fiches page shows recent and followed sections");
  // Notifications : web app, préférences, abonnement, flash du jour.
  const manifeste = await (await fetch(base + "/manifest.webmanifest")).json();
  ok(manifeste.display === "standalone" && manifeste.icons.length >= 2, "web app manifest is served");
  ok((await fetch(base + "/sw.js")).ok, "service worker is served");
  const flashPage = await (await fetch(base + "/flash", { headers: auth })).text();
  ok(!flashPage.includes('"digest":'), "flash page renders");
  const prefs = await action("definirPrefsNotif", [{ flash: true }]);
  ok(prefs.ok && prefs.data.flash && prefs.data.devoirs, "member opts in to the daily flash");
  ok((await query("select 1 from notif_pref where user_id=$1 and flash_repondu", [alice])).length === 1, "flash answer is remembered");
  const { createECDH } = await import("node:crypto");
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  const abo = { endpoint: "https://127.0.0.1:9/push/test", keys: { p256dh: ecdh.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") } };
  ok((await action("enregistrerAbonnement", [abo, "Test · app"])).ok, "push subscription is stored");
  ok(!(await action("enregistrerAbonnement", [{ endpoint: "http://insecure.invalid", keys: abo.keys }, "x"])).ok, "non-https push endpoint is refused");
  const [flashDeck] = await query<{ id: number }>(`insert into deck(slug,titre,matiere,chapitre,created_by)
    values ('flash-test','Flash test','Maths','Analyse',$1) returning id`, [alice]);
  const flashCartes = await query<{ id: number }>(`insert into card(deck_id,recto,verso,author_id)
    values ($1,'Flash A','A',$2),($1,'Flash B','B',$2) returning id`, [flashDeck.id, alice]);
  await query("insert into deck_subscription(user_id,deck_id) values ($1,$2)", [alice, flashDeck.id]);
  const flash1 = await prochaineCarte(alice, null);
  ok(flash1 !== null, "flash draws a card across followed decks");
  const flash2 = await prochaineCarte(alice, null, [flash1!.card_id]);
  ok(flash2 !== null && flash2.card_id !== flash1!.card_id, "flash never repeats a card in the same session");
  ok((await prochaineCarte(alice, flashDeck.id, flashCartes.map(c => c.id))) === null, "excluded cards are skipped");
  const suivanteFlash = await action("carteSuivante", [null, [flash1!.card_id]]);
  ok(suivanteFlash.ok && suivanteFlash.data?.paquet, "flash session action returns a card with its deck title");
  const notifs = await import("../src/lib/notifications");
  const maintenant = new Date();
  // 11 h ou 12 h à Paris. Même la nuit, déclencher l'envoi fictif avant
  // de contrôler son échec, puis poursuivre les tests du navigateur.
  maintenant.setUTCHours(10, 0, 0, 0);
  const heureParis = notifs.partiesParis(maintenant).h;
  const autreHeure = heureParis === 12 ? 13 : 12;
  await query("update notif_pref set flash_heure=$2 where user_id=$1", [alice, autreHeure]);
  await notifs.tic(maintenant);
  ok((await query("select 1 from notif_envoi where user_id=$1 and genre='flash'", [alice])).length === 0, "daily reminder waits for the chosen hour");
  ok((await action("definirPrefsNotif", [{ flash_heure: 99 }])).data.flash_heure === autreHeure, "out-of-range reminder hour is ignored");
  await query("update notif_pref set flash_heure=$2 where user_id=$1", [alice, heureParis]);
  await notifs.tic(maintenant);
  await notifs.tic(maintenant);
  ok((await query("select 1 from notif_envoi where user_id=$1 and genre='flash'", [alice])).length === 1, "daily reminder is sent once at the chosen hour");
  ok((await query<{ echecs: number }>("select echecs from push_abonnement where endpoint=$1", [abo.endpoint]))[0]?.echecs >= 1, "unreachable push endpoint counts a failure");
  if (process.env.TEST_BROWSER === "1") {
    await query("insert into card(deck_id,recto,verso,author_id) values ($1,'Calculer $2+2$','$4$',$2)", [deck.id, alice]);
    const [longues] = await query<{ id: number }>(`insert into deck(slug,titre,matiere,chapitre,created_by)
      values ('longues','Cartes longues','Maths','Analyse',$1) returning id`, [alice]);
    await query(`insert into card(deck_id,recto,verso,author_id)
      select $1, 'Question ' || i || repeat(' Énoncé de plusieurs lignes.', 32), repeat(' Réponse détaillée.', 32), $2
      from generate_series(1,2) i`, [longues.id, alice]);
    await query("insert into deck_subscription(user_id,deck_id) values ($1,$2)", [alice, longues.id]);
    const [trous] = await query<{ id: number }>(`insert into deck(slug,titre,matiere,chapitre,created_by)
      values ('trous','Trous','Maths','Analyse',$1) returning id`, [alice]);
    await query(`insert into card(deck_id,recto,verso,author_id) values
      ($1,'Théorème de {{c1::Rolle}} : f({{c2::a}}) = f({{c3::b}})','(vide)',$2)`, [trous.id, alice]);
    await query("insert into deck_subscription(user_id,deck_id) values ($1,$2)", [alice, trous.id]);
    const [formules] = await query<{ id: number }>(`insert into deck(slug,titre,matiere,chapitre,created_by)
      values ('formules','Formules','Maths','Analyse',$1) returning id`, [alice]);
    await query("insert into card(deck_id,recto,verso,author_id) values ($1,$2,'(vide)',$3)",
      [formules.id, String.raw`$S={{c1::\frac{n(n+1)}{2}}}$ et $P={{c1::\prod_{i=1}^{n}x_i}}$.
$$\begin{pmatrix}a_{11}&a_{12}&a_{13}&a_{14}&a_{15}&a_{16}&a_{17}&a_{18}\\a_{21}&a_{22}&a_{23}&a_{24}&a_{25}&a_{26}&a_{27}&a_{28}\end{pmatrix}$$`, alice]);
    await query("insert into deck_subscription(user_id,deck_id) values ($1,$2)", [alice, formules.id]);
    const { browserCheck } = await import("./browser-check");
    await browserCheck(base, token);
  }
  console.log(`Completed ${assertions} integration assertions.`);
} catch (err) { console.error(logs); throw err; }
finally {
  if (serveur && serveur.exitCode === null) { serveur.kill("SIGTERM"); await once(serveur, "exit"); }
  await pool.end();
  await admin.query(`drop schema if exists ${schema} cascade`);
  await admin.end();
  await rm(stockage, { recursive: true, force: true });
}
