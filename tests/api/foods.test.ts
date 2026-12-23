import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import {
  createFood,
  createMeal,
  ensureProfile,
  foodBody,
  uniqueName,
  type EntryResponse,
  type ErrorBody,
  type FoodResponse,
  type MealResponse,
} from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

const CATALOG_FOOD = {
  id: "global-arroz-cocido",
  name: "Arroz cocido",
  servingUnit: "GRAMS_100",
  calories: 130,
  protein: 2.7,
  carbs: 28,
  fat: 0.3,
};

const EXPECTED = {
  status: { ok: 200, created: 201, badRequest: 400, notFound: 404, conflict: 409 },
  messages: {
    identical: "Ya existe un alimento idéntico (mismo nombre, porción, calorías y macros).",
    invalidFood: "Datos de alimento inválidos o incompletos.",
    invalidMacros: "Macronutrientes inválidos.",
    notFound: "Alimento no encontrado.",
  },
  catalog: CATALOG_FOOD,
  defaultIcon: "🍽️",
  malformedJson: "{no es json",

  // POST: crea con los datos recibidos (nombre y categoría con espacios se recortan)
  create: { nameSpacing: "  ", category: "  Legumbres  ", categoryTrimmed: "Legumbres", calories: 116 },
  // POST: ícono (con espacios) y macros enviados se guardan
  createWithMacros: {
    body: { icon: " 🫘 ", protein: 9, carbs: 20.5, fat: 0.5, foodType: "PROTEINAS", servingUnit: "UNIT" },
    saved: { icon: "🫘", protein: 9, carbs: 20.5, fat: 0.5, foodType: "PROTEINAS", servingUnit: "UNIT" },
  },
  minCalories: 0.1,

  postInvalid: [
    { caso: "nombre vacío", override: { name: "" } },
    { caso: "nombre solo espacios", override: { name: "   " } },
    { caso: "nombre ausente", override: { name: undefined } },
    { caso: "categoría vacía", override: { category: "" } },
    { caso: "categoría ausente", override: { category: undefined } },
    { caso: "unidad de porción desconocida", override: { servingUnit: "LITROS" } },
    { caso: "unidad de porción ausente", override: { servingUnit: undefined } },
    { caso: "tipo de alimento desconocido", override: { foodType: "POSTRES" } },
    { caso: "tipo de alimento ausente", override: { foodType: undefined } },
    { caso: "calorías ausentes", override: { calories: undefined } },
    { caso: "calorías 0", override: { calories: 0 } },
    { caso: "calorías negativas", override: { calories: -1 } },
    { caso: "calorías como texto", override: { calories: "100" } },
  ] as { caso: string; override: Record<string, unknown> }[],

  invalidMacros: [
    ["proteína negativa", { protein: -1 }],
    ["carbohidratos como texto", { carbs: "10" }],
    ["grasa no finita", { fat: null, protein: "x" }],
  ] as [string, Record<string, unknown>][],

  // Alimento base de los tests de duplicados
  withMacros: { calories: 200, protein: 10, carbs: 20, fat: 5 },
  duplicateOtherFields: { category: "Otra", foodType: "GRASAS", icon: "🥑" },
  differs: [
    ["calorías", { calories: 201 }],
    ["unidad de porción", { servingUnit: "UNIT" }],
    ["proteína", { protein: 11 }],
    ["carbohidratos", { carbs: 21 }],
    ["grasa", { fat: 6 }],
    ["un macro ausente", { fat: undefined }],
  ] as [string, Record<string, unknown>][],
  secondCalories: 250,
  catalogOtherCalories: 999,
  imposed: { id: "id-impuesto", userId: null },

  // PATCH
  patchBase: { calories: 100, protein: 5 },
  patchUpdate: { renamedPrefix: "Renombrado", calories: 150, icon: "🥣" },
  patchTaxonomy: { category: "Otra", servingUnit: "UNIT", foodType: "GRASAS" },
  patchMacros: { initialProtein: 5, set: { carbs: 12, fat: 3 }, cleared: { protein: null } },
  patchInvalid: [
    { caso: "nombre vacío", body: { name: " " }, error: "Nombre inválido." },
    { caso: "categoría vacía", body: { category: "" }, error: "Categoría inválida." },
    { caso: "ícono vacío", body: { icon: "" }, error: "Ícono inválido." },
    { caso: "unidad desconocida", body: { servingUnit: "X" }, error: "Unidad de porción inválida." },
    { caso: "tipo desconocido", body: { foodType: "X" }, error: "Tipo de alimento inválido." },
    { caso: "calorías 0", body: { calories: 0 }, error: "Calorías inválidas." },
    { caso: "calorías negativas", body: { calories: -5 }, error: "Calorías inválidas." },
    { caso: "calorías como texto", body: { calories: "9" }, error: "Calorías inválidas." },
    { caso: "macros inválidos", body: { fat: -1 }, error: "Macronutrientes inválidos." },
  ] as { caso: string; body: Record<string, unknown>; error: string }[],
  conflictCalories: { first: 200, second: 300 },
  ownNameEdit: { calories: 321 },
  hackedName: "Hackeado",
  genericName: "X",
  catalogEditCalories: 1,
  missingId: "no-existe",

  // DELETE
  deleteOk: { ok: true },
  // LIM-05: entrada de comida y comida guardada creadas con el alimento a borrar
  cascade: { mealSlot: "LUNCH", quantity: 100 },
};

