"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { beatDe } from "@/lib/freestyle/beats";
import { THEMES } from "@/lib/freestyle/mots";
import type { LigneFreestyle } from "@/lib/freestyle/serveur";
import { aimerFreestyle, publierFreestyle, supprimerFreestyle } from "@/lib/actions-freestyle";
import { Dialogue } from "../Dialogue";
import { IconeLecture } from "./Ecoute";
import { basculer, chercher, useLecteur } from "./lecteur";

const dateCourte = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });

export function duree(ms: number) {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const nomTheme = (t: string) => THEMES.find((x) => x.cle === t)?.nom ?? t;

/** Bibliothèque de la classe ou freestyles de l'utilisateur (`moi`). */
export function Liste({ lignes, moi = false }: { lignes: LigneFreestyle[]; moi?: boolean }) {
  if (lignes.length === 0) return <p className="fs-vide">{moi ? "Aucun freestyle" : "Bibliothèque vide"}</p>;
  return <ul className="fs-liste">{lignes.map((l) => <Ligne key={l.id} l={l} moi={moi} />)}</ul>;
}

export function Ligne({ l, moi }: { l: LigneFreestyle; moi: boolean }) {
  const lecteur = useLecteur();
  const actif = lecteur.id === l.id;
  const titreBeat = l.beatTitre ?? beatDe(l.beat)?.titre ?? l.beat;
  return (
    <li className="fs-ligne" data-actif={actif || undefined}>
      <div className="fs-ligne__haut">
        <button type="button" className="fs-play fs-play--petit" onClick={() => basculer(l.id)}
                aria-label={actif && lecteur.lecture ? "Pause" : `Écouter ${l.auteur}`}>
          <IconeLecture pause={actif && lecteur.lecture} />
        </button>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[16px] font-semibold">{moi ? dateCourte.format(new Date(l.date)) : l.auteur}</span>
            {l.battle && <Link href={`/divertissement/freestyle/battle/${l.battle}`} className="fs-badge">Battle</Link>}
          </span>
          <span className="block truncate text-[13px] text-[var(--muted-foreground)]">
            {nomTheme(l.theme)} · {titreBeat} · {duree(l.dureeMs)}
          </span>
        </span>
        {moi ? <Gestion l={l} /> : <Coeur id={l.id} likes={l.likes} aime={l.aime} />}
      </div>
      {actif && (
        <div className="fs-ligne__detail">
          <input type="range" className="fs-progression" min={0} max={lecteur.duree || l.dureeMs / 1000} step={0.1}
                 value={lecteur.position} aria-label="Position" onChange={(e) => chercher(Number(e.target.value))} />
          <ol className="fs-mots">
            {l.mots.map((m, i) => <li key={i} data-couplet={Math.floor(i / 2) % 2}>{m}</li>)}
          </ol>
        </div>
      )}
    </li>
  );
}

function Coeur({ id, likes, aime }: { id: number; likes: number; aime: boolean }) {
  const [etat, setEtat] = useState({ likes, aime });
  const [enCours, demarrer] = useTransition();
  return (
    <button type="button" disabled={enCours} aria-pressed={etat.aime}
            aria-label={`${etat.aime ? "Je n’aime plus" : "J’aime"} — ${etat.likes} j’aime`}
            className={`inline-flex h-11 shrink-0 items-center gap-1 rounded-full px-2 text-[13px] tabular hover:bg-[var(--muted)]
                        ${etat.aime ? "text-[var(--destructive)]" : "text-[var(--muted-foreground)]"}`}
            onClick={() => {
              const avant = etat;
              const suivant = { aime: !etat.aime, likes: etat.likes + (etat.aime ? -1 : 1) };
              setEtat(suivant);
              demarrer(async () => {
                const r = await aimerFreestyle(id, suivant.aime);
                setEtat(r.ok ? r.data : avant);
              });
            }}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill={etat.aime ? "currentColor" : "none"}
           stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" />
      </svg>
      {etat.likes > 0 && <span>{etat.likes}</span>}
    </button>
  );
}

/** Publier / retirer et supprimer : pour l'auteur. */
export function Gestion({ l }: { l: LigneFreestyle }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [confirmer, setConfirmer] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="puce shrink-0" aria-pressed={l.publie} disabled={enCours}
              onClick={() => demarrer(async () => {
                const r = await publierFreestyle(l.id, !l.publie);
                if (r.ok) router.refresh(); else setErreur(r.erreur);
              })}>
        {l.publie ? "Publié" : "Publier"}
      </button>
      <button type="button" className="bouton-rond !border-0" aria-label="Supprimer" onClick={() => setConfirmer(true)}>
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
        </svg>
      </button>
      {confirmer && (
        <Dialogue titre="Supprimer ce freestyle ?" onFermer={() => setConfirmer(false)}>
          <button type="button" className="bouton-principal !bg-[var(--destructive)] !text-white" disabled={enCours}
                  onClick={() => demarrer(async () => {
                    const r = await supprimerFreestyle(l.id);
                    if (r.ok) { setConfirmer(false); router.refresh(); } else setErreur(r.erreur);
                  })}>
            Supprimer
          </button>
          {erreur && <p role="alert" className="mt-2 text-[14px] text-[var(--destructive)]">{erreur}</p>}
        </Dialogue>
      )}
      {erreur && !confirmer && <span role="alert" className="sr-only">{erreur}</span>}
    </>
  );
}
