import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { utcDateKey } from "./helpers/dates";
import { ensureProfile, type ProfileResponse } from "./helpers/profiles";
import { clientFor } from "./helpers/sessions";

// HIP-01: las rutas de comidas validaban la fecha solo como "texto no vacío".
// ESCRIBIR (POST) exige día real, desde 2020-01-01 y sin futuro. LEER (GET) solo exige día real
// (decisión confirmada: mirar un día futuro es inofensivo; solo se prohíbe escribir en él).
// Usuario C para escribir; A y B para la autorización cruzada.

type Entry = { id: string; date: string; freeDescription: string | null; calories: number };
type DailyLog = { date: string };

describe("comidas: validación de fecha y autorización (HIP-01)", () => {
  let client: ApiClient;
  let profile: ProfileResponse;
  const created: string[] = [];

  beforeAll(async () => {
    client = clientFor("C");
    profile = await ensureProfile(client);
  });

  // Cada test parte sin comidas propias: se borran las que haya creado.
  afterEach(async () => {
    while (created.length > 0) {
      await client.delete(`/api/entries/${created.pop()}`);
    }
  });

  const body = (date: unknown) => ({
    profileId: profile.id,
    mealSlot: "LUNCH",
    date,
    freeDescription: "Almuerzo de prueba",
    calories: 500,
  });

  async function addEntry(date: unknown) {
    const res = await client.post<Entry & { error?: string }>("/api/entries", body(date));
    if (res.status === 201) created.push(res.body.id);
    return res;
  }

  const entriesOn = async (date: string) =>
    (await client.get<Entry[]>(`/api/entries?profileId=${profile.id}&date=${date}`)).body;

  const snapshotDates = async () =>
    (
      await client.get<DailyLog[]>(
        `/api/profiles/${profile.id}/daily-logs?startDate=2000-01-01&endDate=9999-12-31`
      )
    ).body.map((l) => l.date);

  describe("POST /api/entries (escritura)", () => {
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
      // Efecto: la comida quedó guardada y se puede leer ese día.
      expect((await entriesOn(sent)).map((e) => e.id)).toContain(res.body.id);
    });

    it("al registrar una comida de hoy se guardan las metas del día (DailyLog)", async () => {
      const today = utcDateKey(0);
      await addEntry(today);
      expect(await snapshotDates()).toContain(today);
    });

    const impossibleThisMonth = `${utcDateKey(0).slice(0, 4)}-02-30`;
    // Para comprobar el EFECTO hay dos vías, y no todas las fechas sirven para ambas:
    //  - readable: es un día real, así que GET /api/entries puede consultarlo.
    //  - inSnapshotRange: el registro de metas (DailyLog) quedaría dentro del rango consultable
    //    [2000-01-01, 9999-12-31]. Un texto como "hola" queda fuera de cualquier rango (compara
    //    como texto), así que para él el 400 es la única evidencia disponible.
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
      { caso: "texto libre 'hola' (el caso original del HIP-01)", date: () => "hola" },
      { caso: "fecha ausente", date: () => undefined },
      { caso: "fecha numérica", date: () => 20261218 },
    ];

    it.each(rejected)("rechaza con 400: $caso", async ({ date, readable, inSnapshotRange }) => {
      const sent = date();
      const before = await snapshotDates();
      const res = await addEntry(sent);

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("Fecha inválida");

      // Efecto: no se guardó la comida ni se creó un registro de metas para esa fecha.
      if (readable && typeof sent === "string") {
        expect(await entriesOn(sent)).toEqual([]);
      }
      if (inSnapshotRange) {
        expect(await snapshotDates()).toEqual(before);
      }
    });
  });

  describe("GET /api/entries y /api/entries/summary (lectura)", () => {
    it.each([
      ["texto libre", "hola"],
      ["día que no existe", "2026-02-30"],
      ["mes imposible", "2026-13-45"],
    ])("GET con fecha inválida (%s) responde 400", async (_caso, date) => {
      const res = await client.get<{ error: string }>(
        `/api/entries?profileId=${profile.id}&date=${date}`
      );
      expect(res.status).toBe(400);
      expect(res.body.error).toContain("fecha válida");
    });

    it("GET sin fecha responde 400", async () => {
      const res = await client.get(`/api/entries?profileId=${profile.id}`);
      expect(res.status).toBe(400);
    });

    // Decisión confirmada: leer un día futuro real es inofensivo (no hay nada), solo se prohíbe escribir.
    it.each([
      ["un día futuro real", "2099-01-01"],
      ["un día muy antiguo", "2000-01-01"],
    ])("GET de %s responde 200 con lista vacía", async (_caso, date) => {
      const res = await client.get<Entry[]>(`/api/entries?profileId=${profile.id}&date=${date}`);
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

  describe("autorización cruzada en comidas", () => {
    it("B no puede registrar una comida en el perfil de C (404) y no queda nada", async () => {
      const clientB = clientFor("B");
      const res = await clientB.post<{ error: string }>("/api/entries", body(utcDateKey(0)));

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Perfil no encontrado.");
      expect(await entriesOn(utcDateKey(0))).toEqual([]);
    });

    it("B no puede leer las comidas del perfil de C (404)", async () => {
      await addEntry(utcDateKey(0));
      const res = await clientFor("B").get<{ error: string }>(
        `/api/entries?profileId=${profile.id}&date=${utcDateKey(0)}`
      );

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Perfil no encontrado.");
    });

    // Documenta el orden actual: el cuerpo y la fecha se validan ANTES de comprobar la propiedad
    // del perfil. No filtra datos (el 400 no depende de si el perfil existe), pero si alguien
    // cambia el orden este test avisa.
    it("con fecha inválida y perfil ajeno, la API responde 400 (valida antes de autorizar)", async () => {
      const res = await clientFor("B").post("/api/entries", body("hola"));
      expect(res.status).toBe(400);
    });
  });
});
