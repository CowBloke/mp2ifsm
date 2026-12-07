import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { BEATS, dureeManche } from "../src/lib/freestyle/beats";
import { CHOIX_MESURES, RIMES, THEMES, mesuresValides, motConnu, rimeAvec, tirerMots } from "../src/lib/freestyle/mots";
import { lireWav } from "../src/lib/freestyle/serveur";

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
