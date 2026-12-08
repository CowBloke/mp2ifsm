import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { BEATS, clePerso, dureeManche, idPerso, trouverBeat, urlBeat } from "../src/lib/freestyle/beats";
import { analyser, mesuresDisponibles, mesuresValidesBeat } from "../src/lib/freestyle/tempo";
import { CHOIX_MESURES, RIMES, THEMES, mesuresValides, motConnu, rimeAvec, tirerMots } from "../src/lib/freestyle/mots";
import { formatAudio, lireWav, verifierNouveauBeat } from "../src/lib/freestyle/serveur";

function graine(s: number) {
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

test("chaque thème a assez de rimes pour 32 mesures sans répéter un son", () => {
  for (const { cle } of THEMES) {
    const sons = RIMES.filter((g) => {
      const mots = cle === "aleatoire" ? [...(g.maths ?? []), ...(g.physique ?? []), ...(g.info ?? [])] : g[cle] ?? [];
      return new Set(mots).size >= 2;
    }).length;
    assert.ok(sons >= 16, `${cle} : ${sons} rimes`);
  }
});

test("tirerMots : un mot par mesure, couplets AABB qui riment, sans doublon", () => {
  for (const { cle } of THEMES) {
    for (const n of CHOIX_MESURES) {
      for (let s = 1; s < 30; s++) {
        const mots = tirerMots(cle, n, graine(s * 7 + n));
        assert.equal(mots.length, n);
        assert.ok(mots.every(motConnu));
        for (let i = 0; i < n; i += 2) {
          assert.notEqual(mots[i], mots[i + 1]);
          assert.ok(rimeAvec(mots[i], mots[i + 1]), `${mots[i]} / ${mots[i + 1]}`);
        }
        assert.equal(new Set(mots).size, n, `doublon (${cle}, ${n}) : ${mots.join(" ")}`);
      }
    }
  }
});

test("tirerMots : les mots d'un thème viennent de ce thème", () => {
  const maths = new Set(RIMES.flatMap((g) => g.maths ?? []));
  for (let s = 1; s < 20; s++) assert.ok(tirerMots("maths", 32, graine(s)).every((m) => maths.has(m)));
});

test("mesuresValides", () => {
  assert.ok(mesuresValides(8) && mesuresValides(32) && mesuresValides(16));
  assert.ok(!mesuresValides(7) && !mesuresValides(34) && !mesuresValides(6) && !mesuresValides(15.5));
});

test("chaque beat a son fichier et couvre 32 mesures", () => {
  for (const b of BEATS) {
    assert.ok(existsSync(`public/freestyle/${b.cle}.m4a`), b.cle);
    // 35 mesures dans le fichier ; la manche la plus longue en prend 33 et un temps.
    assert.ok(dureeManche(b, 32) < (35 * 240) / b.bpm);
  }
});

test("lireWav accepte le PCM 16 bits mono, refuse le reste", () => {
  const wav = (canaux: number, bits: number, n: number) => {
    const b = Buffer.alloc(44 + n * 2);
    b.write("RIFF", 0, "latin1"); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8, "latin1");
    b.write("fmt ", 12, "latin1"); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(canaux, 22);
    b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(bits, 34);
    b.write("data", 36, "latin1"); b.writeUInt32LE(n * 2, 40);
    return b;
  };
  assert.deepEqual(lireWav(wav(1, 16, 1000)), { frequence: 24000, echantillons: 1000 });
  assert.equal(lireWav(wav(2, 16, 1000)), null);
  assert.equal(lireWav(wav(1, 8, 1000)), null);
  assert.equal(lireWav(Buffer.from("OggS0000000000000000000000000000000000000000000")), null);
});

/* --- Beats perso ---------------------------------------------------------- */

