import { NextResponse } from "next/server";
import { utilisateurCourant } from "@/lib/session";
import { creerBattle } from "@/lib/freestyle/serveur";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST() {
  const u = await utilisateurCourant();
  if (!u) return NextResponse.json({ erreur: "Session expirée, reconnectez-vous" }, { status: 401 });
  try {
    return NextResponse.json({ code: await creerBattle(u) });
  } catch (err) {
    console.error("battle freestyle :", err);
    return NextResponse.json({ erreur: "Création impossible" }, { status: 500 });
  }
}
