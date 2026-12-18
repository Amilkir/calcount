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

describe("estadísticas: contenido calculado", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const [mixed, empty, sports, tagged] = [-100, -99, -98, -97].map(utcDateKey);

  const stats = async (startDate: string, endDate: string) =>
    (await client.get<Stats>(`/api/profiles/${profile.id}/stats?startDate=${startDate}&endDate=${endDate}`)).body;

  const addEntry = (date: string, mealSlot: string, body: Record<string, unknown>) =>
    client.post("/api/entries", { profileId: profile.id, date, mealSlot, ...body });

  beforeAll(async () => {
    client = clientFor("E");
    profile = await ensureProfile(client);

    const carbsNoMacros = await createFood(client, { calories: 200, foodType: "CARBOHIDRATOS" });
    const withMacros = await createFood(client, { calories: 200, protein: 10, carbs: 20, fat: 5 });

    // Un día con registros de las cuatro clases: estimado por tipo, exacto, libre con macros y libre sin macros.
    await addEntry(mixed, "BREAKFAST", { foodId: carbsNoMacros.id, quantity: 150 });
    await addEntry(mixed, "LUNCH", { foodId: withMacros.id, quantity: 100 });
    await addEntry(mixed, "DINNER", { freeDescription: "Pizza", calories: 350, protein: 20, carbs: 30, fat: 10 });
    await addEntry(mixed, "SNACK", { freeDescription: "Café", calories: 5 });

    await addEntry(tagged, "EXTRA", { freeDescription: "Pollo [PROTEINAS]", calories: 200 });

    await client.put(`/api/profiles/${profile.id}/daily-logs`, {
      date: sports,
      sportsDone: [{ sport: "FOOTBALL", minutes: 60 }],
    });
  }, 120_000);

  it("devuelve un elemento por día, en orden, con las fechas pedidas", async () => {
    const res = await stats(mixed, tagged);

    expect(res.startDate).toBe(mixed);
    expect(res.endDate).toBe(tagged);
    expect(res.days.map((d) => d.date)).toEqual([mixed, empty, sports, tagged]);
  });

  it("suma calorías, macros y calorías sin macro del día", async () => {
    const [day] = (await stats(mixed, mixed)).days;

    expect(day).toMatchObject({
      logged: true,
      calories: 855,
      protein: 30,
      carbs: 125, // 75 estimados (300 kcal / 4) + 20 + 30
      fat: 15,
      otherKcal: 5,
    });
  });

  it("reparte las calorías por momento de comida", async () => {
    const [day] = (await stats(mixed, mixed)).days;

    expect(day.bySlot).toEqual({ BREAKFAST: 300, LUNCH: 200, DINNER: 350, SNACK: 5, EXTRA: 0 });
  });

  it("estima los macros de un registro libre según su etiqueta", async () => {
    const [day] = (await stats(tagged, tagged)).days;

    expect(day).toMatchObject({ calories: 200, protein: 50, carbs: 0, fat: 0, otherKcal: 0 });
  });

  it("un día sin registros no cuenta como registrado y no suma nada", async () => {
    const [day] = (await stats(empty, empty)).days;

    expect(day).toMatchObject({ logged: false, calories: 0, protein: 0, carbs: 0, fat: 0, otherKcal: 0 });
    expect(Object.values(day.bySlot).every((v) => v === 0)).toBe(true);
  });

  it("sin registro diario, la meta y el mantenimiento son los vigentes del perfil", async () => {
    const [day] = (await stats(empty, empty)).days;

    expect(day.goal).toBe(profile.targets.goalCalories);
    expect(day.maintenance).toBe(profile.targets.maintenanceCalories);
    expect(day.proteinG).toBe(profile.targets.macros.proteinG);
    expect(day.sportKcal).toBe(0);
  });

  it("el deporte suma a la meta, al mantenimiento y a los carbohidratos (kcal / 4)", async () => {
    const [base] = (await stats(empty, empty)).days;
    const [day] = (await stats(sports, sports)).days;
    const log = (
      await client.get<{ goalCalories: number; carbsG: number }[]>(
        `/api/profiles/${profile.id}/daily-logs?startDate=${sports}&endDate=${sports}`
      )
    ).body[0];

    expect(day.sportKcal).toBe(479);
    expect(day.sports).toEqual([{ sport: "FOOTBALL", minutes: 60, kcal: 479 }]);
    expect(day.goal).toBe(log.goalCalories + 479);
    expect(day.maintenance).toBe(base.maintenance + 479);
    expect(day.carbsG).toBeCloseTo(log.carbsG + 479 / 4, 5);
  });

  it("indica si hay deportes en el rango o en el plan del perfil", async () => {
    expect((await stats(sports, sports)).hasSports).toBe(true);
    expect((await stats(empty, empty)).hasSports).toBe(false);
  });

  it("sin suplementos planificados, hasSupplements es falso", async () => {
    expect((await stats(mixed, tagged)).hasSupplements).toBe(false);
  });

  it("el rango excluye los registros de días fuera de él", async () => {
    const res = await stats(empty, sports);

    expect(res.days.map((d) => d.calories)).toEqual([0, 0]);
  });
});
