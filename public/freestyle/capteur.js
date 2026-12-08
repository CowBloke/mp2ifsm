/*
 * MP2I Freestyle : AudioWorklet de capture du micro (voir
 * src/components/freestyle/moteur.ts). Fichier statique : la CSP du site
 * (script-src 'self') refuse un module de worklet en blob:.
 */
class Capteur extends AudioWorkletProcessor {
  constructor() {
    super();
    this.debut = Infinity; this.fin = Infinity; this.fini = false;
    this.tampon = new Float32Array(8192); this.n = 0;
    this.port.onmessage = (e) => {
      if (e.data === "stop") { this.fin = Math.min(this.fin, currentFrame); return; }
      // Nouvelle prise (« Refaire ») : le nœud resservait sans jamais repartir.
      this.debut = e.data.debut; this.fin = e.data.fin; this.fini = false; this.n = 0;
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
