"use client";

import { urlBeat } from "@/lib/freestyle/beats";

/*
 * Moteur audio du freestyle, entièrement en Web Audio :
 *
 *  - le beat est décodé une fois et joué par un AudioBufferSourceNode
 *    démarré à un instant précis de l'horloge audio ;
 *  - le micro passe par un AudioWorklet qui recopie les échantillons à
 *    partir de la même image (currentFrame) que ce départ. L'échantillon 0
 *    de la voix correspond donc exactement au temps 0 du beat, sans le
 *    flou de MediaRecorder ;
 *  - reste la latence du casque et du micro, estimée ici puis ajustable
 *    à l'écoute (« Synchro »).
 */

const CAPTEUR = `
class Capteur extends AudioWorkletProcessor {
  constructor() {
    super();
    this.debut = Infinity; this.fin = Infinity; this.fini = false;
    this.tampon = new Float32Array(8192); this.n = 0;
    this.port.onmessage = (e) => {
      if (e.data === "stop") { this.fin = Math.min(this.fin, currentFrame); return; }
      this.debut = e.data.debut; this.fin = e.data.fin;
    };
  }
  vider() {
    if (this.n > 0) { this.port.postMessage(this.tampon.slice(0, this.n)); this.n = 0; }
  }
  pousser(src, a, b) {
    for (let i = a; i < b; i++) {
      this.tampon[this.n++] = src ? src[i] : 0;
      if (this.n === this.tampon.length) this.vider();
    }
  }
  process(inputs) {
    if (this.fini) return true;
    const ch = inputs[0] && inputs[0][0];
    const f0 = currentFrame;
    const a = Math.max(0, this.debut - f0), b = Math.min(128, this.fin - f0);
    if (b > a) this.pousser(ch, a, b);
    if (f0 + 128 >= this.fin) { this.vider(); this.fini = true; this.port.postMessage("fin"); }
    return true;
  }
}
registerProcessor("capteur-freestyle", Capteur);
`;

const beats = new Map<string, Promise<AudioBuffer>>();

export function chargerBeat(ctx: BaseAudioContext, cle: string): Promise<AudioBuffer> {
  const k = `${cle}@${ctx.sampleRate}`;
  let p = beats.get(k);
  if (!p) {
    p = fetch(urlBeat(cle))
      .then((r) => { if (!r.ok) throw new Error("beat introuvable"); return r.arrayBuffer(); })
      .then((a) => ctx.decodeAudioData(a));
    p.catch(() => beats.delete(k));
    beats.set(k, p);
  }
  return p;
}

export type Prise = {
  voix: Float32Array;
  frequence: number;
  /** Latence estimée (ms) : la voix est avancée d'autant au mixage. */
  latenceMs: number;
};

type SessionAudio = {
  ctx: AudioContext;
  flux: MediaStream;
  noeud: AudioWorkletNode;
};

let session: SessionAudio | null = null;

/**
 * Ouvre le micro et le contexte audio. À appeler depuis un geste
 * (toucher) : iOS n'autorise le son qu'à cette condition. Réutilisé tant
 * que la page vit.
 */
export async function ouvrirAudio(): Promise<AudioContext> {
  if (session && session.ctx.state !== "closed" && session.flux.getAudioTracks().some((t) => t.readyState === "live")) {
    await session.ctx.resume();
    return session.ctx;
  }
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  // Safari 17+ : garder la sortie sur le casque pendant l'enregistrement.
  if (nav.audioSession) try { nav.audioSession.type = "play-and-record"; } catch { /* ignoré */ }
  const ctx = new AudioContext({ latencyHint: "interactive" });
  await ctx.resume();
  const flux = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
  });
  const url = URL.createObjectURL(new Blob([CAPTEUR], { type: "text/javascript" }));
  try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  const noeud = new AudioWorkletNode(ctx, "capteur-freestyle", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
  ctx.createMediaStreamSource(flux).connect(noeud);
  // Relié à la sortie (muet) pour que le navigateur fasse tourner le nœud.
  const muet = ctx.createGain();
  muet.gain.value = 0;
  noeud.connect(muet).connect(ctx.destination);
  session = { ctx, flux, noeud };
  return ctx;
}

export function fermerAudio() {
  if (!session) return;
  session.flux.getTracks().forEach((t) => t.stop());
  session.ctx.close().catch(() => {});
  session = null;
}

function latenceEstimee(s: SessionAudio): number {
  const ctx = s.ctx as AudioContext & { outputLatency?: number };
  const sortie = (ctx.outputLatency ?? 0) || 0.03;
  const reglages = s.flux.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number };
  const entree = reglages?.latency ?? 0.01;
  return Math.round(((ctx.baseLatency ?? 0) + sortie + entree) * 1000);
}

/** Position de lecture entendue (s depuis le temps 0 du beat). */
export function positionEntendue(ctx: AudioContext, t0: number): number {
  const ts = ctx.getOutputTimestamp?.();
  if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.contextTime > 0) {
    return ts.contextTime + (performance.now() - ts.performanceTime) / 1000 - t0;
  }
  return ctx.currentTime - (ctx.baseLatency ?? 0) - t0;
}

