import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

export async function browserCheck(base: string, token: string) {
  const captures = process.env.CAPTURES ?? "/tmp";
  const profile = await mkdtemp("/tmp/mp2-browser-");
  const browser = spawn(process.env.CHROMIUM_BIN ?? "/usr/bin/chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--no-first-run",
    "--no-default-browser-check", "--remote-debugging-port=4262", "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  let ws: WebSocket | undefined;
  try {
    let target: { webSocketDebuggerUrl: string } | undefined;
    for (let i = 0; i < 100; i++) {
      try { target = (await (await fetch("http://127.0.0.1:4262/json")).json()).find((t: { type: string; url: string }) => t.type === "page" && t.url === "about:blank"); if (target) break; } catch {}
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(target, "Chromium startup");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => { ws!.onopen = () => resolve(); ws!.onerror = reject; });
    let id = 0;
    const pending = new Map<number, { resolve: (r: any) => void; reject: (e: unknown) => void }>();
    ws.onmessage = event => {
      const result = JSON.parse(String(event.data));
      if (result.id && pending.has(result.id)) {
        const p = pending.get(result.id)!; pending.delete(result.id);
        if (result.error) p.reject(result.error); else p.resolve(result.result);
      }
    };
    function send(method: string, params: Record<string, unknown> = {}): Promise<any> {
      return new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); ws!.send(JSON.stringify({ id: key, method, params })); });
    }
    async function evaluate(expression: string) {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    }
    async function until(expression: string) {
      for (let i = 0; i < 100; i++) {
        if (await evaluate(`!!document.body && !!(${expression})`)) return;
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error(`Browser timed out: ${expression}; ${await evaluate("JSON.stringify({url: location.href, body: document.body.innerText.slice(0, 1200)})")}`);
    }
    await send("Page.enable");
    await send("Network.setCookie", { name: "mp2_session", value: token, url: base, httpOnly: true, sameSite: "Lax" });
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send("Page.navigate", { url: base + "/" });
    await until('document.body.innerText.includes("Bonjour") || document.body.innerText.includes("Bonsoir") || document.body.innerText.includes("Bonne nuit")');
    await until('!!document.querySelector(\'a[href^="/fiches"]\') && !document.querySelector(".skeleton")');
    assert.ok(await evaluate('document.documentElement.scrollWidth <= 390'), "dashboard fits mobile viewport");
    assert.ok(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() !== ""'),
      "shared tweakcn tokens are loaded");
    assert.ok(await evaluate('/Geist/.test(getComputedStyle(document.body).fontFamily)'), "Geist is the body font");
    async function capture(nom: string) {
      const image = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      await writeFile(`${captures}/mp2i-portal-${nom}.png`, Buffer.from(image.data, "base64"));
    }
    await capture("dashboard");
    // Changer de format sans recharger reproduit une rotation et la variation
    // de hauteur des barres de Safari. Chromium ne fournit pas d'encoche.
    assert.ok(await evaluate('document.querySelector("meta[name=viewport]").content.includes("viewport-fit=cover")'));
    for (const [width, height, haut, cote, bas] of [
      [320, 568, 0, 0, 0], [393, 852, 59, 0, 34], [393, 704, 59, 0, 34],
      [568, 320, 0, 0, 0], [852, 393, 0, 59, 21], [1280, 800, 0, 0, 0],
    ]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
      const correct = await evaluate(`(async () => {
        const racine = document.documentElement;
        racine.style.setProperty("--safe-top", "${haut}px");
        racine.style.setProperty("--safe-bottom", "${bas}px");
        racine.style.setProperty("--safe-left", "${cote}px");
        racine.style.setProperty("--safe-right", "${cote}px");
        await document.fonts.ready;
        const liens = [...document.querySelectorAll(".bottom-nav a")];
        return innerWidth === ${width} && racine.scrollWidth <= innerWidth && document.querySelector("h1").getBoundingClientRect().top >= ${haut}
          && liens.length === 5 && liens.every(lien => {
            const r = lien.getBoundingClientRect();
            const texte = lien.querySelector(".bottom-nav__label").getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && r.left >= ${cote}
              && r.right <= innerWidth - ${cote} && r.bottom <= innerHeight - ${bas}
              && texte.left >= r.left - 1 && texte.right <= r.right + 1
              && lien.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
          });
      })()`);
      assert.ok(correct, `navigation et marges à ${width} × ${height}`);
    }
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    console.log("PASS cinq liens accessibles en portrait, en paysage et sur ordinateur");
    // Ralentir uniquement les requêtes vers Documents, préchargement compris.
    // Tant que la réponse manque, la sélection visuelle et la page courante
    // ont des rôles différents. Une nouvelle page rétablit le fetch normal.
    const attente = await send("Page.addScriptToEvaluateOnNewDocument", { source: `{
      const charger = window.fetch;
      const patienter = new Promise(r => { window.ouvrirDocuments = r; });
      window.fetch = async (entree, ...args) => {
        const url = new URL(entree instanceof Request ? entree.url : entree, location.href);
        if (url.pathname === "/documents") await patienter;
        return charger.call(window, entree, ...args);
      };
    }` });
    await send("Page.navigate", { url: base + "/fiches/integration" });
    await until(`window.ouvrirDocuments && document.querySelector('.bottom-nav a[href="/fiches"][aria-current="page"]')`);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: attente.identifier });
    await evaluate('new Promise(r => setTimeout(r, 500))');
    await evaluate(`document.querySelector('.bottom-nav a[href="/documents"]').click()`);
    await until(`document.querySelector('.bottom-nav a[href="/documents"] [data-glass-highlight]')`);
    await evaluate('new Promise(r => setTimeout(r, 1000))');
    assert.ok(await evaluate(`location.pathname === "/fiches/integration"
      && document.querySelector('.bottom-nav [aria-current="page"]').pathname === "/fiches"
      && document.querySelector("[data-glass-highlight]").parentElement.pathname === "/documents"`),
      "la lentille reste à destination pendant le chargement");
    await evaluate("window.ouvrirDocuments()");
    await until(`location.pathname === "/documents" && document.querySelector('.bottom-nav a[href="/documents"][aria-current="page"]')`);
    console.log("PASS sélection immédiate et page courante pendant une navigation lente");
    for (const [chemin, nom, texte] of [
      ["/fiches", "fiches", "Fiches"], ["/documents", "documents", "Documents"],
      ["/divertissement", "divertissement", "Divertissement"],
      ["/marche", "marche", "Marché"], ["/colles", "colles", "Colles"],
    ]) {
      await send("Page.navigate", { url: base + chemin });
      await until(`document.querySelector("h1")?.innerText === "${texte}" && !document.querySelector(".skeleton")`);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= 390'), `${nom} fits mobile viewport`);
      await capture(nom);
      if (chemin === "/divertissement") {
        await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 568, deviceScaleFactor: 1, mobile: true });
        assert.ok(await evaluate(`(async () => {
          await document.fonts.ready;
          const lien = document.querySelector('.bottom-nav a[aria-current="page"]');
          const nom = lien.querySelector('.bottom-nav__label').getBoundingClientRect();
          const zone = lien.getBoundingClientRect();
          return innerWidth === 320 && lien.pathname === '/divertissement' && nom.width > 0
            && nom.left >= zone.left && nom.right <= zone.right && zone.right <= innerWidth;
        })()`), "Divertissement actif tient à 320 px");
        await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      }
    }
    // Les formulaires de création s'ouvrent dans une fenêtre modale.
    await send("Page.navigate", { url: base + "/fiches" });
    await until('!!document.querySelector(\'button[aria-haspopup="dialog"]\') && !document.querySelector(".skeleton")');
    await evaluate('new Promise(r => setTimeout(r, 500))');
    await evaluate(`document.querySelector('button[aria-haspopup="dialog"]').click()`);
    await until('document.querySelector("dialog")?.open === true');
    await evaluate(`Array.from(document.querySelectorAll("dialog button")).find(b => b.textContent === "Nouveau dossier").click()`);
    await until('!!document.querySelector("dialog input[aria-label=\\"Nom du dossier\\"]")');
    await evaluate('new Promise(r => setTimeout(r, 400))'); // fin de l'animation d'entrée
    assert.ok(await evaluate('document.querySelector("dialog").getBoundingClientRect().bottom <= innerHeight + 1'),
      "creation dialog sits inside the viewport");
    assert.ok(await evaluate('document.documentElement.scrollWidth <= 390'), "creation dialog fits mobile viewport");
    await capture("creation");
    console.log("PASS creation forms open in a modal dialog");
    await send("Page.navigate", { url: base + "/marche" });
    await until('!!document.querySelector(\'a[href^="/marche/"]:not([href="/marche/classement"])\')');
    const premier = await evaluate('document.querySelector(\'a[href^="/marche/"]:not([href="/marche/classement"])\').href');
    await send("Page.navigate", { url: premier });
    await until('document.body.innerText.includes("Montant") || document.body.innerText.includes("gagnante")');
    assert.ok(await evaluate('document.documentElement.scrollWidth <= 390'), "market page fits mobile viewport");
    await capture("pari");
    console.log("PASS mobile pages fit the viewport");
    // Le thème se règle depuis le profil (avatar de l'accueil).
    await send("Page.navigate", { url: base + "/profil" });
    await until(`!!document.querySelector('button[aria-label^="Activer le mode "]') && !document.querySelector(".skeleton")`);
    // Laisser React hydrater le bouton avant de cliquer.
    await evaluate('new Promise(r => setTimeout(r, 500))');
    const initialDark = await evaluate('document.documentElement.classList.contains("dark")');
    const expectedDark = !initialDark;
    await evaluate(`document.querySelector('button[aria-label^="Activer le mode "]').click()`);
    await until(`document.documentElement.classList.contains("dark") === ${expectedDark}`);
    await send("Page.reload");
    await until(`document.documentElement.classList.contains("dark") === ${expectedDark} && !!document.querySelector('button[aria-pressed="${expectedDark}"]')`);
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("meta[name=theme-color]"), m => m.content)'),
      [expectedDark ? "#111111" : "#f9f9f9"], "une seule couleur pour la barre du navigateur après rechargement");
    await capture("profil");
    await send("Page.navigate", { url: base + "/marche" });
    await until('document.body.innerText.includes("Proposer un pari")');
    await evaluate('new Promise(r => setTimeout(r, 500))');
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Proposer un pari')).click()`);
    await until('document.body.innerText.includes("Envoyer pour validation")');
    assert.ok(await evaluate('document.documentElement.scrollWidth <= 390'), "proposal form fits mobile viewport");
    console.log("PASS theme toggle, reload persistence and mobile proposal form");
    await send("Page.navigate", { url: base + "/fiches/integration/reviser" });
    await until('document.body.innerText.includes("Afficher la réponse")');
    await send("Emulation.setDeviceMetricsOverride", { width: 568, height: 320, deviceScaleFactor: 1, mobile: true });
    assert.ok(await evaluate(`document.querySelector(".revision-face").getBoundingClientRect().bottom
      <= document.querySelector(".revision-commandes").getBoundingClientRect().top`), "la réponse ne masque pas la question");
    // Give React hydration a frame before dispatching keyboard shortcuts.
    await evaluate('new Promise(r => setTimeout(r, 500))');
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
    await until('document.body.innerText.includes("Difficile") && document.body.innerText.includes("Facile")');
    assert.ok(await evaluate(`(async () => {
      scrollTo(0, document.documentElement.scrollHeight);
      await new Promise(r => requestAnimationFrame(r));
      const notes = [...document.querySelectorAll(".revision-commandes .grid button")];
      const barre = document.querySelector(".bottom-nav").getBoundingClientRect();
      return notes.length === 4 && notes.every(b => {
        const r = b.getBoundingClientRect();
        return r.bottom <= barre.top && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      });
    })()`), "les quatre notes sont atteignables en paysage");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.ok(await evaluate('document.documentElement.scrollWidth <= 390'), "review fits mobile viewport");
    await capture("review");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "3", code: "Digit3", windowsVirtualKeyCode: 51 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "3", code: "Digit3", windowsVirtualKeyCode: 51 });
    await until('document.body.innerText.includes("Session terminée")');
    console.log("PASS Chromium mobile dashboard, space to reveal, 3 to review, session completion");

    // Deux questions plus hautes que l'écran. Ne pas attendre que la page
    // se stabilise pour contrôler la position du premier rendu de la seconde.
    await send("Emulation.setDeviceMetricsOverride", { width: 568, height: 320, deviceScaleFactor: 1, mobile: true });
    await send("Page.navigate", { url: base + "/fiches/longues/reviser" });
    await until(`location.pathname === "/fiches/longues/reviser"
      && (document.querySelector('.revision-commandes [aria-keyshortcuts="3"]')
        || document.querySelector(".revision-commandes .bouton-principal")?.click())`);
    await evaluate(`{
      const recto = document.querySelector(".revision-face");
      scrollTo(0, document.documentElement.scrollHeight);
      window.positionReponse = scrollY;
      function mesurer() {
        if (recto.isConnected) requestAnimationFrame(mesurer);
        else window.positionSuivante = scrollY;
      }
      requestAnimationFrame(mesurer);
      document.querySelector('.revision-commandes [aria-keyshortcuts="3"]').click();
    }`);
    await until('typeof window.positionSuivante === "number"');
    assert.ok(await evaluate(`window.positionReponse > innerHeight && window.positionSuivante === 0
      && document.querySelector(".revision-session .revision-face").clientHeight > innerHeight`),
      "la question suivante commence en haut dès la première image");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    console.log("PASS retour en haut dès la première image de la carte suivante");

    // Texte à trous : chaque appui dévoile un seul trou, tiré au hasard.
    await send("Page.navigate", { url: base + "/fiches/trous/reviser" });
    await until('document.body.innerText.includes("Révéler un mot · 3 restants")');
    await evaluate('new Promise(r => setTimeout(r, 500))');
    assert.ok(await evaluate('!document.body.innerText.includes("Rolle")'), "gaps start hidden");
    const appuyer = async () => {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
    };
    await appuyer();
    await until('document.querySelectorAll(".trou-revele").length === 1 && document.body.innerText.includes("2 restants")');
    await evaluate(`document.querySelector('.contenu-carte').click()`);
    await until('document.querySelectorAll(".trou-revele").length === 2 && document.body.innerText.includes("1 restant")');
    await evaluate('new Promise(r => setTimeout(r, 400))');  // fin du fondu d'apparition
    await capture("trous");
    await appuyer();
    await until('document.body.innerText.includes("Rolle") && document.body.innerText.includes("Difficile")');
    console.log("PASS cloze card reveals one random gap per press, then the grades");
    await send("Page.navigate", { url: base + "/fiches/formules/reviser" });
    await until('document.querySelectorAll(".trou-formule[data-trou]").length === 2');
    await evaluate('new Promise(r => setTimeout(r, 500))');
    assert.equal(await evaluate('document.querySelectorAll(".katex-error").length'), 0, "formula clozes compose without TeX errors");
    for (const width of [320, 390, 768]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: true });
      assert.ok(await evaluate(`document.documentElement.scrollWidth <= ${width}`), `math cards fit ${width}px`);
    }
    await appuyer();
    await until('document.querySelectorAll(".trou-formule.trou-revele").length === 1');
    assert.equal(await evaluate('document.querySelectorAll(".trou-formule.trou-revele .katex").length'), 1, "partial reveal keeps complete KaTeX layout");
    await appuyer();
    await until('document.body.innerText.includes("Difficile")');
    assert.equal(await evaluate('document.querySelectorAll(".katex-error").length'), 0, "revealed fractions and products stay valid");
    await capture("formules");
    console.log("PASS TeX clozes, progressive reveal, fractions, matrices and mobile overflow");

  } finally {
    ws?.close();
    if (browser.exitCode === null) { process.kill(-browser.pid!, "SIGTERM"); await once(browser, "exit"); }
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
}
