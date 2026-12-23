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

const EXPECTED = {
  status: { ok: 200, badRequest: 400, notFound: 404 },
  messages: {
    invalidDate: "Fecha inválida.",
    invalidWater: "Cantidad de agua inválida.",
    invalidSupplements: "Suplementos inválidos.",
    invalidSports: "Deportes inválidos.",
    missingRange: "Se requieren los parámetros startDate y endDate.",
    profileNotFound: "Perfil no encontrado.",
  },
  malformedJson: "{no es json",

  // Fecha
  dateRejectedWaterMl: 500,
  datesRejected: [
    { caso: "sin fecha", date: undefined },
    { caso: "fecha nula", date: null },
    { caso: "día inexistente", date: "2025-02-30" },
    { caso: "formato incorrecto", date: "18/12/2026" },
    { caso: "anterior a 2020-01-01", date: "2019-12-31" },
    { caso: "dos días en el futuro", date: utcDateKey(2) },
  ],
  dateBorderWaterMl: 100,
  datesBorder: [
    { caso: "2020-01-01", date: "2020-01-01" },
    { caso: "mañana (UTC)", date: utcDateKey(1) },
  ],

  // Agua
  waterStored: [
    { waterMl: 0, stored: 0 },
    { waterMl: 1, stored: 1 },
    { waterMl: 20000, stored: 20000 },
    { waterMl: 1500.4, stored: 1500 },
    { waterMl: 1500.6, stored: 1501 },
  ],
  waterRejected: [
    { caso: "negativa", waterMl: -1 },
    { caso: "por encima del máximo", waterMl: 20001 },
    { caso: "texto", waterMl: "500" },
    { caso: "nula", waterMl: null },
    { caso: "booleano", waterMl: true },
  ],
  waterOverwrite: { first: 500, second: 750 },

  // Suplementos
  supplementsSent: ["CREATINE", "OMEGA_3", "CREATINE", "custom:Zinc", "BCAA#2"],
  supplementsDeduplicated: ["CREATINE", "OMEGA_3", "custom:Zinc", "BCAA#2"],
  supplementsSingle: ["CREATINE"],
  supplementsRejected: [
    { caso: "no es una lista", supplementsTaken: "CREATINE" },
    { caso: "suplemento desconocido", supplementsTaken: ["ANABOLICOS"] },
    { caso: "elemento no textual", supplementsTaken: [1] },
    { caso: "personalizado vacío", supplementsTaken: ["custom:"] },
    { caso: "personalizado de 31 caracteres", supplementsTaken: [`custom:${"x".repeat(31)}`] },
  ],
  supplementCustom30: [`custom:${"x".repeat(30)}`],

  // Deporte (perfil de 80 kg, MAINTENANCE): kcal = min × (MET − 1) × 3.5 × kg / 200 × 0.95
  sportKcal: [
    { sport: "FOOTBALL", minutes: 60, kcal: 479 },
    { sport: "WORKOUT:STRENGTH", minutes: 60, kcal: 319 },
  ],
  sportsSameDay: [
    { sport: "FOOTBALL", minutes: 60 },
    { sport: "WORKOUT:STRENGTH", minutes: 60 },
  ],
  sportsSameDayKcal: [479, 319],
  sportMinutesAccepted: [1, 300],
  sportMinutesAcceptedSport: "RUNNING",
  sportsRejected: [
    { caso: "no es una lista", sportsDone: "FOOTBALL" },
    { caso: "deporte desconocido", sportsDone: [{ sport: "CURLING", minutes: 30 }] },
    { caso: "entrenamiento desconocido", sportsDone: [{ sport: "WORKOUT:ZUMBA", minutes: 30 }] },
    { caso: "0 minutos", sportsDone: [{ sport: "FOOTBALL", minutes: 0 }] },
    { caso: "301 minutos", sportsDone: [{ sport: "FOOTBALL", minutes: 301 }] },
    { caso: "minutos decimales", sportsDone: [{ sport: "FOOTBALL", minutes: 30.5 }] },
    { caso: "minutos como texto", sportsDone: [{ sport: "FOOTBALL", minutes: "30" }] },
    {
      caso: "deporte repetido",
      sportsDone: [
        { sport: "FOOTBALL", minutes: 30 },
        { sport: "FOOTBALL", minutes: 30 },
      ],
    },
  ],

  // Actualización parcial
  partial: {
    initial: {
      waterMl: 1200,
      supplementsTaken: ["CREATINE"],
      sportsDone: [{ sport: "FOOTBALL", minutes: 60 }],
    },
    update: { waterMl: 2000 },
    result: {
      waterMl: 2000,
      supplementsTaken: ["CREATINE"],
      sportsDone: [{ sport: "FOOTBALL", minutes: 60, kcal: 479 }],
    },
  },
  emptyDay: { waterMl: 0, supplementsTaken: [], sportsDone: [] },

  // GET por rango
  rangeWaterMl: 100,
  emptyRange: { start: "2020-01-02", end: "2020-01-03" },
  rangeInvalid: [
    { caso: "sin parámetros", query: "" },
    { caso: "sin endDate", query: "?startDate=2026-01-01" },
    { caso: "sin startDate", query: "?endDate=2026-01-01" },
    { caso: "fecha inexistente", query: "?startDate=2026-02-30&endDate=2026-03-01" },
    { caso: "formato incorrecto", query: "?startDate=hoy&endDate=mañana" },
  ],

  // Autorización
  intruderWaterMl: 999,
  owner: { waterMl: 500 },
  intruderOverwriteWaterMl: 0,

  // Copia de las metas del día (perfil MAINTENANCE: 2099 kcal)
  goalCopy: { maintenanceCalories: 2099, waterMl: 100, pastDaysAgo: 5 },
};

