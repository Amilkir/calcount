import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

// Regla (HIP-03): el rango de estadísticas tiene un máximo de días.
const MAX_RANGE_DAYS = 366;

// Antes un rango como 2000-01-01 → 9999-12-31 tardaba ~23 s en rechazarse. El umbral es holgado a
// propósito: separa "milisegundos" de "decenas de segundos" sin volver el test dependiente de la máquina.
const FAST_ENOUGH_MS = 5_000;

const EXPECTED = {
  status: { ok: 200, badRequest: 400, notFound: 404 },
  messages: {
    rangeTooLarge: `El rango puede tener hasta ${MAX_RANGE_DAYS} días.`,
    invalidRange: "Rango de fechas inválido.",
    profileNotFound: "Perfil no encontrado.",
  },
  hugeRange: { start: "2000-01-01", end: "9999-12-31" },
  fastEnoughMs: FAST_ENOUGH_MS,
  // Desfases en días respecto de hoy (UTC)
  exactMaxStartDaysAgo: -(MAX_RANGE_DAYS - 1),
  overMaxStartDaysAgo: -MAX_RANGE_DAYS,
  intruderStartDaysAgo: -5,
  // Los valores dependientes de la fecha son funciones: se calculan justo antes de enviar.
  invalidRanges: [
    { caso: "inicio posterior al fin", start: () => utcDateKey(0), end: () => utcDateKey(-1) },
    { caso: "fecha de inicio que no existe", start: () => "2026-02-30", end: () => utcDateKey(0) },
    { caso: "fecha de fin que no existe", start: () => utcDateKey(-5), end: () => "2026-13-45" },
    { caso: "texto en lugar de fecha", start: () => "hola", end: () => utcDateKey(0) },
  ],
};

const { status, messages } = EXPECTED;

describe("STATS · estadísticas: validación del rango de fechas", () => {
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

  it("STATS-11 [Seguridad] rechaza con 400 un rango de miles de años y lo hace rápido", async () => {
    const started = Date.now();
    const res = await stats(EXPECTED.hugeRange.start, EXPECTED.hugeRange.end);
    const elapsed = Date.now() - started;

    expect(res.status).toBe(status.badRequest);
    expect(res.body.error).toBe(messages.rangeTooLarge);
    expect(elapsed).toBeLessThan(EXPECTED.fastEnoughMs);
  });

  it(`STATS-12 [Borde] acepta un rango de exactamente ${MAX_RANGE_DAYS} días`, async () => {
    const res = await stats(utcDateKey(EXPECTED.exactMaxStartDaysAgo), utcDateKey(0));
    expect(res.status).toBe(status.ok);
  });

  it(`STATS-13 [Borde] rechaza un rango de ${MAX_RANGE_DAYS + 1} días`, async () => {
    const res = await stats(utcDateKey(EXPECTED.overMaxStartDaysAgo), utcDateKey(0));

    expect(res.status).toBe(status.badRequest);
    expect(res.body.error).toBe(messages.rangeTooLarge);
  });

  it("STATS-14 [Borde] acepta un rango de un solo día", async () => {
    const res = await stats(utcDateKey(0), utcDateKey(0));
    expect(res.status).toBe(status.ok);
  });

  it.each(EXPECTED.invalidRanges)("STATS-15 [Validación] responde 400 con rango inválido: $caso", async ({ start, end }) => {
    const res = await stats(start(), end());

    expect(res.status).toBe(status.badRequest);
    expect(res.body.error).toBe(messages.invalidRange);
  });

  it("STATS-16 [Validación] responde 400 si faltan las fechas", async () => {
    const res = await client.get<ErrorBody>(`/api/profiles/${profile.id}/stats`);
    expect(res.status).toBe(status.badRequest);
  });

  it("STATS-17 [Autorización] B no puede consultar las estadísticas del perfil de C (404)", async () => {
    const res = await stats(utcDateKey(EXPECTED.intruderStartDaysAgo), utcDateKey(0), clientFor("B"));

    expect(res.status).toBe(status.notFound);
    expect(res.body.error).toBe(messages.profileNotFound);
  });
});
