"use client";

import { useEffect, useRef, useState } from "react";
import { dureeManche, type Beat } from "@/lib/freestyle/beats";
import { enregistrer, positionEntendue, type Lecture, type Prise } from "./moteur";

/*
 * L'écran de jeu : le beat tourne, les mesures défilent vers le haut et
 * passent sous la ligne du présent. Chaque mesure a quatre cases ; le mot
 * imposé tient la quatrième. Les deux mesures d'un couplet partagent une
 * couleur (elles riment). La mesure 0 est le décompte.
 */

const HAUTEUR = 92;

function format(s: number) {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

export function Scene({ ctx, beat, buffer, mesures, mots, dansSecondes, onPrise }: {
  ctx: AudioContext;
  beat: Beat;
  buffer: AudioBuffer;
  mesures: number;
  mots: string[];
  /** Délai avant le premier temps (battle : départ commun). */
  dansSecondes: number;
  onPrise: (p: Prise) => void;
}) {
  const piste = useRef<HTMLDivElement>(null);
  const lecture = useRef<Lecture | null>(null);
  const [temps, setTemps] = useState(-1);
  const [ecoule, setEcoule] = useState(0);
  const [attente, setAttente] = useState(Math.ceil(dansSecondes));
  const rappel = useRef(onPrise);
  rappel.current = onPrise;

  useEffect(() => {
    const duree = dureeManche(beat, mesures);
    const l = enregistrer(buffer, duree, dansSecondes);
    lecture.current = l;
    let fini = false;
    l.fin.then((p) => { fini = true; rappel.current(p); });
    const parTemps = beat.bpm / 60;
    let raf = 0;
    let dernier = -2;
    const boucle = () => {
      if (fini) return;
      const pos = positionEntendue(ctx, l.t0);
      const b = pos * parTemps;
      if (piste.current) {
        const h = piste.current.parentElement!.clientHeight;
        const y = h * 0.4 - HAUTEUR / 2 - (b / 4 - 0.5) * HAUTEUR;
        piste.current.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      }
      const t = Math.floor(b);
      if (t !== dernier) {
        dernier = t;
        setTemps(t);
        setEcoule(Math.max(0, pos));
        if (pos < 0) setAttente(Math.ceil(-pos));
      }
      raf = requestAnimationFrame(boucle);
    };
    raf = requestAnimationFrame(boucle);
    return () => {
      cancelAnimationFrame(raf);
      if (!fini) l.arreter();
    };
    // La scène se monte une fois par prise.
  }, []);

  const mesure = temps < 0 ? -1 : Math.floor(temps / 4);
  const caseActive = temps < 0 ? -1 : temps % 4;
  const lignes = Array.from({ length: mesures + 2 }, (_, i) => i);

  return (
    <div className="fs-scene" role="application" aria-label="Freestyle en cours">
      <div className="fs-hud">
        <span className="fs-rec"><span aria-hidden="true" />{format(ecoule)}</span>
        <span className="fs-compteur">{Math.min(Math.max(mesure, 0), mesures)}/{mesures}</span>
        <button type="button" className="fs-stop" onClick={() => lecture.current?.arreter()} aria-label="Arrêter">
          <span aria-hidden="true" />
        </button>
      </div>
      <div className="fs-fenetre">
        <div className="fs-maintenant" aria-hidden="true" />
        <div ref={piste} className="fs-piste">
          {lignes.map((i) => {
            const couplet = Math.floor((i - 1) / 2) % 2;
            const fin = i > mesures;
            return (
              <div key={i} className="fs-mesure" style={{ height: HAUTEUR }}
                   data-etat={i === mesure ? "active" : i < mesure ? "passee" : undefined}
                   data-couplet={i === 0 || fin ? undefined : couplet}>
                <span className="fs-mesure__num">{i === 0 || fin ? "" : i}</span>
                {fin ? <span className="fs-fin">Fin</span> : [0, 1, 2, 3].map((c) => {
                  const actif = i === mesure && c === caseActive;
                  if (i === 0) return <span key={c} className="fs-case fs-case--decompte" data-actif={actif || undefined}>{c + 1}</span>;
                  if (c < 3) return <span key={c} className="fs-case" data-actif={actif || undefined}><i /></span>;
                  return <span key={c} className="fs-case fs-case--mot" data-actif={actif || undefined}>{mots[i - 1]}</span>;
                })}
              </div>
            );
          })}
        </div>
        {temps < 0 && <div className="fs-attente" aria-live="polite">{attente}</div>}
      </div>
    </div>
  );
}
