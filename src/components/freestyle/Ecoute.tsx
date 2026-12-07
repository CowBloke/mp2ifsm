"use client";

import { useEffect, useRef, useState } from "react";
import { dureeManche, type Beat } from "@/lib/freestyle/beats";
import { ecouter, memoriserSynchro, synchroMemorisee, type Prise } from "./moteur";

/*
 * Réécoute de la prise avant l'envoi : beat + voix comme au mixage, avec
 * le réglage de synchro (latence casque/micro) appliqué en direct.
 */
export function Ecoute({ ctx, beat, buffer, mesures, prise, children }: {
  ctx: AudioContext;
  beat: Beat;
  buffer: AudioBuffer;
  mesures: number;
  prise: Prise;
  children: (decalageMs: number) => React.ReactNode;
}) {
  const duree = Math.min(dureeManche(beat, mesures) + 60 / beat.bpm, buffer.duration, prise.voix.length / prise.frequence + 1);
  const [decalage, setDecalage] = useState(() => synchroMemorisee() ?? prise.latenceMs);
  const [lecture, setLecture] = useState(false);
  const [pos, setPos] = useState(0);
  const enCours = useRef<{ debut: number; arreter: () => void } | null>(null);
  const posRef = useRef(0);

  function demarrer(depuis: number, d = decalage) {
    enCours.current?.arreter();
    enCours.current = ecouter(ctx, buffer, prise, d, depuis >= duree - 0.2 ? 0 : depuis, duree);
    setLecture(true);
  }
  function pause() {
    enCours.current?.arreter();
    enCours.current = null;
    setLecture(false);
  }

  useEffect(() => {
    if (!lecture) return;
    let raf = 0;
    const tic = () => {
      const e = enCours.current;
      if (e) {
        const p = ctx.currentTime - e.debut;
        posRef.current = Math.max(0, p);
        setPos(posRef.current);
        if (p >= duree) { pause(); posRef.current = 0; setPos(0); return; }
      }
      raf = requestAnimationFrame(tic);
    };
    raf = requestAnimationFrame(tic);
    return () => cancelAnimationFrame(raf);
  }, [lecture]);

  useEffect(() => () => enCours.current?.arreter(), []);

  function changerDecalage(v: number) {
    setDecalage(v);
    memoriserSynchro(v);
    if (enCours.current) demarrer(posRef.current, v);
  }

  return (
    <div className="fs-ecoute">
      <div className="fs-lecteur">
        <button type="button" className="fs-play" onClick={() => (lecture ? pause() : demarrer(posRef.current))}
                aria-label={lecture ? "Pause" : "Écouter"}>
          <IconeLecture pause={lecture} />
        </button>
        <input type="range" className="fs-progression" min={0} max={duree} step={0.05} value={pos}
               aria-label="Position"
               onChange={(e) => { const v = Number(e.target.value); posRef.current = v; setPos(v); if (lecture) demarrer(v); }} />
      </div>
      <label className="fs-synchro">
        <span className="etiquette">Synchro</span>
        <input type="range" min={-200} max={600} step={10} value={decalage}
               onChange={(e) => changerDecalage(Number(e.target.value))} />
        <output className="tabular">{decalage} ms</output>
      </label>
      {children(decalage)}
    </div>
  );
}

export function IconeLecture({ pause }: { pause: boolean }) {
  return pause ? (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
  );
}
