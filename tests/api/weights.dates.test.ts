import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { utcDateKey } from "./helpers/dates";
import { ensureProfile, type ProfileResponse } from "./helpers/profiles";
import { clientFor } from "./helpers/sessions";

// HIP-02: POST /api/profiles/:id/weights valida la fecha (día real, desde 2020-01-01, hasta hoy UTC + 1)
// y el peso (20 a 400, ambos extremos incluidos).
// Se usa el usuario C: estas pruebas escriben pesos y mueven el peso del perfil.

type WeightLog = { date: string; weightKg: number };

describe("pesos: validación de fecha y peso (HIP-02)", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  beforeAll(async () => {
    client = clientFor("C");
    profile = await ensureProfile(client);
  });

  // Cada test parte sin registros de peso: el peso del perfil sale del registro más reciente,
  // así que un registro dejado por otro test cambiaría el resultado.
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

  // Valores límite: el borde mismo es válido.
  const accepted: { caso: string; date: () => string; weightKg: number }[] = [
    { caso: "hoy", date: () => utcDateKey(0), weightKg: 80 },
    { caso: "mañana (margen para zonas adelantadas a UTC)", date: () => utcDateKey(1), weightKg: 80 },
    { caso: "2020-01-01 (primer día permitido)", date: () => "2020-01-01", weightKg: 80 },
    { caso: "peso mínimo 20", date: () => utcDateKey(0), weightKg: 20 },
    { caso: "peso máximo 400", date: () => utcDateKey(0), weightKg: 400 },
  ];

  it.each(accepted)("acepta: $caso", async ({ date, weightKg }) => {
    const sent = date();
    const res = await post(sent, weightKg);

    expect(res.status).toBe(201);
    expect(res.body.date).toBe(sent);
    expect(res.body.weightKg).toBe(weightKg);
    expect(await savedDates()).toContain(sent);
  });

  const rejected: { caso: string; date: () => unknown; weightKg: unknown }[] = [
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
  ];

  it.each(rejected)("rechaza con 400: $caso", async ({ date, weightKg }) => {
    const sent = date();
    const res = await post(sent, weightKg);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Fecha o peso inválidos.");
    // El 400 dice lo que la API respondió; esto confirma que además no guardó nada.
    expect(await savedDates()).toEqual([]);
  });

  it("un peso con fecha futura rechazado no cambia el peso del perfil", async () => {
    await post(utcDateKey(0), 70);
    const before = await client.get<ProfileResponse>(`/api/profiles/${profile.id}`);
    expect(before.body.weightKg).toBe(70);

    const future = await post(utcDateKey(2), 99);
    expect(future.status).toBe(400);

    // Si se hubiera guardado, "el registro más reciente" sería el de 99 kg y movería las calorías.
    const after = await client.get<ProfileResponse>(`/api/profiles/${profile.id}`);
    expect(after.body.weightKg).toBe(70);
  });
});
