"use client";

import { useEffect, useRef, useState } from "react";
import type { Beat } from "@/lib/freestyle/beats";
import { BPM_MAX, BPM_MIN, MESURES_FICHIER, analyser, mesuresDisponibles, type Analyse } from "@/lib/freestyle/tempo";
import { Dialogue } from "../Dialogue";
import { IconeLecture } from "./Ecoute";

/*
 * Nouveau beat perso : un son importé ou enregistré au micro. Le tempo et
 * le premier temps sont détectés ici (tempo.ts) ; on vérifie à l'oreille
 * avec un clic sur chaque temps, on corrige au besoin, puis le serveur
 * coupe le fichier au format des autres beats.
 */

const TAILLE_MAX = 60 * 1024 * 1024;
const DUREE_MAX_S = 15 * 60;
const ENREGISTREMENT_MAX_S = 180;

type Son = { nom: string; fichier: Blob; buffer: AudioBuffer; niveaux: Float32Array; analyse: Analyse };

type Etape =
  | { e: "choix" }
  | { e: "micro"; debut: number; arreter: () => void; niveau: () => number }
  | { e: "analyse" }
  | { e: "reglage"; son: Son };

export function AjoutBeat({ onAjout, onFermer }: { onAjout: (b: Beat) => void; onFermer: () => void }) {
  const [etape, setEtape] = useState<Etape>({ e: "choix" });
  const [erreur, setErreur] = useState<string | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const micro = useRef<(() => void) | null>(null);

  const contexte = () => {
    if (!ctxRef.current || ctxRef.current.state === "closed") ctxRef.current = new AudioContext();
    return ctxRef.current;
  };

  useEffect(() => () => {
    micro.current?.();
    ctxRef.current?.close().catch(() => {});
  }, []);

  async function ouvrir(nom: string, fichier: Blob) {
    setErreur(null);
    if (fichier.size > TAILLE_MAX) { setErreur("Fichier trop volumineux (60 Mo au plus)"); return; }
    setEtape({ e: "analyse" });
    // Laisse « Analyse… » s'afficher : la détection occupe le fil une seconde ou deux.
    await new Promise((r) => setTimeout(r, 30));
    try {
      const buffer = await contexte().decodeAudioData(await fichier.arrayBuffer());
      if (buffer.duration > DUREE_MAX_S) throw new Error("Son trop long (15 min au plus)");
      const { son, frequence } = mono(buffer);
      const analyse = analyser(son, frequence);
      setEtape({ e: "reglage", son: { nom, fichier, buffer, niveaux: niveaux(son, frequence), analyse } });
    } catch (err) {
      console.error(err);
      setErreur(err instanceof Error && err.message.startsWith("Son") ? err.message : "Son illisible sur cet appareil (MP3, M4A, WAV, OGG ou FLAC)");
      setEtape({ e: "choix" });
    }
  }

  async function enregistrer() {
    setErreur(null);
    try {
      const ctx = contexte();
      await ctx.resume();
      const flux = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"]
        .find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(flux, type ? { mimeType: type } : undefined);
      const morceaux: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data); };
      const mesure = ctx.createAnalyser();
      mesure.fftSize = 1024;
      const source = ctx.createMediaStreamSource(flux);
      source.connect(mesure);
      const tampon = new Float32Array(mesure.fftSize);
      const coupe = () => { flux.getTracks().forEach((t) => t.stop()); source.disconnect(); micro.current = null; };
      const auto = setTimeout(() => { if (rec.state === "recording") rec.stop(); }, ENREGISTREMENT_MAX_S * 1000);
      rec.onstop = () => {
        clearTimeout(auto);
        coupe();
        const blob = new Blob(morceaux, { type: rec.mimeType || type || "audio/webm" });
        if (blob.size) ouvrir("Enregistrement", blob);
        else { setErreur("Enregistrement vide"); setEtape({ e: "choix" }); }
      };
      micro.current = () => { clearTimeout(auto); rec.onstop = null; if (rec.state !== "inactive") rec.stop(); coupe(); };
      rec.start(1000);
      setEtape({
        e: "micro", debut: performance.now(),
        arreter: () => { if (rec.state === "recording") rec.stop(); },
        niveau: () => {
          mesure.getFloatTimeDomainData(tampon);
          let m = 0;
          for (const v of tampon) m = Math.max(m, Math.abs(v));
          return m;
        },
      });
    } catch (err) {
      console.error(err);
      setErreur(err instanceof DOMException && err.name === "NotAllowedError" ? "Micro refusé" : "Micro indisponible sur cet appareil");
      setEtape({ e: "choix" });
    }
  }

  return (
    <Dialogue titre="Nouveau beat" onFermer={onFermer}>
      <div className="fs-ajout">
        {etape.e === "choix" && (
          <>
            <p className="text-[14px] text-[var(--muted-foreground)]">
              Importe une instrumentale ou enregistre-la : le tempo et les temps sont détectés tout seuls.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="fs-ajout__source">
                <IconeFichier />
                <span>Importer</span>
                <input type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.webm" className="sr-only"
                       onChange={(e) => {
                         const f = e.target.files?.[0];
                         e.target.value = "";
                         if (f) ouvrir(f.name.replace(/\.[a-z0-9]{1,5}$/i, ""), f);
                       }} />
              </label>
              <button type="button" className="fs-ajout__source" onClick={enregistrer}>
                <IconeMicro />
                <span>Enregistrer</span>
              </button>
            </div>
          </>
        )}
        {etape.e === "micro" && <Micro debut={etape.debut} niveau={etape.niveau} onArreter={etape.arreter} />}
        {etape.e === "analyse" && <p className="fs-statut" aria-live="polite">Détection du tempo…</p>}
        {etape.e === "reglage" && (
          <Reglage ctx={contexte()} son={etape.son} onAjout={onAjout} onRetour={() => setEtape({ e: "choix" })} />
        )}
        {erreur && <p role="alert" className="text-[14px] font-medium text-[var(--destructive)]">{erreur}</p>}
      </div>
    </Dialogue>
  );
}