const { status, messages } = EXPECTED;

describe("LOG · registro diario: agua, suplementos y deporte", () => {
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
    it.each(EXPECTED.datesRejected)("LOG-01 [Validación] rechaza fecha: $caso", async ({ date }) => {
      const res = await put({ date, waterMl: EXPECTED.dateRejectedWaterMl });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.invalidDate);
    });

    it.each(EXPECTED.datesBorder)("LOG-02 [Borde] acepta la fecha límite: $caso", async ({ date }) => {
      const res = await put({ date, waterMl: EXPECTED.dateBorderWaterMl });

      expect(res.status).toBe(status.ok);
      expect(res.body.date).toBe(date);
    });

    it("LOG-03 [Validación] responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("PUT", `/api/profiles/${profile.id}/daily-logs`, EXPECTED.malformedJson);

      expect(res.status).toBe(status.badRequest);
    });
  });

  describe("agua", () => {
    it.each(EXPECTED.waterStored)(
      "LOG-04 [Regla de negocio] guarda $waterMl ml como $stored (redondeo al entero)",
      async ({ waterMl, stored }) => {
        const date = freshDate();
        const res = await put({ date, waterMl });

        expect(res.status).toBe(status.ok);
        expect(res.body.waterMl).toBe(stored);
        expect((await list(date, date)).body[0].waterMl).toBe(stored);
      }
    );

    it.each(EXPECTED.waterRejected)("LOG-05 [Validación] rechaza cantidad de agua: $caso", async ({ waterMl }) => {
      const date = freshDate();
      const res = await put({ date, waterMl });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.invalidWater);
      expect((await list(date, date)).body).toEqual([]);
    });

    it("LOG-06 [Regla de negocio] el segundo PUT del mismo día sobrescribe el valor", async () => {
      const date = freshDate();
      await put({ date, waterMl: EXPECTED.waterOverwrite.first });
      const res = await put({ date, waterMl: EXPECTED.waterOverwrite.second });

      expect(res.body.waterMl).toBe(EXPECTED.waterOverwrite.second);
      expect((await list(date, date)).body).toHaveLength(1);
    });
  });

  describe("suplementos", () => {
    it("LOG-07 [Contrato] guarda ids del catálogo y personalizados, sin repetidos", async () => {
      const date = freshDate();
      const res = await put({ date, supplementsTaken: EXPECTED.supplementsSent });

      expect(res.status).toBe(status.ok);
      expect(res.body.supplementsTaken).toEqual(EXPECTED.supplementsDeduplicated);
    });

    it("LOG-08 [Borde] acepta una lista vacía", async () => {
      const date = freshDate();
      await put({ date, supplementsTaken: EXPECTED.supplementsSingle });
      const res = await put({ date, supplementsTaken: [] });

      expect(res.status).toBe(status.ok);
      expect(res.body.supplementsTaken).toEqual([]);
    });

    it.each(EXPECTED.supplementsRejected)("LOG-09 [Validación] rechaza suplementos: $caso", async ({ supplementsTaken }) => {
      const res = await put({ date: freshDate(), supplementsTaken });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.invalidSupplements);
    });

    it("LOG-10 [Borde] acepta un personalizado de 30 caracteres", async () => {
      const res = await put({ date: freshDate(), supplementsTaken: EXPECTED.supplementCustom30 });

      expect(res.status).toBe(status.ok);
    });
  });

  describe("deporte (perfil de 80 kg, MAINTENANCE: kcal = min × (MET − 1) × 3.5 × kg / 200 × 0.95)", () => {
    it.each(EXPECTED.sportKcal)(
      "LOG-11 [Regla de negocio] $sport $minutes min aporta $kcal kcal",
      async ({ sport, minutes, kcal }) => {
        const res = await put({ date: freshDate(), sportsDone: [{ sport, minutes }] });

        expect(res.status).toBe(status.ok);
        expect(res.body.sportsDone).toEqual([{ sport, minutes, kcal }]);
      }
    );

    it("LOG-12 [Regla de negocio] suma varios deportes distintos en el mismo día", async () => {
      const res = await put({ date: freshDate(), sportsDone: EXPECTED.sportsSameDay });

      expect(res.body.sportsDone.map((s) => s.kcal)).toEqual(EXPECTED.sportsSameDayKcal);
    });

    it.each(EXPECTED.sportMinutesAccepted)("LOG-13 [Borde] acepta %s minutos", async (minutes) => {
      const res = await put({
        date: freshDate(),
        sportsDone: [{ sport: EXPECTED.sportMinutesAcceptedSport, minutes }],
      });

      expect(res.status).toBe(status.ok);
    });

    it.each(EXPECTED.sportsRejected)("LOG-14 [Validación] rechaza deportes: $caso", async ({ sportsDone }) => {
      const res = await put({ date: freshDate(), sportsDone });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.invalidSports);
    });
  });

  describe("actualización parcial", () => {
    it("LOG-15 [Efecto lateral] modificar un campo no borra los demás", async () => {
      const date = freshDate();
      await put({ date, ...EXPECTED.partial.initial });
      const res = await put({ date, ...EXPECTED.partial.update });

      expect(res.body).toMatchObject(EXPECTED.partial.result);
    });

    it("LOG-16 [Borde] un cuerpo solo con fecha crea el día con valores vacíos", async () => {
      const date = freshDate();
      const res = await put({ date });

      expect(res.status).toBe(status.ok);
      expect(res.body).toMatchObject({ date, ...EXPECTED.emptyDay });
    });
  });

  describe("GET por rango", () => {
    it("LOG-17 [Contrato] devuelve los días del rango en orden ascendente y excluye los de fuera", async () => {
      const [a, b, c] = [freshDate(), freshDate(), freshDate()].sort();
      for (const date of [c, a, b]) await put({ date, waterMl: EXPECTED.rangeWaterMl });

      const inside = await list(a, b);
      expect(inside.body.map((l) => l.date)).toEqual([a, b]);
      expect((await list(a, c)).body.map((l) => l.date)).toEqual([a, b, c]);
    });

    it("LOG-18 [Borde] un rango sin registros devuelve una lista vacía", async () => {
      const res = await list(EXPECTED.emptyRange.start, EXPECTED.emptyRange.end);

      expect(res.status).toBe(status.ok);
      expect(res.body).toEqual([]);
    });

    it.each(EXPECTED.rangeInvalid)("LOG-19 [Validación] rechaza el rango: $caso", async ({ query }) => {
      const res = await client.get<ErrorBody>(`/api/profiles/${profile.id}/daily-logs${query}`);

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.missingRange);
    });
  });

  describe("autorización", () => {
    it("LOG-20 [Autorización] B recibe 404 al leer y al escribir el registro de E, y no se crea nada", async () => {
      const date = freshDate();
      const write = await put({ date, waterMl: EXPECTED.intruderWaterMl }, intruder);
      const read = await list(date, date, intruder);

      expect(write.status).toBe(status.notFound);
      expect(write.body.error).toBe(messages.profileNotFound);
      expect(read.status).toBe(status.notFound);
      expect((await list(date, date)).body).toEqual([]);
    });

    it("LOG-21 [Autorización] B no puede pisar un día existente de E", async () => {
      const date = freshDate();
      await put({ date, waterMl: EXPECTED.owner.waterMl });
      await put({ date, waterMl: EXPECTED.intruderOverwriteWaterMl }, intruder);

      expect((await list(date, date)).body[0].waterMl).toBe(EXPECTED.owner.waterMl);
    });
  });
});