/** Beat synthétique : 2 mesures de nappe seule, puis grosse caisse, claire, charleston. */
function beatSynthetique(sr: number, bpm: number, debut: number, mesures: number) {
  let g = 7;
  const bruit = () => { g = (g * 1664525 + 1013904223) % 4294967296; return g / 4294967296 * 2 - 1; };
  const T = 60 / bpm;
  const x = new Float32Array(Math.ceil((debut + mesures * 4 * T + 1) * sr));
  const ajouter = (t0: number, f: (t: number) => number, d: number) => {
    const a = Math.round(t0 * sr);
    for (let i = 0; i < d * sr && a + i < x.length; i++) x[a + i] += f(i / sr);
  };
  const accords = [[220, 277, 330], [196, 247, 294], [175, 220, 262], [165, 208, 247]];
  for (let m = 0; m < mesures; m++) {
    const tm = debut + m * 4 * T;
    const ac = accords[m % 4];
    ajouter(tm, (t) => ac.reduce((s, f) => s + 0.08 * Math.sin(2 * Math.PI * f * t), 0) * Math.min(1, t * 20), 4 * T);
    if (m < 2) continue;
    const kick = (t: number) => 0.9 * Math.sin(2 * Math.PI * (50 * t + 2 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 12);
    const claire = (t: number) => 0.5 * bruit() * Math.exp(-t * 25);
    for (const k of [0, 2, 2.5]) ajouter(tm + k * T, kick, 0.4);
    for (const k of [1, 3]) ajouter(tm + k * T, claire, 0.3);
    for (let k = 0; k < 8; k++) ajouter(tm + k * T / 2, (t) => 0.15 * bruit() * Math.exp(-t * 80), 0.08);
  }
  return x;
}

test("analyser : tempo, premier temps et entrée de la batterie", () => {
  for (const [bpm, debut] of [[90, 0.5], [72, 0.31], [96, 2.2]]) {
    const sr = 22050;
    const a = analyser(beatSynthetique(sr, bpm, debut, 20), sr);
    assert.ok(Math.abs(a.bpm - bpm) < 0.15, `${bpm} → ${a.bpm}`);
    const T = 60 / bpm;
    // Le premier temps tombe sur un premier temps de mesure (à 25 ms près).
    const ecart = (((a.premierTemps - debut) % (4 * T)) + 4 * T) % (4 * T);
    assert.ok(Math.min(ecart, 4 * T - ecart) < 0.025, `${bpm} : premier temps décalé de ${ecart.toFixed(3)} s`);
    assert.ok(Math.abs(a.entree - (debut + 8 * T)) < 0.05, `${bpm} : entrée ${a.entree}`);
    assert.ok(a.confiance > 0.5);
  }
});

test("analyser : silence ou son trop court ne plante pas", () => {
  const a = analyser(new Float32Array(22050 * 3), 22050);
  assert.ok(Number.isFinite(a.bpm) && Number.isFinite(a.premierTemps));
  assert.equal(analyser(new Float32Array(100), 22050).confiance, 0);
});

test("mesuresDisponibles : 35 mesures ou une boucle 2ⁿ", () => {
  const m = 240 / 90;
  assert.equal(mesuresDisponibles(40 * m, 0, 90), 35);
  assert.equal(mesuresDisponibles(34.5 * m, 0, 90), 32);
  assert.equal(mesuresDisponibles(10 * m + 1, 1, 90), 8);
  assert.equal(mesuresDisponibles(4 * m, 0, 90), 4);
  assert.equal(mesuresDisponibles(0.5 * m, 0, 90), 0);
  assert.ok(mesuresValidesBeat(35) && mesuresValidesBeat(8) && !mesuresValidesBeat(6) && !mesuresValidesBeat(0));
});

test("clés des beats perso", () => {
  assert.equal(clePerso(12), "u12");
  assert.equal(idPerso("u12"), 12);
  assert.equal(idPerso("u0"), null);
  assert.equal(idPerso("gangsta"), null);
  assert.equal(idPerso("u12/../x"), null);
  assert.equal(urlBeat("u7"), "/api/freestyle/beats/7");
  assert.equal(urlBeat("calm"), "/freestyle/calm.m4a");
  // Une clé perso respecte la contrainte de la base (beat ~ '^[a-z0-9]{1,20}$').
  assert.match(clePerso(Number.MAX_SAFE_INTEGER), /^[a-z0-9]{1,20}$/);
  const perso = { ...BEATS[0], cle: "u3", perso: { id: 3, auteurId: "x" } };
  assert.equal(trouverBeat("u3", [perso]), perso);
  assert.equal(trouverBeat("u4", [perso]), null);
  assert.ok(BEATS.every((b) => idPerso(b.cle) === null));
});

test("formatAudio : signature reconnue, le reste refusé", () => {
  const avec = (tete: string | number[], n = 32) => {
    const b = Buffer.alloc(n);
    (typeof tete === "string" ? Buffer.from(tete, "latin1") : Buffer.from(tete)).copy(b);
    return b;
  };
  assert.equal(formatAudio(avec("RIFF\0\0\0\0WAVE")), "wav");
  assert.equal(formatAudio(avec("OggS")), "ogg");
  assert.equal(formatAudio(avec("fLaC")), "flac");
  assert.equal(formatAudio(avec("\0\0\0\x20ftypM4A ")), "mov");
  assert.equal(formatAudio(avec([0x1a, 0x45, 0xdf, 0xa3])), "matroska");
  assert.equal(formatAudio(avec("ID3\x04")), "mp3");
  assert.equal(formatAudio(avec([0xff, 0xfb, 0x90])), "mp3");
  assert.equal(formatAudio(avec([0xff, 0xf1, 0x50])), "aac");
  assert.equal(formatAudio(avec("#EXTM3U\n#EXT-X-VERSION:3")), null);
  assert.equal(formatAudio(avec("ffconcat version 1.0")), null);
  assert.equal(formatAudio(avec("RIFF", 8)), null);
});

test("verifierNouveauBeat", () => {
  const ok = { titre: "  Mon   beat ", bpm: 88.5, debut: 1.2, mesures: 8 };
  assert.equal(verifierNouveauBeat(ok), "Mon beat");
  for (const mauvais of [
    { ...ok, titre: "   " }, { ...ok, titre: "x".repeat(61) }, { ...ok, bpm: 49 }, { ...ok, bpm: NaN },
    { ...ok, debut: -1 }, { ...ok, mesures: 12 },
  ]) assert.throws(() => verifierNouveauBeat(mauvais));
});
