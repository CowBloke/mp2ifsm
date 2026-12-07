"use client";

import { useSyncExternalStore } from "react";

/*
 * Un seul lecteur pour toute la rubrique : lancer un freestyle arrête le
 * précédent. Une file permet d'enchaîner les prises d'une battle.
 */

type Etat = { id: number | null; lecture: boolean; position: number; duree: number };

let etat: Etat = { id: null, lecture: false, position: 0, duree: 0 };
let audio: HTMLAudioElement | null = null;
let file: number[] = [];
const abonnes = new Set<() => void>();

function maj(p: Partial<Etat>) {
  etat = { ...etat, ...p };
  abonnes.forEach((f) => f());
}

function element(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "auto";
  audio.ontimeupdate = () => maj({ position: audio!.currentTime, duree: Number.isFinite(audio!.duration) ? audio!.duration : etat.duree });
  audio.onplay = () => maj({ lecture: true });
  audio.onpause = () => maj({ lecture: false });
  audio.onended = () => {
    const suivant = file.shift();
    if (suivant !== undefined) jouer(suivant, file);
    else maj({ lecture: false, position: 0 });
  };
  return audio;
}

export function jouer(id: number, ensuite: number[] = []) {
  const a = element();
  file = [...ensuite];
  if (etat.id === id && a.src) {
    a.play().catch(() => {});
    return;
  }
  a.src = `/api/freestyle/${id}`;
  maj({ id, position: 0, duree: 0 });
  a.play().catch(() => maj({ lecture: false }));
}

export function basculer(id: number) {
  if (etat.id === id && etat.lecture) audio?.pause();
  else jouer(id);
}

export function chercher(secondes: number) {
  if (audio) audio.currentTime = secondes;
}

export function arreterLecteur() {
  file = [];
  audio?.pause();
}

export function useLecteur(): Etat {
  return useSyncExternalStore(
    (f) => { abonnes.add(f); return () => abonnes.delete(f); },
    () => etat,
    () => etat,
  );
}
