import { beforeEach, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { recreateProfile, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

// POST /api/entries guarda las metas del día (DailyLog) como efecto secundario. Una petición que
// termina en 400/404 no debería dejar ese registro: el usuario no registró nada (HIP-05).

type DailyLog = { date: string };

const EXPECTED = {
  status: { badRequest: 400, notFound: 404 },
  mealSlot: "LUNCH",
  missingId: "no-existe-0000",
  overLimitItems: 21,
} as const;

const { status, missingId } = EXPECTED;

describe("ENTRY · POST /api/entries rechazado no deja registro de metas del día (HIP-05)", () => {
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

  const base = () => ({ profileId: profile.id, mealSlot: EXPECTED.mealSlot, date: utcDateKey(0) });

  const cases: { caso: string; extra: Record<string, unknown>; status: number }[] = [
    { caso: "foods: no es lista", extra: { foods: "x" }, status: status.badRequest },
    { caso: "foods: lista vacía", extra: { foods: [] }, status: status.badRequest },
    { caso: "foods: más de 20 ítems", extra: { foods: Array(EXPECTED.overLimitItems).fill({ foodId: missingId, quantity: 1 }) }, status: status.badRequest },
    { caso: "foods: ítem con cantidad 0", extra: { foods: [{ foodId: missingId, quantity: 0 }] }, status: status.badRequest },
    { caso: "foods: alimento inexistente", extra: { foods: [{ foodId: missingId, quantity: 1 }] }, status: status.notFound },
    { caso: "mealTemplateId vacío", extra: { mealTemplateId: "" }, status: status.badRequest },
    { caso: "mealTemplateId inexistente", extra: { mealTemplateId: missingId }, status: status.notFound },
    { caso: "alimento libre sin calorías", extra: { freeDescription: "Algo" }, status: status.badRequest },
    { caso: "alimento libre con calorías 0", extra: { freeDescription: "Algo", calories: 0 }, status: status.badRequest },
    { caso: "alimento suelto inexistente", extra: { foodId: missingId, quantity: 1 }, status: status.notFound },
    { caso: "alimento suelto con cantidad 0", extra: { foodId: missingId, quantity: 0 }, status: status.badRequest },
    { caso: "sin alimento ni descripción", extra: {}, status: status.badRequest },
  ];

  it.each(cases)("ENTRY-55 [Efecto lateral] $caso → $status y no se guardan las metas del día", async ({ extra, status: expectedStatus }) => {
    expect(await snapshotDates()).toEqual([]);

    const res = await client.post<ErrorBody>("/api/entries", { ...base(), ...extra });

    expect(res.status).toBe(expectedStatus);
    expect(await snapshotDates()).toEqual([]);
  });
});
