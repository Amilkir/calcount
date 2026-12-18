import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type EntryResponse, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

// Escribir exige día real, desde 2020-01-01 y sin futuro. Leer solo exige día real: consultar un
// día futuro es inofensivo y la interfaz navega por días.

type DailyLog = { date: string };

describe("comidas: validación de fecha y autorización cruzada", () => {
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
    mealSlot: "LUNCH",
    date,
    freeDescription: "Almuerzo de prueba",
    calories: 500,
  });

  async function addEntry(date: unknown) {
    const res = await client.post<EntryResponse & Partial<ErrorBody>>("/api/entries", body(date));
    if (res.status === 201) created.push(res.body.id);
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

  describe("POST /api/entries", () => {
    const accepted = [
      { caso: "hoy", date: () => utcDateKey(0) },
      { caso: "mañana (margen para zonas adelantadas a UTC)", date: () => utcDateKey(1) },
      { caso: "2020-01-01 (primer día permitido)", date: () => "2020-01-01" },
    ];

    it.each(accepted)("acepta: $caso", async ({ date }) => {
      const sent = date();
      const res = await addEntry(sent);

      expect(res.status).toBe(201);
      expect(res.body.date).toBe(sent);
      expect((await entriesOn(sent)).map((e) => e.id)).toContain(res.body.id);
    });

    it("al registrar una comida de hoy se guardan las metas del día", async () => {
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
      { caso: "2019-12-31 (un día antes del mínimo)", date: () => "2019-12-31", readable: true, inSnapshotRange: true },
      { caso: `${impossibleThisMonth} (no existe)`, date: () => impossibleThisMonth, inSnapshotRange: true },
      { caso: "2026-13-45 (forma válida, fecha imposible)", date: () => "2026-13-45", inSnapshotRange: true },
      { caso: "9999-99-99", date: () => "9999-99-99" },
      { caso: "texto libre 'hola'", date: () => "hola" },
      { caso: "fecha ausente", date: () => undefined },
      { caso: "fecha numérica", date: () => 20261218 },
    ];

    it.each(rejected)("rechaza con 400: $caso", async ({ date, readable, inSnapshotRange }) => {
      const sent = date();
      const before = await snapshotDates();
      const res = await addEntry(sent);

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("Fecha inválida");
      if (readable && typeof sent === "string") expect(await entriesOn(sent)).toEqual([]);
      if (inSnapshotRange) expect(await snapshotDates()).toEqual(before);
    });
  });

  describe("GET /api/entries y /api/entries/summary", () => {
    it.each([
      ["texto libre", "hola"],
      ["día que no existe", "2026-02-30"],
      ["mes imposible", "2026-13-45"],
    ])("GET con fecha inválida (%s) responde 400", async (_caso, date) => {
      const res = await client.get<ErrorBody>(`/api/entries?profileId=${profile.id}&date=${date}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("fecha válida");
    });

    it("GET sin fecha responde 400", async () => {
      const res = await client.get(`/api/entries?profileId=${profile.id}`);
      expect(res.status).toBe(400);
    });

    it.each([
      ["un día futuro real", "2099-01-01"],
      ["un día muy antiguo", "2000-01-01"],
    ])("GET de %s responde 200 con lista vacía", async (_caso, date) => {
      const res = await client.get<EntryResponse[]>(`/api/entries?profileId=${profile.id}&date=${date}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it("summary con fechas inválidas responde 400", async () => {
      const res = await client.get(
        `/api/entries/summary?profileId=${profile.id}&startDate=hola&endDate=2026-12-31`
      );
      expect(res.status).toBe(400);
    });

    it("summary suma las calorías del día", async () => {
      const today = utcDateKey(0);
      await addEntry(today);
      await addEntry(today);

      const res = await client.get<{ date: string; calories: number }[]>(
        `/api/entries/summary?profileId=${profile.id}&startDate=${today}&endDate=${today}`
      );

      expect(res.status).toBe(200);
      expect(res.body).toEqual([{ date: today, calories: 1000 }]);
    });
  });

  describe("autorización cruzada", () => {
    it("B no puede registrar una comida en el perfil de C (404) y no queda nada", async () => {
      const res = await clientFor("B").post<ErrorBody>("/api/entries", body(utcDateKey(0)));

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Perfil no encontrado.");
      expect(await entriesOn(utcDateKey(0))).toEqual([]);
    });

    it("B no puede leer las comidas del perfil de C (404)", async () => {
      await addEntry(utcDateKey(0));
      const res = await clientFor("B").get<ErrorBody>(
        `/api/entries?profileId=${profile.id}&date=${utcDateKey(0)}`
      );

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Perfil no encontrado.");
    });

    // El cuerpo y la fecha se validan antes de comprobar la propiedad del perfil: el 400 no depende
    // de que el perfil exista, así que no filtra información.
    it("con fecha inválida y perfil ajeno responde 400 (valida antes de autorizar)", async () => {
      const res = await clientFor("B").post("/api/entries", body("hola"));
      expect(res.status).toBe(400);
    });
  });
});
