import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { createFood, ensureProfile, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

type StatsDay = {
  date: string;
  logged: boolean;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  otherKcal: number;
  bySlot: Record<string, number>;
  goal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  maintenance: number;
  sports: { sport: string; minutes: number; kcal: number }[];
  sportKcal: number;
};

type Stats = {
  startDate: string;
  endDate: string;
  days: StatsDay[];
  weights: unknown[];
  hasSports: boolean;
  hasSupplements: boolean;
};

const EXPECTED = {
  // Días de prueba, como desfase respecto de hoy (UTC)
  daysAgo: { mixed: -100, empty: -99, sports: -98, tagged: -97 },

  // Alimentos creados para el día "mixed"
  foods: {
    carbsNoMacros: { calories: 200, foodType: "CARBOHIDRATOS" },
    withMacros: { calories: 200, protein: 10, carbs: 20, fat: 5 },
  },
  // Registros del día "mixed": estimado por tipo, exacto, libre con macros y libre sin macros.
  entries: {
    breakfast: { quantity: 150 },
    lunch: { quantity: 100 },
    dinner: { freeDescription: "Pizza", calories: 350, protein: 20, carbs: 30, fat: 10 },
    snack: { freeDescription: "Café", calories: 5 },
    tagged: { freeDescription: "Pollo [PROTEINAS]", calories: 200 },
  },
  sportDone: { sport: "FOOTBALL", minutes: 60 },

  // Cifras calculadas a mano
  mixedDay: {
    logged: true,
    calories: 855,
    protein: 30,
    carbs: 125, // 75 estimados (300 kcal / 4) + 20 + 30
    fat: 15,
    otherKcal: 5,
  },
  mixedBySlot: { BREAKFAST: 300, LUNCH: 200, DINNER: 350, SNACK: 5, EXTRA: 0 },
  taggedDay: { calories: 200, protein: 50, carbs: 0, fat: 0, otherKcal: 0 },
  emptyDay: { logged: false, calories: 0, protein: 0, carbs: 0, fat: 0, otherKcal: 0 },
  sportKcal: 479,
  sportKcalCarbsDivisor: 4,
  sportsDay: [{ sport: "FOOTBALL", minutes: 60, kcal: 479 }],
  rangeExcludedCalories: [0, 0],
};

const [mixed, empty, sports, tagged] = [
  EXPECTED.daysAgo.mixed,
  EXPECTED.daysAgo.empty,
  EXPECTED.daysAgo.sports,
  EXPECTED.daysAgo.tagged,
].map(utcDateKey);

describe("STATS · estadísticas: contenido calculado", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const stats = async (startDate: string, endDate: string) =>
    (await client.get<Stats>(`/api/profiles/${profile.id}/stats?startDate=${startDate}&endDate=${endDate}`)).body;

  const addEntry = (date: string, mealSlot: string, body: Record<string, unknown>) =>
    client.post("/api/entries", { profileId: profile.id, date, mealSlot, ...body });

  beforeAll(async () => {
    client = clientFor("E");
    profile = await ensureProfile(client);

    const carbsNoMacros = await createFood(client, EXPECTED.foods.carbsNoMacros);
    const withMacros = await createFood(client, EXPECTED.foods.withMacros);

    // Un día con registros de las cuatro clases: estimado por tipo, exacto, libre con macros y libre sin macros.
    await addEntry(mixed, "BREAKFAST", { foodId: carbsNoMacros.id, ...EXPECTED.entries.breakfast });
    await addEntry(mixed, "LUNCH", { foodId: withMacros.id, ...EXPECTED.entries.lunch });
    await addEntry(mixed, "DINNER", EXPECTED.entries.dinner);
    await addEntry(mixed, "SNACK", EXPECTED.entries.snack);

    await addEntry(tagged, "EXTRA", EXPECTED.entries.tagged);

    await client.put(`/api/profiles/${profile.id}/daily-logs`, {
      date: sports,
      sportsDone: [EXPECTED.sportDone],
    });
  }, 120_000);

  it("STATS-01 [Contrato] devuelve un elemento por día, en orden, con las fechas pedidas", async () => {
    const res = await stats(mixed, tagged);

    expect(res.startDate).toBe(mixed);
    expect(res.endDate).toBe(tagged);
    expect(res.days.map((d) => d.date)).toEqual([mixed, empty, sports, tagged]);
  });

  it("STATS-02 [Regla de negocio] suma calorías, macros y calorías sin macro del día", async () => {
    const [day] = (await stats(mixed, mixed)).days;

    expect(day).toMatchObject(EXPECTED.mixedDay);
  });

  it("STATS-03 [Regla de negocio] reparte las calorías por momento de comida", async () => {
    const [day] = (await stats(mixed, mixed)).days;

    expect(day.bySlot).toEqual(EXPECTED.mixedBySlot);
  });

  it("STATS-04 [Regla de negocio] estima los macros de un registro libre según su etiqueta", async () => {
    const [day] = (await stats(tagged, tagged)).days;

    expect(day).toMatchObject(EXPECTED.taggedDay);
  });

  it("STATS-05 [Borde] un día sin registros no cuenta como registrado y no suma nada", async () => {
    const [day] = (await stats(empty, empty)).days;

    expect(day).toMatchObject(EXPECTED.emptyDay);
    expect(Object.values(day.bySlot).every((v) => v === 0)).toBe(true);
  });

  it("STATS-06 [Regla de negocio] sin registro diario, la meta y el mantenimiento son los vigentes del perfil", async () => {
    const [day] = (await stats(empty, empty)).days;

    expect(day.goal).toBe(profile.targets.goalCalories);
    expect(day.maintenance).toBe(profile.targets.maintenanceCalories);
    expect(day.proteinG).toBe(profile.targets.macros.proteinG);
    expect(day.sportKcal).toBe(0);
  });

  it("STATS-07 [Regla de negocio] el deporte suma a la meta, al mantenimiento y a los carbohidratos (kcal / 4)", async () => {
    const [base] = (await stats(empty, empty)).days;
    const [day] = (await stats(sports, sports)).days;
    const log = (
      await client.get<{ goalCalories: number; carbsG: number }[]>(
        `/api/profiles/${profile.id}/daily-logs?startDate=${sports}&endDate=${sports}`
      )
    ).body[0];

    expect(day.sportKcal).toBe(EXPECTED.sportKcal);
    expect(day.sports).toEqual(EXPECTED.sportsDay);
    expect(day.goal).toBe(log.goalCalories + EXPECTED.sportKcal);
    expect(day.maintenance).toBe(base.maintenance + EXPECTED.sportKcal);
    expect(day.carbsG).toBeCloseTo(log.carbsG + EXPECTED.sportKcal / EXPECTED.sportKcalCarbsDivisor, 5);
  });

  it("STATS-08 [Contrato] indica si hay deportes en el rango o en el plan del perfil", async () => {
    expect((await stats(sports, sports)).hasSports).toBe(true);
    expect((await stats(empty, empty)).hasSports).toBe(false);
  });

  it("STATS-09 [Contrato] sin suplementos planificados, hasSupplements es falso", async () => {
    expect((await stats(mixed, tagged)).hasSupplements).toBe(false);
  });

  it("STATS-10 [Borde] el rango excluye los registros de días fuera de él", async () => {
    const res = await stats(empty, sports);

    expect(res.days.map((d) => d.calories)).toEqual(EXPECTED.rangeExcludedCalories);
  });
});
