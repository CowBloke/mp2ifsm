"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startTransition, useEffect, useOptimistic, useState } from "react";
import type { GlassLens } from "@/lib/vendor/bilalgursen/glass-lens";

const ONGLETS: { href: string; label: string; icone: string; aussi?: string[] }[] = [
  { href: "/", label: "Accueil", icone: "m3 10 8-7a1.5 1.5 0 0 1 2 0l8 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z" },
  { href: "/fiches", label: "Fiches", aussi: ["/flash"], icone: "M4 8h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM7 4.5l10.2-2a2 2 0 0 1 2.4 1.6l2.2 10.1a2 2 0 0 1-1.6 2.4" },
  { href: "/colles", label: "Colles", icone: "M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM3 10h18M8 3v4m8-4v4M8 15h.1m3.9 0h.1" },
  { href: "/documents", label: "Documents", icone: "M2 8V6a2 2 0 0 1 2-2h5l2.5 3H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8Zm0 2h20" },
  {
    href: "/divertissement", label: "Divertissement", aussi: ["/marche", "/toilet"],
    icone: "M9 5.5C10 10 11.5 12 16 13c-4.5 1-6 3-7 7.5C8 16 6.5 14 2 13c4.5-1 6-3 7-7.5ZM18 2v7m-3.5-3.5h7M19 16v5m-2.5-2.5h5",
  },
];

// Le portail fonctionne dès le HTML. La lentille est chargée à part, après
// l’hydratation, et ne crée aucun contexte GPU si les effets sont désactivés.
function Lentille({ valeur }: { valeur: string | null }) {
  const [Effet, choisirEffet] = useState<typeof GlassLens | null>(null);
  useEffect(() => {
    if (!window.WebGL2RenderingContext) return;
    const reduire = window.matchMedia(
      "(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)",
    );
    let actif = true;
    function actualiser() {
      if (reduire.matches) {
        choisirEffet(null);
        return;
      }
      void import("@/lib/vendor/bilalgursen/glass-lens").then(({ GlassLens }) => {
        if (actif && !reduire.matches) choisirEffet(() => GlassLens);
      }).catch(() => { /* Hors ligne, la sélection reste dessinée en CSS. */ });
    }
    actualiser();
    reduire.addEventListener("change", actualiser);
    return () => { actif = false; reduire.removeEventListener("change", actualiser); };
  }, []);
  return Effet ? <Effet value={valeur} orientation="horizontal" /> : null;
}

export function BarreNavigation() {
  const chemin = usePathname();
  const router = useRouter();
  const actif = ONGLETS.find(({ href, aussi = [] }) =>
    [href, ...aussi].some((h) => chemin === h || (h !== "/" && chemin.startsWith(h + "/"))),
  );
  // La lentille rejoint le doigt dès le départ. À la fin de la transition,
  // y compris si elle est interrompue, la route affichée reprend la main.
  // Seule la page réellement ouverte porte aria-current.
  const [selection, anticiper] = useOptimistic(actif?.href ?? null);

  return (
    <nav aria-label="Navigation principale" className="bottom-nav">
      <div className="bottom-nav__tabs" data-glass-host="">
        <Lentille valeur={selection} />
        {ONGLETS.map((o) => (
          <Link key={o.href} href={o.href} className="bottom-nav__link" data-glass-link=""
                onNavigate={(event) => {
                  event.preventDefault();
                  startTransition(() => {
                    anticiper(o.href);
                    router.push(o.href);
                  });
                }}
                data-selected={selection === o.href ? "" : undefined}
                aria-current={actif === o ? "page" : undefined} aria-label={o.label}>
            {selection === o.href && <span aria-hidden data-glass-highlight="" />}
            <svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true"
                 fill="none" stroke="currentColor" strokeWidth={selection === o.href ? 2 : 1.7}
                 strokeLinecap="round" strokeLinejoin="round">
              <path d={o.icone} />
            </svg>
            <span className="bottom-nav__label">{o.label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
