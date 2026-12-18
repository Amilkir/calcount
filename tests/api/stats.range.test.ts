import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { utcDateKey } from "./helpers/dates";
import { ensureProfile, type ProfileResponse } from "./helpers/profiles";
import { clientFor } from "./helpers/sessions";

// HIP-03: antes el servidor construía el rango día por día ANTES de comprobar el límite de 366 días.
// Con 2000-01-01 → 9999-12-31 tardaba ~23 s y consumía memoria. Ahora el tamaño se calcula con una
// resta y el rango excesivo se rechaza al instante. Usuario C (propietario) y B (intruso).

const MAX_RANGE_DAYS = 366;

// Umbral GENEROSO a propósito: se quiere distinguir "milisegundos" de "decenas de segundos", no
// medir rendimiento fino (un límite ajustado haría el test intermitente según la máquina).
const FAST_ENOUGH_MS = 5_000;

describe("estadísticas: validación del rango de fechas (HIP-03)", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const stats = (startDate: string, endDate: string, who: ApiClient = client) =>
    who.get<{ error?: string }>(
      `/api/profiles/${profile.id}/stats?startDate=${startDate}&endDate=${endDate}`
    );

  beforeAll(async () => {
    client = clientFor("C");
    profile = await ensureProfile(client);
    // Calentamiento: la primera petición a la ruta compila en `next dev` y no debe contar en el tiempo.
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

  // Valores límite del tamaño: 366 días incluidos ambos extremos es lo máximo permitido.
  it(`acepta un rango de exactamente ${MAX_RANGE_DAYS} días`, async () => {
    const res = await stats(utcDateKey(-(MAX_RANGE_DAYS - 1)), utcDateKey(0));
    expect(res.status).toBe(200);
  });

  it(`rechaza un rango de ${MAX_RANGE_DAYS + 1} días (un día de más)`, async () => {
    const res = await stats(utcDateKey(-MAX_RANGE_DAYS), utcDateKey(0));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(`El rango puede tener hasta ${MAX_RANGE_DAYS} días.`);
  });

  it("acepta un rango de un solo día (inicio = fin)", async () => {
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
    const res = await client.get<{ error?: string }>(`/api/profiles/${profile.id}/stats`);
    expect(res.status).toBe(400);
  });

  it("B no puede consultar las estadísticas del perfil de C (404)", async () => {
    const res = await stats(utcDateKey(-5), utcDateKey(0), clientFor("B"));
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Perfil no encontrado.");
  });
});