const { status, messages } = EXPECTED;

describe("FOOD · GET /api/foods", () => {
  let client: ApiClient;
  let intruder: ApiClient;

  beforeAll(() => {
    client = clientFor("D");
    intruder = clientFor("B");
  });

  it("FOOD-01 [Contrato] incluye el catálogo global y los alimentos propios", async () => {
    const own = await createFood(client);
    const res = await client.get<FoodResponse[]>("/api/foods");

    expect(res.status).toBe(status.ok);
    const ids = res.body.map((f) => f.id);
    expect(ids).toContain(EXPECTED.catalog.id);
    expect(ids).toContain(own.id);
  });

  it("FOOD-02 [Autorización] no incluye los alimentos propios de otro usuario", async () => {
    const own = await createFood(client);
    const res = await intruder.get<FoodResponse[]>("/api/foods");

    expect(res.body.map((f) => f.id)).not.toContain(own.id);
  });
});

describe("FOOD · POST /api/foods", () => {
  let client: ApiClient;
  let intruder: ApiClient;

  beforeAll(() => {
    client = clientFor("D");
    intruder = clientFor("B");
  });

  it("FOOD-03 [Contrato] crea un alimento con los datos recibidos y el ícono por defecto", async () => {
    const { nameSpacing, category, categoryTrimmed, calories } = EXPECTED.create;
    const body = foodBody({ name: `${nameSpacing}${uniqueName("Lenteja")}${nameSpacing}`, category, calories });
    const res = await client.post<FoodResponse>("/api/foods", body);

    expect(res.status).toBe(status.created);
    expect(res.body.name).toBe(body.name.trim());
    expect(res.body.category).toBe(categoryTrimmed);
    expect(res.body.calories).toBe(calories);
    expect(res.body.icon).toBe(EXPECTED.defaultIcon);
    expect(res.body.userId).not.toBeNull();
    expect(res.body.protein).toBeNull();
  });

  it("FOOD-04 [Contrato] guarda el ícono y los macros cuando se envían", async () => {
    const res = await client.post<FoodResponse>("/api/foods", foodBody(EXPECTED.createWithMacros.body));

    expect(res.status).toBe(status.created);
    expect(res.body).toMatchObject(EXPECTED.createWithMacros.saved);
  });

  it("FOOD-05 [Efecto lateral] el alimento creado aparece en el listado del dueño", async () => {
    const created = await createFood(client);
    const list = await client.get<FoodResponse[]>("/api/foods");

    expect(list.body.find((f) => f.id === created.id)).toMatchObject({ name: created.name });
  });

  it.each(EXPECTED.postInvalid)("FOOD-06 [Validación] rechaza con 400: $caso", async ({ override }) => {
    const res = await client.post<ErrorBody>("/api/foods", foodBody(override));

    expect(res.status).toBe(status.badRequest);
    expect(res.body.error).toBe(messages.invalidFood);
  });

  it.each(EXPECTED.invalidMacros)("FOOD-07 [Validación] rechaza macros inválidos: %s", async (_caso, macros) => {
    const res = await client.post<ErrorBody>("/api/foods", foodBody(macros));

    expect(res.status).toBe(status.badRequest);
    expect(res.body.error).toBe(messages.invalidMacros);
  });

  it("FOOD-08 [Borde] acepta calorías mínimas válidas (0.1)", async () => {
    const res = await client.post<FoodResponse>("/api/foods", foodBody({ calories: EXPECTED.minCalories }));

    expect(res.status).toBe(status.created);
    expect(res.body.calories).toBe(EXPECTED.minCalories);
  });

  it("FOOD-09 [Validación] responde 400 ante un JSON mal formado", async () => {
    const res = await client.raw("POST", "/api/foods", EXPECTED.malformedJson);

    expect(res.status).toBe(status.badRequest);
    expect((res.body as ErrorBody).error).toBe(messages.invalidFood);
  });

  describe("FOOD · nombres repetidos: solo el alimento idéntico es error", () => {
    const { withMacros } = EXPECTED;

    it("FOOD-10 [Regla de negocio] responde 409 si ya existe un alimento propio idéntico", async () => {
      const first = await createFood(client, withMacros);
      const res = await client.post<ErrorBody>("/api/foods", foodBody({ ...withMacros, name: first.name }));

      expect(res.status).toBe(status.conflict);
      expect(res.body.error).toBe(messages.identical);
    });

    it("FOOD-11 [Regla de negocio] el duplicado se detecta ignorando espacios alrededor del nombre", async () => {
      const first = await createFood(client);
      const res = await client.post<ErrorBody>("/api/foods", foodBody({ name: `  ${first.name}  ` }));

      expect(res.status).toBe(status.conflict);
    });

    it("FOOD-12 [Regla de negocio] categoría, tipo e ícono distintos no evitan el duplicado", async () => {
      const first = await createFood(client, withMacros);
      const res = await client.post<ErrorBody>(
        "/api/foods",
        foodBody({ ...withMacros, name: first.name, ...EXPECTED.duplicateOtherFields })
      );

      expect(res.status).toBe(status.conflict);
    });

    it.each(EXPECTED.differs)("FOOD-13 [Regla de negocio] se permite el mismo nombre si difiere %s", async (_campo, override) => {
      const first = await createFood(client, withMacros);
      const res = await client.post<FoodResponse>(
        "/api/foods",
        foodBody({ ...withMacros, name: first.name, ...override })
      );

      expect(res.status).toBe(status.created);
      expect(res.body.id).not.toBe(first.id);
    });

    it("FOOD-14 [Efecto lateral] ambos alimentos con el mismo nombre quedan en el listado", async () => {
      const first = await createFood(client, withMacros);
      const second = await createFood(client, { ...withMacros, name: first.name, calories: EXPECTED.secondCalories });
      const list = await client.get<FoodResponse[]>("/api/foods");

      const sameName = list.body.filter((f) => f.name === first.name).map((f) => f.id);
      expect(sameName.sort()).toEqual([first.id, second.id].sort());
    });

    it("FOOD-15 [Regla de negocio] responde 409 si es idéntico a un alimento del catálogo", async () => {
      const res = await client.post<ErrorBody>("/api/foods", foodBody({ ...EXPECTED.catalog, id: undefined }));

      expect(res.status).toBe(status.conflict);
      expect(res.body.error).toBe(messages.identical);
    });

    it("FOOD-16 [Regla de negocio] se permite el nombre del catálogo con otras calorías", async () => {
      const res = await client.post<FoodResponse>(
        "/api/foods",
        foodBody({ name: EXPECTED.catalog.name, calories: EXPECTED.catalogOtherCalories })
      );

      expect(res.status).toBe(status.created);
    });
  });

  it("FOOD-17 [Regla de negocio] otro usuario puede crear un alimento con el mismo nombre que uno ajeno", async () => {
    const mine = await createFood(client);
    const res = await intruder.post<FoodResponse>("/api/foods", foodBody({ name: mine.name }));

    expect(res.status).toBe(status.created);
    expect(res.body.id).not.toBe(mine.id);
  });

  it("FOOD-18 [Seguridad] ignora id y userId enviados en el cuerpo", async () => {
    const res = await client.post<FoodResponse>("/api/foods", foodBody(EXPECTED.imposed));

    expect(res.status).toBe(status.created);
    expect(res.body.id).not.toBe(EXPECTED.imposed.id);
    expect(res.body.userId).not.toBeNull();
  });
});