function Micro({ debut, niveau, onArreter }: { debut: number; niveau: () => number; onArreter: () => void }) {
  const [s, setS] = useState(0);
  const barre = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tic = () => {
      setS(Math.floor((performance.now() - debut) / 1000));
      if (barre.current) barre.current.style.transform = `scaleX(${Math.min(1, niveau() * 1.4).toFixed(3)})`;
      raf = requestAnimationFrame(tic);
    };
    raf = requestAnimationFrame(tic);
    return () => cancelAnimationFrame(raf);
  }, [debut, niveau]);
  return (
    <div className="fs-ajout__micro">
      <span className="fs-rec !text-[var(--foreground)]"><span aria-hidden="true" />{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>
      <span className="fs-niveau" aria-hidden="true"><span ref={barre} /></span>
      <p className="text-[13px] text-[var(--muted-foreground)]">Quelques mesures suffisent : elles seront bouclées.</p>
      <button type="button" className="bouton-principal bouton-sombre" onClick={onArreter}>Terminer</button>
    </div>
  );
}

/* --- Réglage ------------------------------------------------------------ */

function Reglage({ ctx, son, onAjout, onRetour }: {
  ctx: AudioContext; son: Son; onAjout: (b: Beat) => void; onRetour: () => void;
}) {
  const duree = son.buffer.duration;
  const [titre, setTitre] = useState(son.nom.slice(0, 60));
  const [bpm, setBpm] = useState(son.analyse.bpm);
  const [debut, setDebut] = useState(() => debutConseille(son.analyse, duree));
  const [clic, setClic] = useState(true);
  const [lecture, setLecture] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const apercu = useRef<Apercu | null>(null);
  const points = useRef<HTMLSpanElement>(null);
  const taps = useRef<number[]>([]);

  const temps = 60 / bpm;
  const mesures = mesuresDisponibles(duree, debut, bpm);
  const bpmValide = bpm >= BPM_MIN && bpm <= BPM_MAX;

  function demarrer() {
    apercu.current?.arreter();
    if (!bpmValide || !mesures) { setLecture(false); return; }
    ctx.resume();
    apercu.current = lancerApercu(ctx, son.buffer, debut, bpm, mesures, clic, () => setLecture(false));
    setLecture(true);
  }
  function arreter() {
    apercu.current?.arreter();
    apercu.current = null;
    setLecture(false);
  }

  // Un réglage change pendant l'écoute : on repart du début avec la nouvelle grille.
  useEffect(() => { if (lecture) demarrer(); }, [debut, bpm]);
  useEffect(() => { apercu.current?.clic(clic); }, [clic]);
  useEffect(() => () => apercu.current?.arreter(), []);

  useEffect(() => {
    if (!lecture) return;
    let raf = 0;
    const tic = () => {
      const a = apercu.current;
      if (a && points.current) {
        const t = ctx.currentTime - (ctx.outputLatency ?? 0) - a.t0;
        const b = t < 0 ? -1 : Math.floor(t / temps) % 4;
        points.current.dataset.temps = String(b);
      }
      raf = requestAnimationFrame(tic);
    };
    raf = requestAnimationFrame(tic);
    return () => { cancelAnimationFrame(raf); if (points.current) points.current.dataset.temps = "-1"; };
  }, [lecture, temps, ctx]);

  function changerBpm(v: number) {
    if (!Number.isFinite(v)) return;
    setBpm(Math.round(Math.min(BPM_MAX * 2, Math.max(BPM_MIN / 2, v)) * 100) / 100);
  }

  function decaler(secondes: number) {
    let d = debut + secondes;
    if (d < -0.005) d += Math.ceil(-d / temps) * temps;
    if (d >= duree - temps) return;
    setDebut(Math.max(0, d));
  }

  function tap() {
    const t = performance.now();
    const l = taps.current;
    if (l.length && t - l[l.length - 1] > 2000) l.length = 0;
    l.push(t);
    if (l.length > 9) l.shift();
    if (l.length >= 4) {
      const ecarts = l.slice(1).map((v, i) => v - l[i]).sort((a, b) => a - b);
      let b = 60000 / ecarts[Math.floor(ecarts.length / 2)];
      while (b < 60) b *= 2;
      while (b > 180) b /= 2;
      changerBpm(Math.round(b * 2) / 2);
    }
  }

  async function ajouter() {
    setEnvoi(true);
    setErreur(null);
    arreter();
    try {
      const f = new FormData();
      const ext = /mp4|m4a|aac/.test(son.fichier.type) ? "m4a" : /ogg/.test(son.fichier.type) ? "ogg" : /webm/.test(son.fichier.type) ? "webm" : "audio";
      f.set("son", son.fichier, son.fichier instanceof File ? son.fichier.name : `enregistrement.${ext}`);
      f.set("titre", titre);
      f.set("bpm", String(bpm));
      f.set("debut", debut.toFixed(4));
      f.set("mesures", String(mesures));
      const r = await fetch("/api/freestyle/beats", { method: "POST", body: f });
      const d = await r.json().catch(() => ({ erreur: "Envoi impossible" }));
      if (!r.ok) throw new Error(d.erreur ?? "Envoi impossible");
      onAjout(d as Beat);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Envoi impossible");
      setEnvoi(false);
    }
  }

  const confiance = son.analyse.confiance;

  return (
    <div className="fs-ajout">
      <label className="block">
        <span className="etiquette">Titre</span>
        <input className="champ" value={titre} maxLength={60} onChange={(e) => setTitre(e.target.value)} />
      </label>

      <Grille niveaux={son.niveaux} debut={debut} temps={temps} />

      <div className="fs-lecteur">
        <button type="button" className="fs-play" onClick={() => (lecture ? arreter() : demarrer())}
                disabled={!bpmValide || !mesures} aria-label={lecture ? "Arrêter" : "Écouter avec le clic"}>
          <IconeLecture pause={lecture} />
        </button>
        <span ref={points} className="fs-temps" data-temps="-1" aria-hidden="true"><i /><i /><i /><i /></span>
        <button type="button" className="puce ml-auto" aria-pressed={clic} onClick={() => setClic((c) => !c)}>Clic</button>
      </div>

      <fieldset className="fs-ajout__champ">
        <legend className="etiquette">
          Tempo{confiance < 0.3 && <span className="text-[var(--destructive)]"> · à vérifier</span>}
        </legend>
        <div className="fs-ajout__ligne">
          <button type="button" className="puce" onClick={() => changerBpm(bpm / 2)}>÷2</button>
          <button type="button" className="bouton-rond" aria-label="Moins vite" onClick={() => changerBpm(bpm - 0.5)}>−</button>
          <input className="champ fs-ajout__bpm tabular" type="number" inputMode="decimal" step={0.1} min={BPM_MIN} max={BPM_MAX}
                 value={bpm} aria-label="Tempo (bpm)" aria-invalid={!bpmValide || undefined}
                 onChange={(e) => changerBpm(Number(e.target.value))} />
          <button type="button" className="bouton-rond" aria-label="Plus vite" onClick={() => changerBpm(bpm + 0.5)}>+</button>
          <button type="button" className="puce" onClick={() => changerBpm(bpm * 2)}>×2</button>
        </div>
        <button type="button" className="lien-discret" onClick={tap}>Taper le tempo</button>
      </fieldset>

      <fieldset className="fs-ajout__champ">
        <legend className="etiquette">Premier temps · {debut.toFixed(2).replace(".", ",")} s</legend>
        <div className="fs-ajout__calage">
          <Decaler libelle="Mesure" onMoins={() => decaler(-4 * temps)} onPlus={() => decaler(4 * temps)} />
          <Decaler libelle="Temps" onMoins={() => decaler(-temps)} onPlus={() => decaler(temps)} />
          <Decaler libelle="10 ms" onMoins={() => decaler(-0.01)} onPlus={() => decaler(0.01)} />
        </div>
      </fieldset>

      <p className="text-[13px] text-[var(--muted-foreground)]">
        {!bpmValide ? `Tempo entre ${BPM_MIN} et ${BPM_MAX} bpm`
          : !mesures ? "Trop court : il faut au moins une mesure après le premier temps"
          : mesures === MESURES_FICHIER ? `${MESURES_FICHIER} mesures à partir du premier temps`
          : `Boucle de ${mesures} mesure${mesures > 1 ? "s" : ""}, répétée jusqu’à ${MESURES_FICHIER}`}
      </p>

      <button type="button" className="bouton-principal" onClick={ajouter}
              disabled={envoi || !bpmValide || !mesures || !titre.trim()}>
        {envoi ? "Préparation…" : "Ajouter le beat"}
      </button>
      <button type="button" className="lien-discret self-center" disabled={envoi} onClick={() => { arreter(); onRetour(); }}>
        Autre son
      </button>
      {erreur && <p role="alert" className="text-[14px] font-medium text-[var(--destructive)]">{erreur}</p>}
    </div>
  );
}

