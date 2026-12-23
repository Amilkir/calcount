import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type EntryResponse, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

// Escribir exige día real, desde 2020-01-01 y sin futuro. Leer solo exige día real: consultar un
// día futuro es inofensivo y la interfaz navega por días.

type DailyLog = { date: string };

const EXPECTED = {
  status: { ok: 200, created: 201, badRequest: 400, notFound: 404 },
  messages: {
    // Fragmentos: el mensaje completo incluye detalle adicional.
    postDateInvalid: "Fecha inválida",
    getDateInvalid: "fecha válida",
    profileNotFound: "Perfil no encontrado.",
  },
  entry: { mealSlot: "LUNCH", description: "Almuerzo de prueba", calories: 500 },
  // Dos registros de 500 kcal el mismo día suman 1000 kcal.
  summaryCalories: 1000,
  firstAllowedDate: "2020-01-01",
  rejectedDates: {
    dayBeforeMinimum: "2019-12-31",
    shapeValidImpossible: "2026-13-45",
    nineNines: "9999-99-99",
    freeText: "hola",
    numeric: 20261218,
  },
  getInvalid: [
    ["texto libre", "hola"],
    ["día que no existe", "2026-02-30"],
    ["mes imposible", "2026-13-45"],
  ],
  getEmpty: [
    ["un día futuro real", "2099-01-01"],
    ["un día muy antiguo", "2000-01-01"],
  ],
  summaryBadRange: { startDate: "hola", endDate: "2026-12-31" },
} as const;

const { status, messages, entry, rejectedDates } = EXPECTED;