describe("FOOD · PATCH /api/foods/[id]", () => {
  let client: ApiClient;
  let intruder: ApiClient;

  beforeAll(() => {
    client = clientFor("D");
    intruder = clientFor("B");
  });

  it("FOOD-19 [Contrato] actualiza los campos enviados y conserva los demás", async () => {
    const { renamedPrefix, calories, icon } = EXPECTED.patchUpdate;
    const food = await createFood(client, EXPECTED.patchBase);
    const res = await client.patch<FoodResponse>(`/api/foods/${food.id}`, {
      name: ` ${uniqueName(renamedPrefix)} `,
      calories,
      icon,
    });

    expect(res.status).toBe(status.ok);
    expect(res.body.name).toBe(res.body.name.trim());
    expect(res.body.name).not.toBe(food.name);
    expect(res.body.calories).toBe(calories);
    expect(res.body.icon).toBe(icon);
    expect(res.body.protein).toBe(EXPECTED.patchBase.protein);
    expect(res.body.category).toBe(food.category);
  });

  it("FOOD-20 [Contrato] permite cambiar categoría, unidad y tipo", async () => {
    const food = await createFood(client);
    const res = await client.patch<FoodResponse>(`/api/foods/${food.id}`, EXPECTED.patchTaxonomy);

    expect(res.status).toBe(status.ok);
    expect(res.body).toMatchObject(EXPECTED.patchTaxonomy);
  });

  it("FOOD-21 [Contrato] permite asignar y borrar macros (null)", async () => {
    const { initialProtein, set, cleared } = EXPECTED.patchMacros;
    const food = await createFood(client, { protein: initialProtein });
    const setRes = await client.patch<FoodResponse>(`/api/foods/${food.id}`, set);
    expect(setRes.body).toMatchObject({ protein: initialProtein, ...set });

    const clearedRes = await client.patch<FoodResponse>(`/api/foods/${food.id}`, cleared);
    expect(clearedRes.body.protein).toBeNull();
    expect(clearedRes.body.carbs).toBe(set.carbs);
  });

  it("FOOD-22 [Borde] un cuerpo vacío no cambia nada", async () => {
    const food = await createFood(client);
    const res = await client.patch<FoodResponse>(`/api/foods/${food.id}`, {});

    expect(res.status).toBe(status.ok);
    expect(res.body).toMatchObject({ name: food.name, calories: food.calories });
  });

  it.each(EXPECTED.patchInvalid)("FOOD-23 [Validación] rechaza con 400: $caso", async ({ body, error }) => {
    const food = await createFood(client);
    const res = await client.patch<ErrorBody>(`/api/foods/${food.id}`, body);

    expect(res.status).toBe(status.badRequest);
    expect(res.body.error).toBe(error);
  });

  it("FOOD-24 [Validación] responde 400 ante un JSON mal formado", async () => {
    const food = await createFood(client);
    const res = await client.raw("PATCH", `/api/foods/${food.id}`, EXPECTED.malformedJson);

    expect(res.status).toBe(status.badRequest);
  });

  it("FOOD-25 [Regla de negocio] responde 409 si la edición deja el alimento idéntico a otro propio", async () => {
    const { first: c1, second: c2 } = EXPECTED.conflictCalories;
    const first = await createFood(client, { calories: c1 });
    const second = await createFood(client, { calories: c2 });
    const res = await client.patch<ErrorBody>(`/api/foods/${second.id}`, { name: first.name, calories: c1 });

    expect(res.status).toBe(status.conflict);
    expect(res.body.error).toBe(messages.identical);
  });

  it("FOOD-26 [Regla de negocio] responde 409 si la edición lo deja idéntico a un alimento del catálogo", async () => {
    const { name, calories, protein, carbs, fat } = EXPECTED.catalog;
    const food = await createFood(client, { calories: EXPECTED.catalogOtherCalories });
    const res = await client.patch<ErrorBody>(`/api/foods/${food.id}`, { name, calories, protein, carbs, fat });

    expect(res.status).toBe(status.conflict);
  });

  it("FOOD-27 [Regla de negocio] renombrar a un nombre existente es válido si los valores difieren", async () => {
    const first = await createFood(client, { calories: EXPECTED.conflictCalories.first });
    const second = await createFood(client, { calories: EXPECTED.conflictCalories.second });
    const res = await client.patch<FoodResponse>(`/api/foods/${second.id}`, { name: first.name });

    expect(res.status).toBe(status.ok);
    expect(res.body.name).toBe(first.name);
  });

  it("FOOD-28 [Regla de negocio] cambiar solo las calorías para igualar a otro alimento del mismo nombre responde 409", async () => {
    const { first: c1, second: c2 } = EXPECTED.conflictCalories;
    const first = await createFood(client, { calories: c1 });
    const second = await createFood(client, { name: first.name, calories: c2 });
    const res = await client.patch<ErrorBody>(`/api/foods/${second.id}`, { calories: c1 });

    expect(res.status).toBe(status.conflict);
  });

  it("FOOD-29 [Regla de negocio] conservar el propio nombre no es un conflicto", async () => {
    const food = await createFood(client);
    const res = await client.patch<FoodResponse>(`/api/foods/${food.id}`, {
      name: food.name,
      calories: EXPECTED.ownNameEdit.calories,
    });

    expect(res.status).toBe(status.ok);
    expect(res.body.calories).toBe(EXPECTED.ownNameEdit.calories);
  });

  it("FOOD-30 [Regla de negocio] renombrar al nombre de un alimento de otro usuario es válido", async () => {
    const theirs = await createFood(intruder);
    const mine = await createFood(client);
    const res = await client.patch<FoodResponse>(`/api/foods/${mine.id}`, { name: theirs.name });

    expect(res.status).toBe(status.ok);
  });

  it("FOOD-31 [Autorización] B recibe 404 al modificar un alimento de D y el alimento no cambia", async () => {
    const food = await createFood(client);
    const res = await intruder.patch<ErrorBody>(`/api/foods/${food.id}`, { name: EXPECTED.hackedName });

    expect(res.status).toBe(status.notFound);
    expect(res.body.error).toBe(messages.notFound);
    const list = await client.get<FoodResponse[]>("/api/foods");
    expect(list.body.find((f) => f.id === food.id)?.name).toBe(food.name);
  });

  it("FOOD-32 [Autorización] el catálogo global es de solo lectura (404)", async () => {
    const res = await client.patch<ErrorBody>(`/api/foods/${EXPECTED.catalog.id}`, {
      calories: EXPECTED.catalogEditCalories,
    });

    expect(res.status).toBe(status.notFound);
    const list = await client.get<FoodResponse[]>("/api/foods");
    expect(list.body.find((f) => f.id === EXPECTED.catalog.id)?.calories).toBe(EXPECTED.catalog.calories);
  });

  it("FOOD-33 [Borde] un id inexistente responde 404", async () => {
    const res = await client.patch<ErrorBody>(`/api/foods/${EXPECTED.missingId}`, { name: EXPECTED.genericName });
    expect(res.status).toBe(status.notFound);
  });
});