function Decaler({ libelle, onMoins, onPlus }: { libelle: string; onMoins: () => void; onPlus: () => void }) {
  return (
    <div className="fs-decaler">
      <button type="button" className="bouton-rond" aria-label={`${libelle} : plus tôt`} onClick={onMoins}>‹</button>
      <span>{libelle}</span>
      <button type="button" className="bouton-rond" aria-label={`${libelle} : plus tard`} onClick={onPlus}>›</button>
    </div>
  );
}

/** Enveloppe du son autour du premier temps, grille des temps par-dessus. */
function Grille({ niveaux, debut, temps }: { niveaux: Float32Array; debut: number; temps: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dessiner = () => {
      const dpr = window.devicePixelRatio || 1;
      const l = c.clientWidth, h = c.clientHeight;
      c.width = Math.round(l * dpr); c.height = Math.round(h * dpr);
      const g = c.getContext("2d")!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, l, h);
      const css = getComputedStyle(c);
      const encre = css.getPropertyValue("--foreground").trim() || "#111";
      const pale = css.getPropertyValue("--muted-foreground").trim() || "#888";
      const rouge = css.getPropertyValue("--destructive").trim() || "#e5484d";
      const mesure = 4 * temps;
      const de = debut - mesure, a = debut + 4 * mesure;
      const x = (t: number) => ((t - de) / (a - de)) * l;
      // Enveloppe (100 valeurs par seconde).
      g.fillStyle = pale;
      g.globalAlpha = 0.55;
      for (let px = 0; px < l; px++) {
        const t0 = de + (px / l) * (a - de), t1 = de + ((px + 1) / l) * (a - de);
        let m = 0;
        for (let i = Math.max(0, Math.floor(t0 * 100)); i < Math.min(niveaux.length, Math.ceil(t1 * 100)); i++) m = Math.max(m, niveaux[i]);
        const y = m * (h - 8);
        g.fillRect(px, (h - y) / 2, 1, Math.max(1, y));
      }
      g.globalAlpha = 1;
      // Avant le premier temps : grisé.
      g.fillStyle = css.getPropertyValue("--card").trim() || "#fff";
      g.globalAlpha = 0.6;
      g.fillRect(0, 0, x(debut), h);
      g.globalAlpha = 1;
      for (let k = -4; k <= 16; k++) {
        const t = debut + k * temps;
        if (t < de || t > a) continue;
        const fort = k % 4 === 0;
        g.fillStyle = k === 0 ? rouge : encre;
        g.globalAlpha = fort ? 0.9 : 0.25;
        g.fillRect(Math.round(x(t)) - (fort ? 1 : 0.5), 0, fort ? 2 : 1, h);
      }
      g.globalAlpha = 1;
    };
    dessiner();
    const obs = new ResizeObserver(dessiner);
    obs.observe(c);
    return () => obs.disconnect();
  }, [niveaux, debut, temps]);
  return <canvas ref={ref} className="fs-grille" role="img" aria-label="Forme d’onde et grille des temps" />;
}

