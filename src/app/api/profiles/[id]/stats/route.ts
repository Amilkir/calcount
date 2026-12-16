import { NextRequest, NextResponse } from "next/server";
import { authorizeProfile } from "@/lib/session";
import { buildStats } from "@/lib/stats";
import { daysInclusive } from "@/lib/date";
import { isCalendarDateKey } from "@/lib/validate";
import { MAX_RANGE_DAYS } from "@/lib/stats-types";

type Context = { params: Promise<{ id: string }> };

/** Estadísticas de un rango de fechas (startDate y endDate incluidas). */
export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  const auth = await authorizeProfile(id);
  if (!auth.ok) return auth.response;

  const startDate = request.nextUrl.searchParams.get("startDate") ?? "";
  const endDate = request.nextUrl.searchParams.get("endDate") ?? "";
  if (!isCalendarDateKey(startDate) || !isCalendarDateKey(endDate) || startDate > endDate) {
    return NextResponse.json({ error: "Rango de fechas inválido." }, { status: 400 });
  }
  // Se cuenta con una resta: armar el rango día por día para después rechazarlo era costoso
  // (un rango de miles de años generaba millones de elementos antes de responder 400).
  if (daysInclusive(startDate, endDate) > MAX_RANGE_DAYS) {
    return NextResponse.json(
      { error: `El rango puede tener hasta ${MAX_RANGE_DAYS} días.` },
      { status: 400 }
    );
  }

  return NextResponse.json(await buildStats(auth.profile, startDate, endDate));
}
