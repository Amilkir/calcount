import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getTargetsForProfile } from "@/lib/targets";
import { requireUserPage } from "@/lib/session";
import { MEAL_TEMPLATE_INCLUDE } from "@/lib/meals";
import { addDays, toDateKey } from "@/lib/date";
import { isAllowedLogDate } from "@/lib/validate";
import { dailyLogToData } from "@/lib/daily-log-data";
import Dashboard from "@/components/Dashboard";

export default async function ProfileDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const { id } = await params;
  // ?date=YYYY-MM-DD abre un día pasado para editarlo (desde Estadísticas). Debe ser un día real,
  // sin días futuros: si no, se ignora y se abre hoy (no se puede registrar en el futuro).
  const rawDate = (await searchParams).date;
  const date = isAllowedLogDate(rawDate) ? rawDate : undefined;
  const user = await requireUserPage();
  const profile = await prisma.profile.findFirst({ where: { id, userId: user.id } });
  if (!profile) notFound();

  // Registros diarios ya desde el servidor (ventana ±1 día por si la zona horaria del navegador
  // difiere de la del servidor), para que la meta con deportes salga bien en el primer render.
  const anchor = date ?? toDateKey(new Date());
  const [foods, meals, targets, logs] = await Promise.all([
    prisma.food.findMany({
      where: { OR: [{ userId: null }, { userId: user.id }] },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
    prisma.mealTemplate.findMany({
      where: { userId: user.id },
      include: MEAL_TEMPLATE_INCLUDE,
      orderBy: { name: "asc" },
    }),
    getTargetsForProfile(profile),
    prisma.dailyLog.findMany({
      where: { profileId: profile.id, date: { gte: addDays(anchor, -1), lte: addDays(anchor, 1) } },
    }),
  ]);
  const initialDailyLogs = Object.fromEntries(
    logs.map((log) => [log.date, dailyLogToData(log)])
  );

  return <Dashboard
      key={date ?? "today"}
      profile={profile}
      foods={foods}
      meals={meals}
      targets={targets}
      initialDailyLogs={initialDailyLogs}
      date={date}
    />;
}
