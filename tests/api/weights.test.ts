import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { recreateProfile, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

type WeightLog = { id: string; profileId: string; date: string; weightKg: number };
type WeightsResponse = {
  logs: WeightLog[];
  estimate: Record<string, unknown>;
};

// Las fechas se expresan como desfase en días respecto de hoy (UTC) y se resuelven con utcDateKey al ejecutar el test.
const EXPECTED = {
  status: { ok: 200, created: 201, badRequest: 400, notFound: 404 },
  messages: {
    invalidDateOrWeight: "Fecha o peso inválidos.",
    invalidDate: "Fecha inválida.",
    logNotFound: "Registro no encontrado.",
    profileNotFound: "Perfil no encontrado.",
  },
  malformedJson: "{no es json",

  // POST
  create: { daysAgo: -3, weightKg: 72.5 },
  replace: { daysAgo: -3, first: 80, second: 79.2 },
  rejectedDaysAgo: -1,
  weightsRejected: [
    { caso: "peso como texto", weightKg: "80" },
    { caso: "peso nulo", weightKg: null },
    { caso: "peso ausente", weightKg: undefined },
    { caso: "peso booleano", weightKg: true },
  ],

  // GET
  order: [
    { daysAgo: -9, weightKg: 80 }, // más antiguo
    { daysAgo: -5, weightKg: 79 },
    { daysAgo: -1, weightKg: 78 }, // más reciente
  ],
  estimateKeys: ["avgIntake", "loggedDays", "observedTdee", "reason", "slopeKgPerWeek", "spanDays"],

  // Peso del perfil (el perfil parte con 80 kg)
  profileWeight: {
    latestWins: { older: { daysAgo: -2, weightKg: 85 }, newer: { daysAgo: -1, weightKg: 90 }, result: 90 },
    olderIgnored: { newer: { daysAgo: -1, weightKg: 90 }, older: { daysAgo: -5, weightKg: 70 }, result: 90 },
    deleteLatest: { older: { daysAgo: -2, weightKg: 85 }, newer: { daysAgo: -1, weightKg: 90 }, result: 85 },
    deleteLast: { only: { daysAgo: -1, weightKg: 88 }, result: 88 },
    recalculated: { daysAgo: -1, weightKg: 90 },
  },

  // DELETE
  deleteOne: { a: { daysAgo: -3, weightKg: 80 }, b: { daysAgo: -2, weightKg: 81 } },
  deleteOkBody: { ok: true },
  deleteMissingDaysAgo: -1,
  deleteTwice: { daysAgo: -1, weightKg: 80 },
  deleteInvalid: [
    { caso: "sin fecha", query: "" },
    { caso: "fecha vacía", query: "?date=" },
    { caso: "día inexistente", query: "?date=2026-02-30" },
    { caso: "formato incorrecto", query: "?date=hoy" },
  ],

  // Autorización
  owner: { daysAgo: -1, weightKg: 80 },
  intruder: { daysAgo: -2, weightKg: 55 },
};

const { status, messages } = EXPECTED;

describe("WEIGHT · pesos: contenido y efectos sobre el perfil", () => {
  let client: ApiClient;
  let intruder: ApiClient;
  let profile: ProfileResponse;

  const base = () => `/api/profiles/${profile.id}/weights`;
  const post = (date: unknown, weightKg: unknown, who: ApiClient = client) =>
    who.post<WeightLog & ErrorBody>(base(), { date, weightKg });
  const logs = async () => (await client.get<WeightsResponse>(base())).body.logs;
  const profileWeight = async () =>
    (await client.get<ProfileResponse[]>("/api/profiles")).body[0].weightKg;

  beforeAll(async () => {
    client = clientFor("C");
    intruder = clientFor("B");
    profile = await recreateProfile(client); // 80 kg
  }, 120_000);

  afterEach(async () => {
    for (const log of await logs()) await client.delete(`${base()}?date=${log.date}`);
  });

  describe("POST", () => {
    it("WEIGHT-01 [Contrato] crea el registro y responde 201 con su contenido", async () => {
      const date = utcDateKey(EXPECTED.create.daysAgo);
      const res = await post(date, EXPECTED.create.weightKg);

      expect(res.status).toBe(status.created);
      expect(res.body).toMatchObject({ profileId: profile.id, date, weightKg: EXPECTED.create.weightKg });
      expect(res.body.id).toEqual(expect.any(String));
      expect(await logs()).toHaveLength(1);
    });

    it("WEIGHT-02 [Regla de negocio] un segundo registro el mismo día reemplaza el peso en lugar de duplicarlo", async () => {
      const date = utcDateKey(EXPECTED.replace.daysAgo);
      const first = await post(date, EXPECTED.replace.first);
      const second = await post(date, EXPECTED.replace.second);

      expect(second.status).toBe(status.created);
      expect(second.body.id).toBe(first.body.id);
      expect(await logs()).toEqual([expect.objectContaining({ date, weightKg: EXPECTED.replace.second })]);
    });

    it.each(EXPECTED.weightsRejected)("WEIGHT-03 [Validación] rechaza el peso: $caso", async ({ weightKg }) => {
      const res = await post(utcDateKey(EXPECTED.rejectedDaysAgo), weightKg);

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.invalidDateOrWeight);
      expect(await logs()).toEqual([]);
    });

    it("WEIGHT-04 [Validación] responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("POST", base(), EXPECTED.malformedJson);

      expect(res.status).toBe(status.badRequest);
    });
  });

  describe("GET", () => {
    it("WEIGHT-05 [Contrato] devuelve los registros del más reciente al más antiguo, con la estimación", async () => {
      const [old, mid, recent] = EXPECTED.order.map((o) => utcDateKey(o.daysAgo));
      const [oldKg, midKg, recentKg] = EXPECTED.order.map((o) => o.weightKg);
      for (const [date, kg] of [[mid, midKg], [recent, recentKg], [old, oldKg]] as const) await post(date, kg);

      const res = await client.get<WeightsResponse>(base());

      expect(res.status).toBe(status.ok);
      expect(res.body.logs.map((l) => l.date)).toEqual([recent, mid, old]);
      expect(Object.keys(res.body.estimate).sort()).toEqual(EXPECTED.estimateKeys);
    });

    it("WEIGHT-06 [Borde] sin registros devuelve una lista vacía", async () => {
      const res = await client.get<WeightsResponse>(base());

      expect(res.status).toBe(status.ok);
      expect(res.body.logs).toEqual([]);
    });
  });

  describe("peso del perfil", () => {
    it("WEIGHT-07 [Regla de negocio] pasa a ser el del registro con la fecha más reciente", async () => {
      const c = EXPECTED.profileWeight.latestWins;
      await post(utcDateKey(c.older.daysAgo), c.older.weightKg);
      await post(utcDateKey(c.newer.daysAgo), c.newer.weightKg);

      expect(await profileWeight()).toBe(c.result);
    });

    it("WEIGHT-08 [Regla de negocio] un registro más antiguo no cambia el peso del perfil", async () => {
      const c = EXPECTED.profileWeight.olderIgnored;
      await post(utcDateKey(c.newer.daysAgo), c.newer.weightKg);
      await post(utcDateKey(c.older.daysAgo), c.older.weightKg);

      expect(await profileWeight()).toBe(c.result);
    });

    it("WEIGHT-09 [Regla de negocio] al borrar el más reciente vuelve al anterior", async () => {
      const c = EXPECTED.profileWeight.deleteLatest;
      await post(utcDateKey(c.older.daysAgo), c.older.weightKg);
      await post(utcDateKey(c.newer.daysAgo), c.newer.weightKg);
      await client.delete(`${base()}?date=${utcDateKey(c.newer.daysAgo)}`);

      expect(await profileWeight()).toBe(c.result);
    });

    it("WEIGHT-10 [Borde] al borrar el último registro el peso del perfil se mantiene", async () => {
      const c = EXPECTED.profileWeight.deleteLast;
      await post(utcDateKey(c.only.daysAgo), c.only.weightKg);
      await client.delete(`${base()}?date=${utcDateKey(c.only.daysAgo)}`);

      expect(await profileWeight()).toBe(c.result);
    });

    it("WEIGHT-11 [Regla de negocio] las metas del perfil se recalculan con el nuevo peso", async () => {
      const c = EXPECTED.profileWeight.recalculated;
      const before = (await client.get<ProfileResponse[]>("/api/profiles")).body[0].targets.bmr;
      await post(utcDateKey(c.daysAgo), c.weightKg);
      const after = (await client.get<ProfileResponse[]>("/api/profiles")).body[0].targets.bmr;

      expect(after).toBeGreaterThan(before);
    });
  });

  describe("DELETE", () => {
    it("WEIGHT-12 [Contrato] borra el registro de esa fecha y deja los demás", async () => {
      const [a, b] = [EXPECTED.deleteOne.a, EXPECTED.deleteOne.b].map((o) => utcDateKey(o.daysAgo));
      await post(a, EXPECTED.deleteOne.a.weightKg);
      await post(b, EXPECTED.deleteOne.b.weightKg);
      const res = await client.delete<{ ok: boolean }>(`${base()}?date=${a}`);

      expect(res.status).toBe(status.ok);
      expect(res.body).toEqual(EXPECTED.deleteOkBody);
      expect((await logs()).map((l) => l.date)).toEqual([b]);
    });

    it("WEIGHT-13 [Borde] responde 404 si no hay registro en esa fecha", async () => {
      const res = await client.delete<ErrorBody>(`${base()}?date=${utcDateKey(EXPECTED.deleteMissingDaysAgo)}`);

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.logNotFound);
    });

    it("WEIGHT-14 [Borde] un segundo DELETE de la misma fecha responde 404", async () => {
      const date = utcDateKey(EXPECTED.deleteTwice.daysAgo);
      await post(date, EXPECTED.deleteTwice.weightKg);
      await client.delete(`${base()}?date=${date}`);
      const again = await client.delete<ErrorBody>(`${base()}?date=${date}`);

      expect(again.status).toBe(status.notFound);
    });

    it.each(EXPECTED.deleteInvalid)("WEIGHT-15 [Validación] rechaza el DELETE: $caso", async ({ query }) => {
      const res = await client.delete<ErrorBody>(`${base()}${query}`);

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.invalidDate);
    });
  });

  describe("autorización", () => {
    it("WEIGHT-16 [Autorización] B recibe 404 en GET, POST y DELETE sobre los pesos de C, y no cambia nada", async () => {
      const date = utcDateKey(EXPECTED.owner.daysAgo);
      await post(date, EXPECTED.owner.weightKg);

      const read = await intruder.get<ErrorBody>(base());
      const write = await post(utcDateKey(EXPECTED.intruder.daysAgo), EXPECTED.intruder.weightKg, intruder);
      const remove = await intruder.delete<ErrorBody>(`${base()}?date=${date}`);

      for (const res of [read, write, remove]) {
        expect(res.status).toBe(status.notFound);
        expect(res.body.error).toBe(messages.profileNotFound);
      }
      expect(await logs()).toEqual([expect.objectContaining({ date, weightKg: EXPECTED.owner.weightKg })]);
      expect(await profileWeight()).toBe(EXPECTED.owner.weightKg);
    });
  });
});
