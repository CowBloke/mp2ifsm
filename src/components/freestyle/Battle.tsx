"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BEATS, trouverBeat, type Beat } from "@/lib/freestyle/beats";
import type { EtatBattle } from "@/lib/freestyle/serveur";
import { publierFreestyle } from "@/lib/actions-freestyle";
import { Ecoute, IconeLecture } from "./Ecoute";
import { envoyerPrise } from "./envoi";
import { arreterLecteur, basculer, jouer, useLecteur } from "./lecteur";
import { duree } from "./Liste";
import { chargerBeat, contexteAudio, fermerAudio, ouvrirAudio, type Prise } from "./moteur";
import { Casque, Reglages, type ValeursReglages } from "./Reglages";
import { Scene } from "./Scene";

/*
 * Battle : jusqu'à 4 joueurs, chacun sur son téléphone (dans des pièces
 * séparées), même beat et mêmes mots. L'hôte règle puis lance ; le beat
 * part au même instant chez tous ceux qui sont prêts. À la fin, chacun
 * entend les prises des autres. L'état est interrogé toutes les ~1,5 s.
 */

type Local =
  | { e: "salon" }
  | { e: "scene"; ctx: AudioContext; buffer: AudioBuffer; dans: number; cle: number }
  | { e: "ecoute"; ctx: AudioContext; buffer: AudioBuffer; prise: Prise }
  | { e: "fini" };