/* --- Audio --------------------------------------------------------------- */

type Apercu = { t0: number; arreter: () => void; clic: (actif: boolean) => void };

/**
 * Le beat tel qu'il sera coupé (boucle comprise), avec un clic sur chaque
 * temps (aigu sur le premier) pendant les 35 mesures.
 */
function lancerApercu(ctx: AudioContext, buffer: AudioBuffer, debut: number, bpm: number, mesures: number,
                      clic: boolean, onFin: () => void): Apercu {
  const temps = 60 / bpm;
  const t0 = ctx.currentTime + 0.08;
  const total = Math.min(MESURES_FICHIER * 4 * temps, mesures === MESURES_FICHIER ? buffer.duration - debut : Infinity);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  if (mesures < MESURES_FICHIER) {
    src.loop = true;
    src.loopStart = debut;
    src.loopEnd = debut + mesures * 4 * temps;
  }
  const gBeat = ctx.createGain();
  gBeat.gain.value = 0.8;
  src.connect(gBeat).connect(ctx.destination);
  src.start(t0, debut);
  src.stop(t0 + total);
  src.onended = onFin;
  const gClic = ctx.createGain();
  gClic.gain.value = clic ? 1 : 0;
  gClic.connect(ctx.destination);
  const oscs: OscillatorNode[] = [];
  for (let k = 0; k * temps < total; k++) {
    const t = t0 + k * temps;
    const o = ctx.createOscillator();
    o.frequency.value = k % 4 === 0 ? 1760 : 1175;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0.0001, t);
    e.gain.exponentialRampToValueAtTime(k % 4 === 0 ? 0.5 : 0.3, t + 0.003);
    e.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(e).connect(gClic);
    o.start(t);
    o.stop(t + 0.06);
    oscs.push(o);
  }
  return {
    t0,
    arreter: () => {
      src.onended = null;
      try { src.stop(); } catch { /* déjà fini */ }
      for (const o of oscs) try { o.stop(); } catch { /* */ }
      gClic.disconnect();
    },
    clic: (actif) => { gClic.gain.setTargetAtTime(actif ? 1 : 0, ctx.currentTime, 0.01); },
  };
}

