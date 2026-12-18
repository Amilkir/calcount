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

describe("pesos: contenido y efectos sobre el perfil", () => {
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
    it("crea el registro y responde 201 con su contenido", async () => {
      const date = utcDateKey(-3);
      const res = await post(date, 72.5);

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ profileId: profile.id, date, weightKg: 72.5 });
      expect(res.body.id).toEqual(expect.any(String));
      expect(await logs()).toHaveLength(1);
    });

    it("un segundo registro el mismo día reemplaza el peso en lugar de duplicarlo", async () => {
      const date = utcDateKey(-3);
      const first = await post(date, 80);
      const second = await post(date, 79.2);

      expect(second.status).toBe(201);
      expect(second.body.id).toBe(first.body.id);
      expect(await logs()).toEqual([expect.objectContaining({ date, weightKg: 79.2 })]);
    });

    it.each([
      ["peso como texto", "80"],
      ["peso nulo", null],
      ["peso ausente", undefined],
      ["peso booleano", true],
    ])("rechaza: %s", async (_caso, weightKg) => {
      const res = await post(utcDateKey(-1), weightKg);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Fecha o peso inválidos.");
      expect(await logs()).toEqual([]);
    });

    it("responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("POST", base(), "{no es json");

      expect(res.status).toBe(400);
    });
  });

  describe("GET", () => {
    it("devuelve los registros del más reciente al más antiguo, con la estimación", async () => {
      const [old, mid, recent] = [-9, -5, -1].map(utcDateKey);
      for (const [date, kg] of [[mid, 79], [recent, 78], [old, 80]] as const) await post(date, kg);

      const res = await client.get<WeightsResponse>(base());

      expect(res.status).toBe(200);
      expect(res.body.logs.map((l) => l.date)).toEqual([recent, mid, old]);
      expect(Object.keys(res.body.estimate).sort()).toEqual(
        ["avgIntake", "loggedDays", "observedTdee", "reason", "slopeKgPerWeek", "spanDays"]
      );
    });

    it("sin registros devuelve una lista vacía", async () => {
      const res = await client.get<WeightsResponse>(base());

      expect(res.status).toBe(200);
      expect(res.body.logs).toEqual([]);
    });
  });

  describe("peso del perfil", () => {
    it("pasa a ser el del registro con la fecha más reciente", async () => {
      await post(utcDateKey(-2), 85);
      await post(utcDateKey(-1), 90);

      expect(await profileWeight()).toBe(90);
    });

    it("un registro más antiguo no cambia el peso del perfil", async () => {
      await post(utcDateKey(-1), 90);
      await post(utcDateKey(-5), 70);

      expect(await profileWeight()).toBe(90);
    });

    it("al borrar el más reciente vuelve al anterior", async () => {
      await post(utcDateKey(-2), 85);
      await post(utcDateKey(-1), 90);
      await client.delete(`${base()}?date=${utcDateKey(-1)}`);

      expect(await profileWeight()).toBe(85);
    });

    it("al borrar el último registro el peso del perfil se mantiene", async () => {
      await post(utcDateKey(-1), 88);
      await client.delete(`${base()}?date=${utcDateKey(-1)}`);

      expect(await profileWeight()).toBe(88);
    });

    it("las metas del perfil se recalculan con el nuevo peso", async () => {
      const before = (await client.get<ProfileResponse[]>("/api/profiles")).body[0].targets.bmr;
      await post(utcDateKey(-1), 90);
      const after = (await client.get<ProfileResponse[]>("/api/profiles")).body[0].targets.bmr;

      expect(after).toBeGreaterThan(before);
    });
  });

  describe("DELETE", () => {
    it("borra el registro de esa fecha y deja los demás", async () => {
      const [a, b] = [utcDateKey(-3), utcDateKey(-2)];
      await post(a, 80);
      await post(b, 81);
      const res = await client.delete<{ ok: boolean }>(`${base()}?date=${a}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      expect((await logs()).map((l) => l.date)).toEqual([b]);
    });

    it("responde 404 si no hay registro en esa fecha", async () => {
      const res = await client.delete<ErrorBody>(`${base()}?date=${utcDateKey(-1)}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Registro no encontrado.");
    });

    it("un segundo DELETE de la misma fecha responde 404", async () => {
      const date = utcDateKey(-1);
      await post(date, 80);
      await client.delete(`${base()}?date=${date}`);
      const again = await client.delete<ErrorBody>(`${base()}?date=${date}`);

      expect(again.status).toBe(404);
    });

    it.each([
      ["sin fecha", ""],
      ["fecha vacía", "?date="],
      ["día inexistente", "?date=2026-02-30"],
      ["formato incorrecto", "?date=hoy"],
    ])("rechaza: %s", async (_caso, query) => {
      const res = await client.delete<ErrorBody>(`${base()}${query}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Fecha inválida.");
    });
  });

  describe("autorización", () => {
    it("B recibe 404 en GET, POST y DELETE sobre los pesos de C, y no cambia nada", async () => {
      const date = utcDateKey(-1);
      await post(date, 80);

      const read = await intruder.get<ErrorBody>(base());
      const write = await post(utcDateKey(-2), 55, intruder);
      const remove = await intruder.delete<ErrorBody>(`${base()}?date=${date}`);

      for (const res of [read, write, remove]) {
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("Perfil no encontrado.");
      }
      expect(await logs()).toEqual([expect.objectContaining({ date, weightKg: 80 })]);
      expect(await profileWeight()).toBe(80);
    });
  });
});
