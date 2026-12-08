"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BEATS, trouverBeat, type Beat } from "@/lib/freestyle/beats";
import { tirerMots } from "@/lib/freestyle/mots";
import { publierFreestyle } from "@/lib/actions-freestyle";
import { Ecoute } from "./Ecoute";
import { envoyerPrise } from "./envoi";
import { chargerBeat, fermerAudio, ouvrirAudio, type Prise } from "./moteur";
import { Casque, Reglages, type ValeursReglages } from "./Reglages";
import { Scene } from "./Scene";

type Etape =
  | { e: "reglages" }
  | { e: "casque" }
  | { e: "scene"; ctx: AudioContext; buffer: AudioBuffer; mots: string[]; prise: number }
  | { e: "ecoute"; ctx: AudioContext; buffer: AudioBuffer; mots: string[]; prise: Prise };

/** `beatInitial` est tiré au sort par la page serveur : tiré ici, il différerait à l'hydratation. */
export function Solo({ moi, beatsPerso, beatInitial }: { moi: string; beatsPerso: Beat[]; beatInitial: string }) {
  const router = useRouter();
  const [perso, setPerso] = useState(beatsPerso);
  const [v, setV] = useState<ValeursReglages>(() => ({
    theme: "aleatoire", mesures: 16, beat: beatInitial,
  }));
  const [etape, setEtape] = useState<Etape>({ e: "reglages" });
  const [envoi, setEnvoi] = useState<null | "garder" | "publier">(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const beat = trouverBeat(v.beat, perso) ?? BEATS[0];

  useEffect(() => () => fermerAudio(), []);

  async function pret() {
    const ctx = await ouvrirAudio();
    const buffer = await chargerBeat(ctx, beat.cle);
    setEtape({ e: "scene", ctx, buffer, mots: tirerMots(v.theme, v.mesures), prise: Date.now() });
  }

  async function envoyer(prise: Prise, decalage: number, mots: string[], publier: boolean) {
    setEnvoi(publier ? "publier" : "garder");
    setErreur(null);
    try {
      const id = await envoyerPrise(prise, decalage, { ...v, beat: beat.cle, mots });
      if (publier) {
        const r = await publierFreestyle(id, true);
        if (!r.ok) throw new Error(r.erreur);
      }
      fermerAudio();
      router.push(publier ? "/divertissement/freestyle" : "/divertissement/freestyle?onglet=moi");
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Envoi impossible");
      setEnvoi(null);
    }
  }

  if (etape.e === "casque") return <Casque onPret={pret} />;

  if (etape.e === "scene") {
    return (
      <Scene key={etape.prise} ctx={etape.ctx} beat={beat} buffer={etape.buffer} mesures={v.mesures} mots={etape.mots}
             dansSecondes={0.3}
             onPrise={(prise) => setEtape({ e: "ecoute", ctx: etape.ctx, buffer: etape.buffer, mots: etape.mots, prise })} />
    );
  }

  if (etape.e === "ecoute") {
    const { ctx, buffer, mots, prise } = etape;
    return (
      <Ecoute ctx={ctx} beat={beat} buffer={buffer} mesures={v.mesures} prise={prise}>
        {(decalage) => (
          <div className="fs-actions">
            <button type="button" className="bouton-principal" disabled={!!envoi}
                    onClick={() => envoyer(prise, decalage, mots, true)}>
              {envoi === "publier" ? "Mixage…" : "Publier"}
            </button>
            <button type="button" className="bouton-principal bouton-sombre" disabled={!!envoi}
                    onClick={() => envoyer(prise, decalage, mots, false)}>
              {envoi === "garder" ? "Mixage…" : "Garder pour moi"}
            </button>
            <div className="fs-actions__ligne">
              <button type="button" className="lien-discret" disabled={!!envoi}
                      onClick={() => setEtape({ e: "scene", ctx, buffer, mots, prise: Date.now() })}>
                Refaire
              </button>
              <button type="button" className="lien-discret !text-[var(--destructive)]" disabled={!!envoi}
                      onClick={() => setEtape({ e: "reglages" })}>
                Jeter
              </button>
            </div>
            {erreur && <p role="alert" className="text-[14px] font-medium text-[var(--destructive)]">{erreur}</p>}
          </div>
        )}
      </Ecoute>
    );
  }

  return (
    <div className="page-stack">
      <Reglages valeurs={{ ...v, beat: beat.cle }} onChange={(p) => setV((x) => ({ ...x, ...p }))}
                perso={perso} setPerso={setPerso} moi={moi} />
      <button type="button" className="bouton-principal fs-go" onClick={() => setEtape({ e: "casque" })}>
        Enregistrer
      </button>
    </div>
  );
}