describe("ENTRY · validación de fecha y autorización cruzada de comidas", () => {
  let client: ApiClient;
  let profile: ProfileResponse;
  const created: string[] = [];

  beforeAll(async () => {
    client = clientFor("C");
    profile = await ensureProfile(client);
  });

  afterEach(async () => {
    while (created.length > 0) await client.delete(`/api/entries/${created.pop()}`);
  });

  const body = (date: unknown) => ({
    profileId: profile.id,
    mealSlot: entry.mealSlot,
    date,
    freeDescription: entry.description,
    calories: entry.calories,
  });

  async function addEntry(date: unknown) {
    const res = await client.post<EntryResponse & Partial<ErrorBody>>("/api/entries", body(date));
    if (res.status === status.created) created.push(res.body.id);
    return res;
  }

  const entriesOn = async (date: string) =>
    (await client.get<EntryResponse[]>(`/api/entries?profileId=${profile.id}&date=${date}`)).body;

  const snapshotDates = async () =>
    (
      await client.get<DailyLog[]>(
        `/api/profiles/${profile.id}/daily-logs?startDate=2000-01-01&endDate=9999-12-31`
      )
    ).body.map((l) => l.date);

  describe("ENTRY · POST /api/entries", () => {
    const accepted = [
      { caso: "hoy", date: () => utcDateKey(0) },
      { caso: "mañana (margen para zonas adelantadas a UTC)", date: () => utcDateKey(1) },
      { caso: `${EXPECTED.firstAllowedDate} (primer día permitido)`, date: () => EXPECTED.firstAllowedDate },
    ];

    it.each(accepted)("ENTRY-44 [Contrato] acepta: $caso", async ({ date }) => {
      const sent = date();
      const res = await addEntry(sent);

      expect(res.status).toBe(status.created);
      expect(res.body.date).toBe(sent);
      expect((await entriesOn(sent)).map((e) => e.id)).toContain(res.body.id);
    });

    it("ENTRY-45 [Efecto lateral] al registrar una comida de hoy se guardan las metas del día", async () => {
      const today = utcDateKey(0);
      await addEntry(today);

      expect(await snapshotDates()).toContain(today);
    });

    const impossibleThisMonth = `${utcDateKey(0).slice(0, 4)}-02-30`;

    // readable: día real, consultable con GET /api/entries.
    // inSnapshotRange: el registro de metas caería dentro del rango consultable; un texto como "hola"
    // compara por encima de cualquier rango y solo se puede verificar por el 400.
    const rejected: {
      caso: string;
      date: () => unknown;
      readable?: boolean;
      inSnapshotRange?: boolean;
    }[] = [
      { caso: "pasado mañana (futuro)", date: () => utcDateKey(2), readable: true, inSnapshotRange: true },
      { caso: `${rejectedDates.dayBeforeMinimum} (un día antes del mínimo)`, date: () => rejectedDates.dayBeforeMinimum, readable: true, inSnapshotRange: true },
      { caso: `${impossibleThisMonth} (no existe)`, date: () => impossibleThisMonth, inSnapshotRange: true },
      { caso: `${rejectedDates.shapeValidImpossible} (forma válida, fecha imposible)`, date: () => rejectedDates.shapeValidImpossible, inSnapshotRange: true },
      { caso: rejectedDates.nineNines, date: () => rejectedDates.nineNines },
      { caso: `texto libre '${rejectedDates.freeText}'`, date: () => rejectedDates.freeText },
      { caso: "fecha ausente", date: () => undefined },
      { caso: "fecha numérica", date: () => rejectedDates.numeric },
    ];

    it.each(rejected)("ENTRY-46 [Validación] rechaza con 400: $caso", async ({ date, readable, inSnapshotRange }) => {
      const sent = date();
      const before = await snapshotDates();
      const res = await addEntry(sent);

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toContain(messages.postDateInvalid);
      if (readable && typeof sent === "string") expect(await entriesOn(sent)).toEqual([]);
      if (inSnapshotRange) expect(await snapshotDates()).toEqual(before);
    });
  });

  describe("ENTRY · GET /api/entries y /api/entries/summary", () => {
    it.each(EXPECTED.getInvalid)("ENTRY-47 [Validación] GET con fecha inválida (%s) responde 400", async (_caso, date) => {
      const res = await client.get<ErrorBody>(`/api/entries?profileId=${profile.id}&date=${date}`);

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toContain(messages.getDateInvalid);
    });

    it("ENTRY-48 [Validación] GET sin fecha responde 400", async () => {
      const res = await client.get(`/api/entries?profileId=${profile.id}`);
      expect(res.status).toBe(status.badRequest);
    });

    it.each(EXPECTED.getEmpty)("ENTRY-49 [Borde] GET de %s responde 200 con lista vacía", async (_caso, date) => {
      const res = await client.get<EntryResponse[]>(`/api/entries?profileId=${profile.id}&date=${date}`);

      expect(res.status).toBe(status.ok);
      expect(res.body).toEqual([]);
    });

    it("ENTRY-50 [Validación] summary con fechas inválidas responde 400", async () => {
      const { startDate, endDate } = EXPECTED.summaryBadRange;
      const res = await client.get(
        `/api/entries/summary?profileId=${profile.id}&startDate=${startDate}&endDate=${endDate}`
      );
      expect(res.status).toBe(status.badRequest);
    });

    it("ENTRY-51 [Regla de negocio] summary suma las calorías del día", async () => {
      const today = utcDateKey(0);
      await addEntry(today);
      await addEntry(today);

      const res = await client.get<{ date: string; calories: number }[]>(
        `/api/entries/summary?profileId=${profile.id}&startDate=${today}&endDate=${today}`
      );

      expect(res.status).toBe(status.ok);
      expect(res.body).toEqual([{ date: today, calories: EXPECTED.summaryCalories }]);
    });
  });

  describe("ENTRY · autorización cruzada", () => {
    it("ENTRY-52 [Autorización] B no puede registrar una comida en el perfil de C (404) y no queda nada", async () => {
      const res = await clientFor("B").post<ErrorBody>("/api/entries", body(utcDateKey(0)));

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.profileNotFound);
      expect(await entriesOn(utcDateKey(0))).toEqual([]);
    });

    it("ENTRY-53 [Autorización] B no puede leer las comidas del perfil de C (404)", async () => {
      await addEntry(utcDateKey(0));
      const res = await clientFor("B").get<ErrorBody>(
        `/api/entries?profileId=${profile.id}&date=${utcDateKey(0)}`
      );

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.profileNotFound);
    });

    // El cuerpo y la fecha se validan antes de comprobar la propiedad del perfil: el 400 no depende
    // de que el perfil exista, así que no filtra información.
    it("ENTRY-54 [Seguridad] con fecha inválida y perfil ajeno responde 400 (valida antes de autorizar)", async () => {
      const res = await clientFor("B").post("/api/entries", body(rejectedDates.freeText));
      expect(res.status).toBe(status.badRequest);
    });
  });
});
