"use client";

import { useEffect, useRef, useState } from "react";
import { BEATS, urlBeat, type Beat } from "@/lib/freestyle/beats";
import { CHOIX_MESURES, THEMES, type ChoixTheme } from "@/lib/freestyle/mots";
import { supprimerBeat } from "@/lib/actions-freestyle";
import { Dialogue } from "../Dialogue";
import { AjoutBeat } from "./AjoutBeat";
import { IconeLecture } from "./Ecoute";

export type ValeursReglages = { theme: ChoixTheme; beat: string; mesures: number };

/*
 * Thème des mots, instrumentale et nombre de mesures. Sans `onChange`
 * (invité d'une battle), les choix de l'hôte s'affichent en lecture seule.
 * `perso` : les beats importés ou enregistrés par la classe ; `moi` peut
 * en ajouter (choisi aussitôt) et supprimer les siens.
 */
export function Reglages({ valeurs, onChange, perso, setPerso, moi }: {
  valeurs: ValeursReglages;
  onChange?: (v: Partial<ValeursReglages>) => void;
  perso: Beat[];
  setPerso?: (f: (l: Beat[]) => Beat[]) => void;
  moi: string;
}) {
  const lecteur = useRef<HTMLAudioElement | null>(null);
  const [ecoute, setEcoute] = useState<string | null>(null);
  const [ajout, setAjout] = useState(false);
  const [aSupprimer, setASupprimer] = useState<Beat | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const actif = !!onChange;
  const visibles = (l: Beat[]) => l.filter((b) => actif || b.cle === valeurs.beat);

  useEffect(() => () => lecteur.current?.pause(), []);

  function apercu(cle: string) {
    if (!lecteur.current) {
      lecteur.current = new Audio();
      lecteur.current.onended = () => setEcoute(null);
    }
    const a = lecteur.current;
    if (ecoute === cle) { a.pause(); setEcoute(null); return; }
    a.src = urlBeat(cle);
    a.play().catch(() => setEcoute(null));
    setEcoute(cle);
  }

  return (
    <div className="fs-reglages">
      <fieldset>
        <legend className="etiquette">Thème</legend>
        <div className="fs-puces">
          {THEMES.map((t) => (
            <button key={t.cle} type="button" className="puce" aria-pressed={valeurs.theme === t.cle}
                    disabled={!actif && valeurs.theme !== t.cle} onClick={() => onChange?.({ theme: t.cle })}>
              {t.nom}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="etiquette">Mesures</legend>
        <div className="fs-puces">
          {CHOIX_MESURES.map((n) => (
            <button key={n} type="button" className="puce tabular" aria-pressed={valeurs.mesures === n}
                    disabled={!actif && valeurs.mesures !== n} onClick={() => onChange?.({ mesures: n })}>
              {n}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="etiquette">Beat</legend>
        <ul className="fs-beats">
          {visibles(BEATS).map((b) => (
            <LigneBeat key={b.cle} b={b} choisi={valeurs.beat === b.cle} ecoute={ecoute === b.cle} actif={actif}
                       onApercu={() => apercu(b.cle)} onChoix={() => onChange?.({ beat: b.cle })} />
          ))}
        </ul>
        {(actif || visibles(perso).length > 0) && (
          <>
            <div className="fs-beats__titre">
              <span className="etiquette">Beats de la classe</span>
              {actif && setPerso && (
                <button type="button" className="lien-discret" onClick={() => { lecteur.current?.pause(); setEcoute(null); setAjout(true); }}>
                  + Ajouter
                </button>
              )}
            </div>
            <ul className="fs-beats">
              {visibles(perso).map((b) => (
                <LigneBeat key={b.cle} b={b} choisi={valeurs.beat === b.cle} ecoute={ecoute === b.cle} actif={actif}
                           onApercu={() => apercu(b.cle)} onChoix={() => onChange?.({ beat: b.cle })}
                           onSupprimer={actif && setPerso && b.perso?.auteurId === moi ? () => setASupprimer(b) : undefined} />
              ))}
            </ul>
          </>
        )}
      </fieldset>

      {ajout && setPerso && (
        <AjoutBeat onFermer={() => setAjout(false)} onAjout={(b) => {
          setPerso((l) => [b, ...l.filter((x) => x.cle !== b.cle)]);
          onChange?.({ beat: b.cle });
          setAjout(false);
        }} />
      )}
      {aSupprimer && setPerso && (
        <Dialogue titre={`Supprimer « ${aSupprimer.titre} » ?`} onFermer={() => { setASupprimer(null); setErreur(null); }}>
          <p className="mb-4 text-[14px] text-[var(--muted-foreground)]">Les freestyles déjà enregistrés dessus restent.</p>
          <button type="button" className="bouton-principal !bg-[var(--destructive)] !text-white"
                  onClick={async () => {
                    const b = aSupprimer;
                    const r = await supprimerBeat(b.perso!.id);
                    if (!r.ok) { setErreur(r.erreur); return; }
                    setPerso((l) => l.filter((x) => x.cle !== b.cle));
                    if (valeurs.beat === b.cle) onChange?.({ beat: BEATS[0].cle });
                    setASupprimer(null);
                  }}>
            Supprimer
          </button>
          {erreur && <p role="alert" className="mt-2 text-[14px] text-[var(--destructive)]">{erreur}</p>}
        </Dialogue>
      )}
    </div>
  );
}

function LigneBeat({ b, choisi, ecoute, actif, onApercu, onChoix, onSupprimer }: {
  b: Beat; choisi: boolean; ecoute: boolean; actif: boolean;
  onApercu: () => void; onChoix: () => void; onSupprimer?: () => void;
}) {
  return (
    <li className="fs-beat" data-choisi={choisi || undefined}>
      <button type="button" className="fs-beat__apercu" onClick={onApercu}
              aria-label={ecoute ? `Couper ${b.titre}` : `Écouter ${b.titre}`}>
        <IconeLecture pause={ecoute} />
      </button>
      <button type="button" className="fs-beat__choix" disabled={!actif} aria-pressed={choisi} onClick={onChoix}>
        <span className="block truncate text-[15px] font-semibold">{b.titre}</span>
        <span className="block truncate text-[13px] text-[var(--muted-foreground)]">
          {b.perso ? b.artiste : (
            <><a href={b.source} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{b.artiste}</a> · {b.licence}</>
          )}
        </span>
      </button>
      <span className="fs-beat__bpm tabular">{Math.round(b.bpm)}</span>
      {onSupprimer && (
        <button type="button" className="fs-beat__suppr" aria-label={`Supprimer ${b.titre}`} onClick={onSupprimer}>
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8"
               strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </svg>
        </button>
      )}
    </li>
  );
}

/** Le casque : sans lui, le micro reprend le beat. Le toucher ouvre le micro. */
export function Casque({ onPret, libelle = "C’est parti" }: { onPret: () => Promise<void>; libelle?: string }) {
  const [etat, setEtat] = useState<"repos" | "ouverture" | "refus" | "erreur">("repos");
  return (
    <div className="fs-casque">
      <svg viewBox="0 0 64 64" width="88" height="88" fill="none" stroke="currentColor" strokeWidth="3"
           strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 38v-6a20 20 0 0 1 40 0v6" />
        <rect x="8" y="36" width="12" height="18" rx="4" fill="currentColor" fillOpacity="0.12" />
        <rect x="44" y="36" width="12" height="18" rx="4" fill="currentColor" fillOpacity="0.12" />
      </svg>
      <h2 className="text-[22px] font-semibold">Casque branché ?</h2>
      <button type="button" className="bouton-principal" disabled={etat === "ouverture"}
              onClick={async () => {
                setEtat("ouverture");
                try { await onPret(); } catch (err) {
                  console.error(err);
                  setEtat(err instanceof DOMException && err.name === "NotAllowedError" ? "refus" : "erreur");
                }
              }}>
        {etat === "ouverture" ? "Micro…" : libelle}
      </button>
      {etat !== "repos" && etat !== "ouverture" && (
        <p role="alert" className="text-[14px] font-medium text-[var(--destructive)]">
          {etat === "refus" ? "Micro refusé" : "Audio indisponible sur cet appareil"}
        </p>
      )}
    </div>
  );
}
