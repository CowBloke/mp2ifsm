"use client";

import { useEffect, useRef, useState } from "react";
import { BEATS, urlBeat } from "@/lib/freestyle/beats";
import { CHOIX_MESURES, THEMES, type ChoixTheme } from "@/lib/freestyle/mots";
import { IconeLecture } from "./Ecoute";

export type ValeursReglages = { theme: ChoixTheme; beat: string; mesures: number };

/*
 * Thème des mots, instrumentale et nombre de mesures. Sans `onChange`
 * (invité d'une battle), les choix de l'hôte s'affichent en lecture seule.
 */
export function Reglages({ valeurs, onChange }: {
  valeurs: ValeursReglages;
  onChange?: (v: Partial<ValeursReglages>) => void;
}) {
  const lecteur = useRef<HTMLAudioElement | null>(null);
  const [ecoute, setEcoute] = useState<string | null>(null);
  const actif = !!onChange;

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
          {BEATS.filter((b) => actif || b.cle === valeurs.beat).map((b) => (
            <li key={b.cle} className="fs-beat" data-choisi={valeurs.beat === b.cle || undefined}>
              <button type="button" className="fs-beat__apercu" onClick={() => apercu(b.cle)}
                      aria-label={ecoute === b.cle ? `Couper ${b.titre}` : `Écouter ${b.titre}`}>
                <IconeLecture pause={ecoute === b.cle} />
              </button>
              <button type="button" className="fs-beat__choix" disabled={!actif} aria-pressed={valeurs.beat === b.cle}
                      onClick={() => onChange?.({ beat: b.cle })}>
                <span className="block truncate text-[15px] font-semibold">{b.titre}</span>
                <span className="block truncate text-[13px] text-[var(--muted-foreground)]">
                  <a href={b.source} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{b.artiste}</a> · {b.licence}
                </span>
              </button>
              <span className="fs-beat__bpm tabular">{b.bpm}</span>
            </li>
          ))}
        </ul>
      </fieldset>
    </div>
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
