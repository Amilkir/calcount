import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

// Regla (HIP-02): fecha real, desde 2020-01-01 hasta hoy UTC + 1 día; peso entre 20 y 400 (extremos incluidos).

type WeightLog = { date: string; weightKg: number };

// Las fechas son funciones: se calculan justo antes de enviar para no cruzar la medianoche UTC entre definición y uso.
const EXPECTED = {
  status: { created: 201, badRequest: 400 },
  invalidDateOrWeightMessage: "Fecha o peso inválidos.",
  accepted: [
    { caso: "hoy", date: () => utcDateKey(0), weightKg: 80 },
    { caso: "mañana (margen para zonas adelantadas a UTC)", date: () => utcDateKey(1), weightKg: 80 },
    { caso: "2020-01-01 (primer día permitido)", date: () => "2020-01-01", weightKg: 80 },
    { caso: "peso mínimo 20", date: () => utcDateKey(0), weightKg: 20 },
    { caso: "peso máximo 400", date: () => utcDateKey(0), weightKg: 400 },
  ] as { caso: string; date: () => string; weightKg: number }[],
  rejected: [
    { caso: "pasado mañana (futuro)", date: () => utcDateKey(2), weightKg: 80 },
    { caso: "2019-12-31 (un día antes del mínimo)", date: () => "2019-12-31", weightKg: 80 },
    { caso: "2026-02-30 (no existe)", date: () => "2026-02-30", weightKg: 80 },
    { caso: "2026-13-45 (forma válida, fecha imposible)", date: () => "2026-13-45", weightKg: 80 },
    { caso: "9999-99-99", date: () => "9999-99-99", weightKg: 80 },
    { caso: "texto libre 'hola'", date: () => "hola", weightKg: 80 },
    { caso: "fecha ausente", date: () => undefined, weightKg: 80 },
    { caso: "fecha numérica", date: () => 20261218, weightKg: 80 },
    { caso: "peso 19.9 (bajo el mínimo)", date: () => utcDateKey(0), weightKg: 19.9 },
    { caso: "peso 400.1 (sobre el máximo)", date: () => utcDateKey(0), weightKg: 400.1 },
    { caso: "peso como texto", date: () => utcDateKey(0), weightKg: "80" },
    { caso: "peso ausente", date: () => utcDateKey(0), weightKg: undefined },
  ] as { caso: string; date: () => unknown; weightKg: unknown }[],
  futureRejected: { validDaysAgo: 0, validWeightKg: 70, futureDaysAhead: 2, futureWeightKg: 99 },
};

const { status } = EXPECTED;

describe("WEIGHT · pesos: validación de fecha y peso", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  beforeAll(async () => {
    client = clientFor("C");
    profile = await ensureProfile(client);
  });

  // El peso del perfil sale del registro más reciente: cada test parte sin registros.
  afterEach(async () => {
    const current = await client.get<{ logs: WeightLog[] }>(`/api/profiles/${profile.id}/weights`);
    for (const log of current.body.logs) {
      await client.delete(`/api/profiles/${profile.id}/weights?date=${log.date}`);
    }
  });

  const post = (date: unknown, weightKg: unknown) =>
    client.post<{ date?: string; weightKg?: number; error?: string }>(
      `/api/profiles/${profile.id}/weights`,
      { date, weightKg }
    );

  const savedDates = async () =>
    (await client.get<{ logs: WeightLog[] }>(`/api/profiles/${profile.id}/weights`)).body.logs.map(
      (l) => l.date
    );

  it.each(EXPECTED.accepted)("WEIGHT-17 [Borde] acepta: $caso", async ({ date, weightKg }) => {
    const sent = date();
    const res = await post(sent, weightKg);

    expect(res.status).toBe(status.created);
    expect(res.body.date).toBe(sent);
    expect(res.body.weightKg).toBe(weightKg);
    expect(await savedDates()).toContain(sent);
  });

  it.each(EXPECTED.rejected)("WEIGHT-18 [Validación] rechaza con 400: $caso", async ({ date, weightKg }) => {
    const res = await post(date(), weightKg);

    expect(res.status).toBe(status.badRequest);
    expect(res.body.error).toBe(EXPECTED.invalidDateOrWeightMessage);
    expect(await savedDates()).toEqual([]);
  });

  it("WEIGHT-19 [Efecto lateral] un peso con fecha futura rechazado no cambia el peso del perfil", async () => {
    const c = EXPECTED.futureRejected;
    await post(utcDateKey(c.validDaysAgo), c.validWeightKg);
    const before = await client.get<ProfileResponse>(`/api/profiles/${profile.id}`);
    expect(before.body.weightKg).toBe(c.validWeightKg);

    const future = await post(utcDateKey(c.futureDaysAhead), c.futureWeightKg);
    expect(future.status).toBe(status.badRequest);

    const after = await client.get<ProfileResponse>(`/api/profiles/${profile.id}`);
    expect(after.body.weightKg).toBe(c.validWeightKg);
  });
});
