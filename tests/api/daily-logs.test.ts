import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

type DailyLogResponse = {
  date: string;
  waterMl: number;
  waterGoalMl: number | null;
  supplementsPlanned: string[];
  supplementsTaken: string[];
  sportsDone: { sport: string; minutes: number; kcal: number }[];
  goalCalories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

describe("registro diario: agua, suplementos y deporte", () => {
  let client: ApiClient;
  let intruder: ApiClient;
  let profile: ProfileResponse; // 80 kg, MAINTENANCE

  // Cada test usa su propio día para no depender del orden ni de lo que dejó otro.
  let nextOffset = -300;
  const freshDate = () => utcDateKey(nextOffset--);

  const put = (body: Record<string, unknown>, who: ApiClient = client) =>
    who.put<DailyLogResponse & ErrorBody>(`/api/profiles/${profile.id}/daily-logs`, body);
  const list = (startDate: string, endDate: string, who: ApiClient = client) =>
    who.get<DailyLogResponse[] & ErrorBody>(
      `/api/profiles/${profile.id}/daily-logs?startDate=${startDate}&endDate=${endDate}`
    );

  beforeAll(async () => {
    client = clientFor("E");
    intruder = clientFor("B");
    profile = await ensureProfile(client);
  }, 120_000);

  describe("fecha", () => {
    it.each([
      ["sin fecha", undefined],
      ["fecha nula", null],
      ["día inexistente", "2025-02-30"],
      ["formato incorrecto", "18/12/2026"],
      ["anterior a 2020-01-01", "2019-12-31"],
      ["dos días en el futuro", utcDateKey(2)],
    ])("rechaza: %s", async (_caso, date) => {
      const res = await put({ date, waterMl: 500 });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Fecha inválida.");
    });

    it.each([
      ["2020-01-01", "2020-01-01"],
      ["mañana (UTC)", utcDateKey(1)],
    ])("acepta el borde: %s", async (_caso, date) => {
      const res = await put({ date, waterMl: 100 });

      expect(res.status).toBe(200);
      expect(res.body.date).toBe(date);
    });

    it("responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("PUT", `/api/profiles/${profile.id}/daily-logs`, "{no es json");

      expect(res.status).toBe(400);
    });
  });

  describe("agua", () => {
    it.each([
      [0, 0],
      [1, 1],
      [20000, 20000],
      [1500.4, 1500],
      [1500.6, 1501],
    ])("guarda %s ml como %s", async (waterMl, stored) => {
      const date = freshDate();
      const res = await put({ date, waterMl });

      expect(res.status).toBe(200);
      expect(res.body.waterMl).toBe(stored);
      expect((await list(date, date)).body[0].waterMl).toBe(stored);
    });

    it.each([
      ["negativa", -1],
      ["por encima del máximo", 20001],
      ["texto", "500"],
      ["nula", null],
      ["booleano", true],
    ])("rechaza cantidad %s", async (_caso, waterMl) => {
      const date = freshDate();
      const res = await put({ date, waterMl });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Cantidad de agua inválida.");
      expect((await list(date, date)).body).toEqual([]);
    });

    it("el segundo PUT del mismo día sobrescribe el valor", async () => {
      const date = freshDate();
      await put({ date, waterMl: 500 });
      const res = await put({ date, waterMl: 750 });

      expect(res.body.waterMl).toBe(750);
      expect((await list(date, date)).body).toHaveLength(1);
    });
  });

  describe("suplementos", () => {
    it("guarda ids del catálogo y personalizados, sin repetidos", async () => {
      const date = freshDate();
      const res = await put({
        date,
        supplementsTaken: ["CREATINE", "OMEGA_3", "CREATINE", "custom:Zinc", "BCAA#2"],
      });

      expect(res.status).toBe(200);
      expect(res.body.supplementsTaken).toEqual(["CREATINE", "OMEGA_3", "custom:Zinc", "BCAA#2"]);
    });

    it("acepta una lista vacía", async () => {
      const date = freshDate();
      await put({ date, supplementsTaken: ["CREATINE"] });
      const res = await put({ date, supplementsTaken: [] });

      expect(res.status).toBe(200);
      expect(res.body.supplementsTaken).toEqual([]);
    });

    it.each([
      ["no es una lista", "CREATINE"],
      ["suplemento desconocido", ["ANABOLICOS"]],
      ["elemento no textual", [1]],
      ["personalizado vacío", ["custom:"]],
      ["personalizado de 31 caracteres", [`custom:${"x".repeat(31)}`]],
    ])("rechaza: %s", async (_caso, supplementsTaken) => {
      const res = await put({ date: freshDate(), supplementsTaken });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Suplementos inválidos.");
    });

    it("acepta un personalizado de 30 caracteres", async () => {
      const res = await put({ date: freshDate(), supplementsTaken: [`custom:${"x".repeat(30)}`] });

      expect(res.status).toBe(200);
    });
  });

  describe("deporte (perfil de 80 kg, MAINTENANCE: kcal = min × (MET − 1) × 3.5 × kg / 200 × 0.95)", () => {
    it.each([
      ["FOOTBALL", 60, 479],
      ["WORKOUT:STRENGTH", 60, 319],
    ])("%s %s min aporta %s kcal", async (sport, minutes, kcal) => {
      const res = await put({ date: freshDate(), sportsDone: [{ sport, minutes }] });

      expect(res.status).toBe(200);
      expect(res.body.sportsDone).toEqual([{ sport, minutes, kcal }]);
    });

    it("suma varios deportes distintos en el mismo día", async () => {
      const res = await put({
        date: freshDate(),
        sportsDone: [
          { sport: "FOOTBALL", minutes: 60 },
          { sport: "WORKOUT:STRENGTH", minutes: 60 },
        ],
      });

      expect(res.body.sportsDone.map((s) => s.kcal)).toEqual([479, 319]);
    });

    it.each([1, 300])("acepta %s minutos", async (minutes) => {
      const res = await put({ date: freshDate(), sportsDone: [{ sport: "RUNNING", minutes }] });

      expect(res.status).toBe(200);
    });

    it.each([
      ["no es una lista", "FOOTBALL"],
      ["deporte desconocido", [{ sport: "CURLING", minutes: 30 }]],
      ["entrenamiento desconocido", [{ sport: "WORKOUT:ZUMBA", minutes: 30 }]],
      ["0 minutos", [{ sport: "FOOTBALL", minutes: 0 }]],
      ["301 minutos", [{ sport: "FOOTBALL", minutes: 301 }]],
      ["minutos decimales", [{ sport: "FOOTBALL", minutes: 30.5 }]],
      ["minutos como texto", [{ sport: "FOOTBALL", minutes: "30" }]],
      ["deporte repetido", [{ sport: "FOOTBALL", minutes: 30 }, { sport: "FOOTBALL", minutes: 30 }]],
    ])("rechaza: %s", async (_caso, sportsDone) => {
      const res = await put({ date: freshDate(), sportsDone });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Deportes inválidos.");
    });
  });

  describe("actualización parcial", () => {
    it("modificar un campo no borra los demás", async () => {
      const date = freshDate();
      await put({
        date,
        waterMl: 1200,
        supplementsTaken: ["CREATINE"],
        sportsDone: [{ sport: "FOOTBALL", minutes: 60 }],
      });
      const res = await put({ date, waterMl: 2000 });

      expect(res.body).toMatchObject({
        waterMl: 2000,
        supplementsTaken: ["CREATINE"],
        sportsDone: [{ sport: "FOOTBALL", minutes: 60, kcal: 479 }],
      });
    });

    it("un cuerpo solo con fecha crea el día con valores vacíos", async () => {
      const date = freshDate();
      const res = await put({ date });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ date, waterMl: 0, supplementsTaken: [], sportsDone: [] });
    });
  });

  describe("GET por rango", () => {
    it("devuelve los días del rango en orden ascendente y excluye los de fuera", async () => {
      const [a, b, c] = [freshDate(), freshDate(), freshDate()].sort();
      for (const date of [c, a, b]) await put({ date, waterMl: 100 });

      const inside = await list(a, b);
      expect(inside.body.map((l) => l.date)).toEqual([a, b]);
      expect((await list(a, c)).body.map((l) => l.date)).toEqual([a, b, c]);
    });

    it("un rango sin registros devuelve una lista vacía", async () => {
      const res = await list("2020-01-02", "2020-01-03");

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it.each([
      ["sin parámetros", ""],
      ["sin endDate", "?startDate=2026-01-01"],
      ["sin startDate", "?endDate=2026-01-01"],
      ["fecha inexistente", "?startDate=2026-02-30&endDate=2026-03-01"],
      ["formato incorrecto", "?startDate=hoy&endDate=mañana"],
    ])("rechaza: %s", async (_caso, query) => {
      const res = await client.get<ErrorBody>(`/api/profiles/${profile.id}/daily-logs${query}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Se requieren los parámetros startDate y endDate.");
    });
  });

  describe("autorización", () => {
    it("B recibe 404 al leer y al escribir el registro de E, y no se crea nada", async () => {
      const date = freshDate();
      const write = await put({ date, waterMl: 999 }, intruder);
      const read = await list(date, date, intruder);

      expect(write.status).toBe(404);
      expect(write.body.error).toBe("Perfil no encontrado.");
      expect(read.status).toBe(404);
      expect((await list(date, date)).body).toEqual([]);
    });

    it("B no puede pisar un día existente de E", async () => {
      const date = freshDate();
      await put({ date, waterMl: 500 });
      await put({ date, waterMl: 0 }, intruder);

      expect((await list(date, date)).body[0].waterMl).toBe(500);
    });
  });
});

describe("registro diario: copia de las metas del día", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const put = (date: string) =>
    client.put<DailyLogResponse>(`/api/profiles/${profile.id}/daily-logs`, { date, waterMl: 100 });
  const setGoal = (goal: string) =>
    client.patch<ProfileResponse>(`/api/profiles/${profile.id}`, { goal });

  beforeAll(async () => {
    client = clientFor("D");
    profile = await ensureProfile(client);
    await setGoal("MAINTENANCE");
  }, 120_000);

  it("hoy y ayer toman las metas vigentes cada vez; días anteriores conservan las suyas", async () => {
    const dates = { today: utcDateKey(0), yesterday: utcDateKey(-1), past: utcDateKey(-5) };
    const created = {
      today: (await put(dates.today)).body,
      yesterday: (await put(dates.yesterday)).body,
      past: (await put(dates.past)).body,
    };
    expect(created.today.goalCalories).toBe(2099);

    try {
      const changed = await setGoal("DEFICIT");
      expect(changed.status).toBe(200);
      const newGoal = changed.body.targets.goalCalories;
      expect(newGoal).toBeLessThan(2099);

      expect((await put(dates.today)).body.goalCalories).toBe(newGoal);
      expect((await put(dates.yesterday)).body.goalCalories).toBe(newGoal);
      expect((await put(dates.past)).body.goalCalories).toBe(2099);
    } finally {
      await setGoal("MAINTENANCE");
    }
  });
});
