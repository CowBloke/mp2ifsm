"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const BASE = "/divertissement/freestyle";

/** Solo, nouvelle battle, ou rejoindre une battle avec son code. */
export function Jouer() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [creation, setCreation] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const valide = /^[A-Z0-9]{4}$/.test(code);

  async function battle() {
    setCreation(true);
    setErreur(null);
    try {
      const r = await fetch("/api/freestyle/battles", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erreur);
      router.push(`${BASE}/battle/${d.code}`);
    } catch (err) {
      setErreur(err instanceof Error && err.message ? err.message : "Création impossible");
      setCreation(false);
    }
  }

  return (
    <section className="fs-jouer" aria-label="Jouer">
      <div className="grid grid-cols-2 gap-3">
        <Link href={`${BASE}/solo`} className="fs-mode">
          <IconeMicro />
          <span>Solo</span>
        </Link>
        <button type="button" className="fs-mode" onClick={battle} disabled={creation}>
          <IconeBattle />
          <span>{creation ? "Création…" : "Battle"}</span>
        </button>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (valide) router.push(`${BASE}/battle/${code}`); }}>
        <input className="champ fs-code-champ" value={code} aria-label="Code de battle"
               onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4))}
               placeholder="CODE" autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="go" />
        <button type="submit" className="bouton-principal bouton-sombre !h-12 !w-auto shrink-0 !px-6" disabled={!valide}>Rejoindre</button>
      </form>
      {erreur && <p role="alert" className="text-[14px] font-medium text-[var(--destructive)]">{erreur}</p>}
    </section>
  );
}

function IconeMicro() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="2.6"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="17" y="5" width="14" height="24" rx="7" fill="currentColor" fillOpacity="0.14" />
      <path d="M11 22a13 13 0 0 0 26 0M24 35v8M17 43h14" />
    </svg>
  );
}

function IconeBattle() {
  return (
    <svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="2.6"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="8" width="10" height="17" rx="5" fill="currentColor" fillOpacity="0.14" />
      <rect x="33" y="8" width="10" height="17" rx="5" fill="currentColor" fillOpacity="0.14" />
      <path d="M10 25v6M38 25v6M10 31c0 6 5 9 14 9s14-3 14-9M21 17l3-4 3 4M21 23l3 4 3-4" />
    </svg>
  );
}