describe("FOOD · DELETE /api/foods/[id]", () => {
  let client: ApiClient;
  let intruder: ApiClient;

  beforeAll(() => {
    client = clientFor("D");
    intruder = clientFor("B");
  });

  it("FOOD-34 [Contrato] borra el alimento propio y deja de listarse", async () => {
    const food = await createFood(client);
    const res = await client.delete<{ ok: boolean }>(`/api/foods/${food.id}`);

    expect(res.status).toBe(status.ok);
    expect(res.body).toEqual(EXPECTED.deleteOk);
    const list = await client.get<FoodResponse[]>("/api/foods");
    expect(list.body.map((f) => f.id)).not.toContain(food.id);
  });

  it("FOOD-35 [Borde] un segundo DELETE responde 404", async () => {
    const food = await createFood(client);
    await client.delete(`/api/foods/${food.id}`);
    const again = await client.delete<ErrorBody>(`/api/foods/${food.id}`);

    expect(again.status).toBe(status.notFound);
    expect(again.body.error).toBe(messages.notFound);
  });

  it("FOOD-36 [Autorización] B recibe 404 al borrar un alimento de D y el alimento sigue existiendo", async () => {
    const food = await createFood(client);
    const res = await intruder.delete<ErrorBody>(`/api/foods/${food.id}`);

    expect(res.status).toBe(status.notFound);
    const list = await client.get<FoodResponse[]>("/api/foods");
    expect(list.body.map((f) => f.id)).toContain(food.id);
  });

  it("FOOD-37 [Autorización] el catálogo global no se puede borrar (404)", async () => {
    const res = await client.delete<ErrorBody>(`/api/foods/${EXPECTED.catalog.id}`);

    expect(res.status).toBe(status.notFound);
    const list = await client.get<FoodResponse[]>("/api/foods");
    expect(list.body.map((f) => f.id)).toContain(EXPECTED.catalog.id);
  });

  // LIM-05: el esquema borra en cascada. Eliminar un alimento propio borra también sus registros
  // de comida (incluido el historial de días pasados) y vacía las comidas guardadas que lo usan.
  it("FOOD-38 [Efecto lateral] LIM-05: borrar un alimento elimina los registros y los ítems de comidas que lo usan", async () => {
    const { mealSlot, quantity } = EXPECTED.cascade;
    const profile = await ensureProfile(client);
    const food = await createFood(client);
    const date = utcDateKey(0);
    const entry = await client.post<EntryResponse>("/api/entries", {
      profileId: profile.id,
      mealSlot,
      date,
      foodId: food.id,
      quantity,
    });
    expect(entry.status).toBe(status.created);
    const meal = await createMeal(client, [{ foodId: food.id, quantity }]);

    await client.delete(`/api/foods/${food.id}`);

    const entries = await client.get<EntryResponse[]>(`/api/entries?profileId=${profile.id}&date=${date}`);
    expect(entries.body.map((e) => e.id)).not.toContain(entry.body.id);
    const meals = await client.get<MealResponse[]>("/api/meals");
    expect(meals.body.find((m) => m.id === meal.id)?.items).toEqual([]);
  });
});