describe("LOG · registro diario: copia de las metas del día", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const put = (date: string) =>
    client.put<DailyLogResponse>(`/api/profiles/${profile.id}/daily-logs`, {
      date,
      waterMl: EXPECTED.goalCopy.waterMl,
    });
  const setGoal = (goal: string) =>
    client.patch<ProfileResponse>(`/api/profiles/${profile.id}`, { goal });

  beforeAll(async () => {
    client = clientFor("D");
    profile = await ensureProfile(client);
    await setGoal("MAINTENANCE");
  }, 120_000);

  it("LOG-22 [Regla de negocio] hoy y ayer toman las metas vigentes cada vez; días anteriores conservan las suyas", async () => {
    const { maintenanceCalories } = EXPECTED.goalCopy;
    const dates = {
      today: utcDateKey(0),
      yesterday: utcDateKey(-1),
      past: utcDateKey(-EXPECTED.goalCopy.pastDaysAgo),
    };
    const created = {
      today: (await put(dates.today)).body,
      yesterday: (await put(dates.yesterday)).body,
      past: (await put(dates.past)).body,
    };
    expect(created.today.goalCalories).toBe(maintenanceCalories);

    try {
      const changed = await setGoal("DEFICIT");
      expect(changed.status).toBe(status.ok);
      const newGoal = changed.body.targets.goalCalories;
      expect(newGoal).toBeLessThan(maintenanceCalories);

      expect((await put(dates.today)).body.goalCalories).toBe(newGoal);
      expect((await put(dates.yesterday)).body.goalCalories).toBe(newGoal);
      expect((await put(dates.past)).body.goalCalories).toBe(maintenanceCalories);
    } finally {
      await setGoal("MAINTENANCE");
    }
  });
});
