import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

const MAX_RANGE_DAYS = 366;

// Antes un rango como 2000-01-01 → 9999-12-31 tardaba ~23 s en rechazarse. El umbral es holgado a
// propósito: separa "milisegundos" de "decenas de segundos" sin volver el test dependiente de la máquina.
const FAST_ENOUGH_MS = 5_000;

describe("estadísticas: validación del rango de fechas", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const stats = (startDate: string, endDate: string, who: ApiClient = client) =>
    who.get<ErrorBody>(`/api/profiles/${profile.id}/stats?startDate=${startDate}&endDate=${endDate}`);

  beforeAll(async () => {
    client = clientFor("C");
    profile = await ensureProfile(client);
    // La primera petición a una ruta compila en `next dev` y no debe contar en la medición.
    await stats(utcDateKey(0), utcDateKey(0));
  }, 120_000);

  it("rechaza con 400 un rango de miles de años y lo hace rápido", async () => {
    const started = Date.now();
    const res = await stats("2000-01-01", "9999-12-31");
    const elapsed = Date.now() - started;

    expect(res.status).toBe(400);
    expect(res.body.error).toBe(`El rango puede tener hasta ${MAX_RANGE_DAYS} días.`);
    expect(elapsed).toBeLessThan(FAST_ENOUGH_MS);
  });

  it(`acepta un rango de exactamente ${MAX_RANGE_DAYS} días`, async () => {
    const res = await stats(utcDateKey(-(MAX_RANGE_DAYS - 1)), utcDateKey(0));
    expect(res.status).toBe(200);
  });

  it(`rechaza un rango de ${MAX_RANGE_DAYS + 1} días`, async () => {
    const res = await stats(utcDateKey(-MAX_RANGE_DAYS), utcDateKey(0));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe(`El rango puede tener hasta ${MAX_RANGE_DAYS} días.`);
  });

  it("acepta un rango de un solo día", async () => {
    const res = await stats(utcDateKey(0), utcDateKey(0));
    expect(res.status).toBe(200);
  });

  it.each([
    ["inicio posterior al fin", utcDateKey(0), utcDateKey(-1)],
    ["fecha de inicio que no existe", "2026-02-30", utcDateKey(0)],
    ["fecha de fin que no existe", utcDateKey(-5), "2026-13-45"],
    ["texto en lugar de fecha", "hola", utcDateKey(0)],
  ])("responde 400 con rango inválido: %s", async (_caso, start, end) => {
    const res = await stats(start, end);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Rango de fechas inválido.");
  });

  it("responde 400 si faltan las fechas", async () => {
    const res = await client.get<ErrorBody>(`/api/profiles/${profile.id}/stats`);
    expect(res.status).toBe(400);
  });

  it("B no puede consultar las estadísticas del perfil de C (404)", async () => {
    const res = await stats(utcDateKey(-5), utcDateKey(0), clientFor("B"));

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Perfil no encontrado.");
  });
});