export type Lecture = {
  /** Instant (horloge audio) du temps 0 du beat. */
  t0: number;
  /** Arrêt anticipé : la prise garde ce qui a été chanté. */
  arreter: () => void;
  fin: Promise<Prise>;
};

/**
 * Lance le beat dans `dansSecondes` et enregistre la voix pendant
 * `duree` secondes à partir de son temps 0.
 */
export function enregistrer(beat: AudioBuffer, duree: number, dansSecondes: number): Lecture {
  if (!session) throw new Error("audio non ouvert");
  const s = session;
  const { ctx, noeud } = s;
  const t0 = ctx.currentTime + Math.max(0.15, dansSecondes);
  const src = ctx.createBufferSource();
  src.buffer = beat;
  const gain = ctx.createGain();
  src.connect(gain).connect(ctx.destination);
  src.start(t0);
  gain.gain.setValueAtTime(1, t0 + duree);
  gain.gain.linearRampToValueAtTime(0, t0 + duree + 0.8);
  src.stop(t0 + duree + 0.9);

  const morceaux: Float32Array[] = [];
  const fin = new Promise<Prise>((resolve) => {
    noeud.port.onmessage = (e) => {
      if (e.data === "fin") {
        noeud.port.onmessage = null;
        const total = morceaux.reduce((n, m) => n + m.length, 0);
        const voix = new Float32Array(total);
        let i = 0;
        for (const m of morceaux) { voix.set(m, i); i += m.length; }
        resolve({ voix, frequence: ctx.sampleRate, latenceMs: latenceEstimee(s) });
      } else morceaux.push(e.data as Float32Array);
    };
  });
  noeud.port.postMessage({ debut: Math.round(t0 * ctx.sampleRate), fin: Math.round((t0 + duree) * ctx.sampleRate) });
  return {
    t0,
    arreter: () => {
      noeud.port.postMessage("stop");
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.3);
      try { src.stop(t + 0.35); } catch { /* déjà arrêté */ }
    },
    fin,
  };
}

/** Le contexte ouvert (pour l'écoute de la prise). */
export function contexteAudio(): AudioContext | null {
  return session?.ctx ?? null;
}

/**
 * Écoute : beat et voix ensemble, la voix avancée de `decalageMs`. Renvoie
 * de quoi arrêter et l'instant de départ (pour la barre de progression).
 */
export function ecouter(ctx: AudioContext, beat: AudioBuffer, prise: Prise, decalageMs: number, depuis: number, duree: number) {
  const voix = ctx.createBuffer(1, prise.voix.length, prise.frequence);
  voix.copyToChannel(prise.voix as Float32Array<ArrayBuffer>, 0);
  const t = ctx.currentTime + 0.05;
  const b = ctx.createBufferSource();
  b.buffer = beat;
  const gb = ctx.createGain();
  gb.gain.value = 0.62;
  b.connect(gb).connect(ctx.destination);
  const v = ctx.createBufferSource();
  v.buffer = voix;
  const gv = ctx.createGain();
  gv.gain.value = 1.6;
  v.connect(gv).connect(ctx.destination);
  const d = decalageMs / 1000;
  b.start(t, depuis);
  b.stop(t + Math.max(0, duree - depuis));
  // Position p du beat ↔ position p + d de la voix.
  const dansVoix = depuis + d;
  if (dansVoix >= 0) v.start(t, dansVoix);
  else v.start(t - dansVoix, 0);
  return {
    debut: t - depuis,
    arreter: () => { try { b.stop(); } catch { /* */ } try { v.stop(); } catch { /* */ } },
  };
}

/** WAV PCM 16 bits mono, ramené vers 24 kHz si la carte son est à 48 kHz. */
export function versWav(prise: Prise): Blob {
  let { voix, frequence } = prise;
  if (frequence >= 44100) {
    const n = Math.floor(voix.length / 2);
    const r = new Float32Array(n);
    for (let i = 0; i < n; i++) r[i] = (voix[2 * i] + voix[2 * i + 1]) / 2;
    voix = r;
    frequence = frequence / 2;
  }
  const buf = new ArrayBuffer(44 + voix.length * 2);
  const v = new DataView(buf);
  const ecrire = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ecrire(0, "RIFF"); v.setUint32(4, 36 + voix.length * 2, true); ecrire(8, "WAVE");
  ecrire(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, frequence, true); v.setUint32(28, frequence * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  ecrire(36, "data"); v.setUint32(40, voix.length * 2, true);
  for (let i = 0; i < voix.length; i++) {
    const x = Math.max(-1, Math.min(1, voix[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

const CLE_SYNCHRO = "mp2-freestyle-synchro";

/** Réglage de synchro mémorisé sur l'appareil (le casque change rarement). */
export function synchroMemorisee(): number | null {
  try {
    const v = Number(localStorage.getItem(CLE_SYNCHRO));
    return localStorage.getItem(CLE_SYNCHRO) !== null && Number.isFinite(v) ? v : null;
  } catch { return null; }
}

export function memoriserSynchro(ms: number) {
  try { localStorage.setItem(CLE_SYNCHRO, String(Math.round(ms))); } catch { /* */ }
}