export function Battle({ code, initial, beatsPerso }: { code: string; initial: EtatBattle; beatsPerso: Beat[] }) {
  const [etat, setEtat] = useState(initial);
  const [perso, setPerso] = useState(beatsPerso);
  const [local, setLocal] = useState<Local>({ e: "salon" });
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [audioPret, setAudioPret] = useState(false);
  // Écart d'horloge serveur − navigateur, gardé sur l'aller-retour le plus court.
  const horloge = useRef({ ecart: initial.maintenant - Date.now(), rtt: Infinity });
  const lance = useRef(false);

  const appliquer = useCallback((e: EtatBattle, envoyeA: number) => {
    const recu = Date.now();
    const rtt = recu - envoyeA;
    if (rtt < horloge.current.rtt + 20) horloge.current = { ecart: e.maintenant - (envoyeA + recu) / 2, rtt: Math.min(rtt, horloge.current.rtt) };
    setEtat(e);
  }, []);

  const action = useCallback(async (corps: object) => {
    setErreur(null);
    const t = Date.now();
    const r = await fetch(`/api/freestyle/battles/${code}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps),
    });
    const d = await r.json().catch(() => ({ erreur: "Erreur réseau" }));
    if (!r.ok) { setErreur(d.erreur ?? "Erreur"); return; }
    appliquer(d, t);
  }, [code, appliquer]);

  const moi = etat.joueurs.find((j) => j.id === etat.moi.id);
  const tousEnvoyes = etat.joueurs.every((j) => j.freestyle);

  useEffect(() => {
    let arret = false;
    let minuteur: ReturnType<typeof setTimeout>;
    const tic = async () => {
      if (!document.hidden) {
        const t = Date.now();
        try {
          const r = await fetch(`/api/freestyle/battles/${code}`, { cache: "no-store" });
          if (r.ok && !arret) appliquer(await r.json(), t);
        } catch { /* prochain passage */ }
      }
      if (!arret) minuteur = setTimeout(tic, etat.depart && tousEnvoyes ? 6000 : 1500);
    };
    minuteur = setTimeout(tic, 1500);
    return () => { arret = true; clearTimeout(minuteur); };
  }, [code, appliquer, etat.depart, tousEnvoyes]);

  useEffect(() => () => { fermerAudio(); arreterLecteur(); }, []);

  // Le beat choisi par l'hôte, préchargé dès que le micro est ouvert.
  useEffect(() => {
    const ctx = contexteAudio();
    if (audioPret && ctx) chargerBeat(ctx, etat.beat).catch(() => {});
  }, [audioPret, etat.beat]);

  // Lancement par l'hôte : départ commun pour ceux qui sont prêts.
  useEffect(() => {
    if (!etat.depart || lance.current || local.e !== "salon" || !audioPret || moi?.freestyle) return;
    const dans = (etat.depart - (Date.now() + horloge.current.ecart)) / 1000;
    if (dans < -1) return; // trop tard : bouton « Lancer mon tour »
    lance.current = true;
    const ctx = contexteAudio();
    if (!ctx) return;
    chargerBeat(ctx, etat.beat).then((buffer) => {
      const reste = (etat.depart! - (Date.now() + horloge.current.ecart)) / 1000;
      setLocal({ e: "scene", ctx, buffer, dans: Math.max(0.2, reste), cle: Date.now() });
    });
  }, [etat.depart, etat.beat, audioPret, local.e, moi?.freestyle]);

  // Le beat perso de l'hôte peut être plus récent que la liste chargée ici.
  const connus = etat.beatPerso && !perso.some((b) => b.cle === etat.beatPerso!.cle) ? [etat.beatPerso, ...perso] : perso;
  const beat = trouverBeat(etat.beat, connus) ?? BEATS[0];

  async function ouvrir() {
    const ctx = await ouvrirAudio();
    await chargerBeat(ctx, etat.beat);
    setAudioPret(true);
    if (!etat.depart) await action({ t: "pret" });
  }

  async function seul() {
    const ctx = await ouvrirAudio();
    setAudioPret(true);
    lance.current = true;
    const buffer = await chargerBeat(ctx, etat.beat);
    setLocal({ e: "scene", ctx, buffer, dans: 0.3, cle: Date.now() });
  }

  async function envoyer(prise: Prise, decalage: number) {
    setEnvoi(true);
    setErreur(null);
    try {
      await envoyerPrise(prise, decalage, { battle: code });
      setLocal({ e: "fini" });
      const t = Date.now();
      const r = await fetch(`/api/freestyle/battles/${code}`, { cache: "no-store" });
      if (r.ok) appliquer(await r.json(), t);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Envoi impossible");
    } finally { setEnvoi(false); }
  }

  if (local.e === "scene") {
    return (
      <Scene key={local.cle} ctx={local.ctx} beat={beat} buffer={local.buffer} mesures={etat.mesures} mots={etat.mots}
             dansSecondes={local.dans}
             onPrise={(prise) => setLocal({ e: "ecoute", ctx: local.ctx, buffer: local.buffer, prise })} />
    );
  }

  if (local.e === "ecoute") {
    const { ctx, buffer, prise } = local;
    return (
      <Ecoute ctx={ctx} beat={beat} buffer={buffer} mesures={etat.mesures} prise={prise}>
        {(decalage) => (
          <div className="fs-actions">
            <button type="button" className="bouton-principal" disabled={envoi} onClick={() => envoyer(prise, decalage)}>
              {envoi ? "Mixage…" : "Envoyer"}
            </button>
            <div className="fs-actions__ligne">
              <button type="button" className="lien-discret" disabled={envoi}
                      onClick={() => setLocal({ e: "scene", ctx, buffer, dans: 0.3, cle: Date.now() })}>
                Refaire
              </button>
            </div>
            {erreur && <p role="alert" className="text-[14px] font-medium text-[var(--destructive)]">{erreur}</p>}
          </div>
        )}
      </Ecoute>
    );
  }

  const valeurs: ValeursReglages = { theme: etat.theme, beat: etat.beat, mesures: etat.mesures };

  return (
    <div className="page-stack">
      <section className="fs-code">
        <span className="etiquette">Code</span>
        <button type="button" className="fs-code__valeur" aria-label={`Partager le code ${code}`}
                onClick={() => partager(code)}>{code}</button>
      </section>

      <section>
        <ul className="fs-joueurs">
          {etat.joueurs.map((j) => (
            <Joueur key={j.id} j={j} hote={j.id === etat.hote} lance={!!etat.depart}
                    estMoi={j.id === moi?.id} />
          ))}
          {Array.from({ length: Math.max(0, 4 - etat.joueurs.length) }, (_, i) => (
            <li key={`v${i}`} className="fs-joueur fs-joueur--vide" aria-hidden="true" />
          ))}
        </ul>
        {etat.depart && etat.joueurs.filter((j) => j.freestyle).length > 1 && (
          <ToutEcouter ids={etat.joueurs.filter((j) => j.freestyle).map((j) => j.freestyle!.id)} />
        )}
      </section>

      {!etat.moi.membre ? (
        etat.joueurs.length < 4 && !etat.depart && (
          <button type="button" className="bouton-principal" onClick={() => action({ t: "rejoindre" })}>Rejoindre</button>
        )
      ) : !etat.depart ? (
        <>
          <Reglages valeurs={valeurs} perso={connus} moi={etat.moi.id}
                    setPerso={etat.moi.hote ? setPerso : undefined}
                    onChange={etat.moi.hote ? (p) => {
                      setEtat((e) => ({ ...e, ...p }));
                      action({ t: "reglages", ...p });
                    } : undefined} />
          {!audioPret || !moi?.pret ? (
            <Casque onPret={ouvrir} libelle="Prêt" />
          ) : etat.moi.hote ? (
            <button type="button" className="bouton-principal fs-go" onClick={() => action({ t: "lancer" })}>Lancer</button>
          ) : (
            <p className="fs-statut">En attente de l’hôte</p>
          )}
        </>
      ) : !moi?.freestyle && local.e !== "fini" ? (
        <Casque onPret={seul} libelle="Lancer mon tour" />
      ) : null}
      {erreur && <p role="alert" className="text-[14px] font-medium text-[var(--destructive)]">{erreur}</p>}
    </div>
  );
}

function Joueur({ j, hote, lance, estMoi }: {
  j: EtatBattle["joueurs"][number]; hote: boolean; lance: boolean; estMoi: boolean;
}) {
  const lecteur = useLecteur();
  const f = j.freestyle;
  const actif = f && lecteur.id === f.id;
  const [publie, setPublie] = useState(f?.publie ?? false);
  useEffect(() => setPublie(f?.publie ?? false), [f?.publie]);
  return (
    <li className="fs-joueur" data-actif={actif || undefined}>
      <span className="fs-joueur__avatar" aria-hidden="true">{j.nom.slice(0, 1).toUpperCase()}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-semibold">{j.nom}{hote && <span className="fs-badge ml-2">Hôte</span>}</span>
        {!f && (
          <span className="block text-[13px] text-[var(--muted-foreground)]">
            {lance ? "Au micro…" : j.pret ? "Prêt" : "…"}
          </span>
        )}
        {f && <span className="block text-[13px] text-[var(--muted-foreground)] tabular">{duree(f.dureeMs)}</span>}
      </span>
      {f && estMoi && (
        <button type="button" className="puce shrink-0" aria-pressed={publie}
                onClick={async () => { const v = !publie; setPublie(v); const r = await publierFreestyle(f.id, v); if (!r.ok) setPublie(!v); }}>
          {publie ? "Publié" : "Publier"}
        </button>
      )}
      {f && (
        <button type="button" className="fs-play fs-play--petit"
                onClick={() => basculer(f.id)}
                aria-label={actif && lecteur.lecture ? "Pause" : `Écouter ${j.nom}`}>
          <IconeLecture pause={!!actif && lecteur.lecture} />
        </button>
      )}
    </li>
  );
}

function ToutEcouter({ ids }: { ids: number[] }) {
  return (
    <button type="button" className="lien-discret mt-2" onClick={() => jouer(ids[0], ids.slice(1))}>
      Tout écouter
    </button>
  );
}

async function partager(code: string) {
  const url = `${location.origin}/divertissement/freestyle/battle/${code}`;
  try {
    if (navigator.share) await navigator.share({ title: "MP2I Freestyle", url });
    else await navigator.clipboard.writeText(url);
  } catch { /* annulé */ }
}
