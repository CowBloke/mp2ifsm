import { NextResponse } from "next/server";
import { utilisateurCourant } from "@/lib/session";
import { ErreurMetier, messageFr } from "@/lib/errors";
import { agirBattle, codeBattle, etatBattle, type ActionBattle } from "@/lib/freestyle/serveur";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SANS_CACHE = { "cache-control": "private, no-store" };
type Contexte = { params: Promise<{ code: string }> };

async function repondre(fn: () => Promise<unknown>) {
  try {
    return NextResponse.json(await fn(), { headers: SANS_CACHE });
  } catch (err) {
    if (!(err instanceof ErreurMetier)) console.error("battle freestyle :", err);
    return NextResponse.json({ erreur: messageFr(err) }, { status: err instanceof ErreurMetier ? 400 : 500, headers: SANS_CACHE });
  }
}

/* État de la battle, interrogé toutes les secondes ou deux par la page. */
export async function GET(_: Request, { params }: Contexte) {
  const u = await utilisateurCourant();
  if (!u) return NextResponse.json({ erreur: "Session expirée, reconnectez-vous" }, { status: 401 });
  const code = codeBattle((await params).code);
  return repondre(() => etatBattle(u, code));
}

export async function POST(request: Request, { params }: Contexte) {
  const u = await utilisateurCourant();
  if (!u) return NextResponse.json({ erreur: "Session expirée, reconnectez-vous" }, { status: 401 });
  const code = codeBattle((await params).code);
  let action: ActionBattle;
  try { action = await request.json(); } catch { return NextResponse.json({ erreur: "Requête invalide" }, { status: 400 }); }
  return repondre(async () => {
    await agirBattle(u, code, action);
    return etatBattle(u, code);
  });
}
