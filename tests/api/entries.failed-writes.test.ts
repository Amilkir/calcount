import { beforeEach, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { recreateProfile, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

// POST /api/entries guarda las metas del día (DailyLog) como efecto secundario. Una petición que
// termina en 400/404 no debería dejar ese registro: el usuario no registró nada.

type DailyLog = { date: string };

describe("POST /api/entries rechazado no deja registro de metas del día", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  beforeEach(async () => {
    client = clientFor("C");
    profile = await recreateProfile(client);
  });

  const snapshotDates = async () =>
    (
      await client.get<DailyLog[]>(
        `/api/profiles/${profile.id}/daily-logs?startDate=2000-01-01&endDate=9999-12-31`
      )
    ).body.map((l) => l.date);

  const base = () => ({ profileId: profile.id, mealSlot: "LUNCH", date: utcDateKey(0) });
  const missing = "no-existe-0000";

  const cases: { caso: string; extra: Record<string, unknown>; status: number }[] = [
    { caso: "foods: no es lista", extra: { foods: "x" }, status: 400 },
    { caso: "foods: lista vacía", extra: { foods: [] }, status: 400 },
    { caso: "foods: más de 20 ítems", extra: { foods: Array(21).fill({ foodId: missing, quantity: 1 }) }, status: 400 },
    { caso: "foods: ítem con cantidad 0", extra: { foods: [{ foodId: missing, quantity: 0 }] }, status: 400 },
    { caso: "foods: alimento inexistente", extra: { foods: [{ foodId: missing, quantity: 1 }] }, status: 404 },
    { caso: "mealTemplateId vacío", extra: { mealTemplateId: "" }, status: 400 },
    { caso: "mealTemplateId inexistente", extra: { mealTemplateId: missing }, status: 404 },
    { caso: "alimento libre sin calorías", extra: { freeDescription: "Algo" }, status: 400 },
    { caso: "alimento libre con calorías 0", extra: { freeDescription: "Algo", calories: 0 }, status: 400 },
    { caso: "alimento suelto inexistente", extra: { foodId: missing, quantity: 1 }, status: 404 },
    { caso: "alimento suelto con cantidad 0", extra: { foodId: missing, quantity: 0 }, status: 400 },
    { caso: "sin alimento ni descripción", extra: {}, status: 400 },
  ];

  it.each(cases)("$caso → $status y no se guardan las metas del día", async ({ extra, status }) => {
    expect(await snapshotDates()).toEqual([]);

    const res = await client.post<ErrorBody>("/api/entries", { ...base(), ...extra });

    expect(res.status).toBe(status);
    expect(await snapshotDates()).toEqual([]);
  });
});