/** Mono, ramené vers 20–24 kHz (moyenne) : assez pour les attaques, deux fois moins de calcul. */
function mono(buffer: AudioBuffer): { son: Float32Array; frequence: number } {
  const f = Math.max(1, Math.floor(buffer.sampleRate / 20000));
  const n = Math.floor(buffer.length / f);
  const canaux = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const son = new Float32Array(n);
  const k = f * canaux.length;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const ch of canaux) for (let j = 0; j < f; j++) s += ch[i * f + j];
    son[i] = s / k;
  }
  return { son, frequence: buffer.sampleRate / f };
}

/** Crête par tranche de 10 ms, normalisée : pour le dessin. */
function niveaux(son: Float32Array, frequence: number): Float32Array {
  const pas = Math.max(1, Math.round(frequence / 100));
  const n = Math.ceil(son.length / pas);
  const r = new Float32Array(n);
  let max = 0;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * pas; j < Math.min(son.length, (i + 1) * pas); j++) m = Math.max(m, Math.abs(son[j]));
    r[i] = m;
    max = Math.max(max, m);
  }
  if (max > 0) for (let i = 0; i < n; i++) r[i] /= max;
  return r;
}

/**
 * Comme les beats du site : une mesure de décompte avant l'entrée de la
 * batterie quand le morceau est assez long pour ne pas boucler ; sinon la
 * boucle part de l'entrée (l'intro ne reviendrait pas à chaque tour).
 */
function debutConseille(a: Analyse, duree: number): number {
  const mesure = 240 / a.bpm;
  const avant = a.entree - mesure;
  if (avant >= -0.005 && mesuresDisponibles(duree, Math.max(0, avant), a.bpm) === MESURES_FICHIER) return Math.max(0, avant);
  return a.entree;
}

function IconeFichier() {
  return (
    <svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="2.6"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5h16l10 10v26a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" fill="currentColor" fillOpacity="0.14" />
      <path d="M28 5v10h10M20 36V22l10-2v13" />
      <circle cx="17" cy="36" r="3" /><circle cx="27" cy="33" r="3" />
    </svg>
  );
}

function IconeMicro() {
  return (
    <svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="2.6"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="17" y="5" width="14" height="24" rx="7" fill="currentColor" fillOpacity="0.14" />
      <path d="M11 22a13 13 0 0 0 26 0M24 35v8M17 43h14" />
    </svg>
  );
}
