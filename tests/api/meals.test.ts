import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import {
  createFood,
  createMeal,
  uniqueName,
  type ErrorBody,
  type FoodResponse,
  type MealResponse,
} from "./helpers/data";
import { clientFor } from "./helpers/sessions";

const NAME_REQUIRED = "Ingresa un nombre para la comida.";
const ITEMS_REQUIRED = "Agrega al menos un alimento a la comida.";
const ITEM_INVALID = "Cada alimento necesita una cantidad válida.";
const SERVINGS_INVALID = "Las porciones deben ser un número entero entre 2 y 100.";

const EXPECTED = {
  status: { ok: 200, created: 201, badRequest: 400, notFound: 404, conflict: 409 },
  messages: {
    nameRequired: NAME_REQUIRED,
    itemsRequired: ITEMS_REQUIRED,
    nameTaken: "Ya tienes una comida con ese nombre.",
    foodMissing: "Alguno de los alimentos no existe.",
    tooManyItems: "Una comida puede tener hasta 30 alimentos.",
    cookedWeightPrefix: "El peso cocido debe estar entre 1 y",
    notFound: "Comida no encontrada.",
  },
  defaultIcon: "🍱",
  catalogFoodId: "global-arroz-cocido",
  missingFoodId: "no-existe",
  malformedJson: "{no es json",
  deleteOk: { ok: true },
  maxItems: 30,

  // Cantidades de los ítems usados en los distintos escenarios
  quantities: { list: 150, standard: 100, other: 2, food: 300, small: 10, replaceOther: 3, replaceFood: 50, kept: 120, minimal: 1 },

  // POST: guarda ícono (con espacios, se recorta), porciones y peso cocido
  withDetails: { body: { icon: " 🍲 ", servings: 4, cookedWeight: 800 }, saved: { icon: "🍲", servings: 4, cookedWeight: 800 } },

  invalid: [
    { caso: "nombre ausente", override: { name: undefined }, error: NAME_REQUIRED },
    { caso: "nombre vacío", override: { name: "  " }, error: NAME_REQUIRED },
    { caso: "nombre de 81 caracteres", override: { name: "a".repeat(81) }, error: NAME_REQUIRED },
    { caso: "sin alimentos", override: { items: undefined }, error: ITEMS_REQUIRED },
    { caso: "lista de alimentos vacía", override: { items: [] }, error: ITEMS_REQUIRED },
    { caso: "alimentos que no son una lista", override: { items: "x" }, error: ITEMS_REQUIRED },
    { caso: "cantidad 0", override: { items: [{ foodId: "x", quantity: 0 }] }, error: ITEM_INVALID },
    { caso: "cantidad negativa", override: { items: [{ foodId: "x", quantity: -1 }] }, error: ITEM_INVALID },
    { caso: "cantidad como texto", override: { items: [{ foodId: "x", quantity: "5" }] }, error: ITEM_INVALID },
    { caso: "alimento sin foodId", override: { items: [{ quantity: 5 }] }, error: ITEM_INVALID },
    { caso: "ítem nulo", override: { items: [null] }, error: ITEM_INVALID },
    { caso: "porciones 1", override: { servings: 1 }, error: SERVINGS_INVALID },
    { caso: "porciones 101", override: { servings: 101 }, error: SERVINGS_INVALID },
    { caso: "porciones decimales", override: { servings: 2.5 }, error: SERVINGS_INVALID },
    { caso: "porciones como texto", override: { servings: "3" }, error: SERVINGS_INVALID },
  ] as { caso: string; override: Record<string, unknown>; error: string }[],

  invalidCookedWeight: [
    ["menor que 1", 0.5],
    ["mayor que 50.000", 50001],
    ["como texto", "100"],
  ] as [string, unknown][],

  edges: [
    ["porciones mínimas (2)", { servings: 2 }],
    ["porciones máximas (100)", { servings: 100 }],
    ["peso cocido mínimo (1)", { cookedWeight: 1 }],
    ["peso cocido máximo (50.000)", { cookedWeight: 50000 }],
    ["nombre de 80 caracteres", { name: "a".repeat(80) }],
  ] as [string, Record<string, unknown>][],

  // PUT: la comida original tiene detalles que el reemplazo debe resetear
  original: { servings: 4, cookedWeight: 800, icon: "🍲" },
  hackedName: "Hackeada",
};

const { status, messages } = EXPECTED;

describe("MEAL · comidas guardadas", () => {
  let client: ApiClient;
  let intruder: ApiClient;
  let food: FoodResponse;
  let other: FoodResponse;

  beforeAll(async () => {
    client = clientFor("D");
    intruder = clientFor("B");
    food = await createFood(client, { calories: 200 });
    other = await createFood(client, { calories: 100, servingUnit: "UNIT" });
  });

  const body = (overrides: Record<string, unknown> = {}) => ({
    name: uniqueName("Comida"),
    items: [{ foodId: food.id, quantity: EXPECTED.quantities.standard }],
    ...overrides,
  });

  describe("MEAL · GET /api/meals", () => {
    it("MEAL-01 [Contrato] lista las comidas propias con sus alimentos", async () => {
      const { list } = EXPECTED.quantities;
      const meal = await createMeal(client, [{ foodId: food.id, quantity: list }]);
      const res = await client.get<MealResponse[]>("/api/meals");

      expect(res.status).toBe(status.ok);
      const found = res.body.find((m) => m.id === meal.id);
      expect(found?.items).toHaveLength(1);
      expect(found?.items[0]).toMatchObject({ foodId: food.id, quantity: list });
      expect(found?.items[0].food.id).toBe(food.id);
    });

    it("MEAL-02 [Autorización] no lista las comidas de otro usuario", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.standard }]);
      const res = await intruder.get<MealResponse[]>("/api/meals");

      expect(res.body.map((m) => m.id)).not.toContain(meal.id);
    });
  });

  describe("MEAL · POST /api/meals", () => {
    it("MEAL-03 [Contrato] crea una comida con valores por defecto y conserva el orden de los alimentos", async () => {
      const { other: qOther, food: qFood } = EXPECTED.quantities;
      const res = await client.post<MealResponse>("/api/meals", {
        name: `  ${uniqueName("Plato")}  `,
        items: [
          { foodId: other.id, quantity: qOther },
          { foodId: food.id, quantity: qFood },
        ],
      });

      expect(res.status).toBe(status.created);
      expect(res.body.name).toBe(res.body.name.trim());
      expect(res.body.icon).toBe(EXPECTED.defaultIcon);
      expect(res.body.servings).toBeNull();
      expect(res.body.cookedWeight).toBeNull();
      expect(res.body.items.map((i) => [i.foodId, i.quantity, i.position])).toEqual([
        [other.id, qOther, 0],
        [food.id, qFood, 1],
      ]);
    });

    it("MEAL-04 [Contrato] guarda el ícono, las porciones y el peso cocido", async () => {
      const res = await client.post<MealResponse>("/api/meals", body(EXPECTED.withDetails.body));

      expect(res.status).toBe(status.created);
      expect(res.body).toMatchObject(EXPECTED.withDetails.saved);
    });

    it("MEAL-05 [Regla de negocio] acepta un alimento del catálogo global", async () => {
      const res = await client.post<MealResponse>(
        "/api/meals",
        body({ items: [{ foodId: EXPECTED.catalogFoodId, quantity: EXPECTED.quantities.list }] })
      );

      expect(res.status).toBe(status.created);
    });

    it.each(EXPECTED.invalid)("MEAL-06 [Validación] rechaza con 400: $caso", async ({ override, error }) => {
      const res = await client.post<ErrorBody>("/api/meals", body(override));

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(error);
    });

    it.each(EXPECTED.invalidCookedWeight)("MEAL-07 [Validación] rechaza el peso cocido %s", async (_caso, cookedWeight) => {
      const res = await client.post<ErrorBody>("/api/meals", body({ cookedWeight }));

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toContain(messages.cookedWeightPrefix);
    });

    it.each(EXPECTED.edges)("MEAL-08 [Borde] acepta el borde: %s", async (_caso, override) => {
      const name = "name" in override ? override.name : uniqueName("Borde");
      const res = await client.post<MealResponse>("/api/meals", body({ ...override, name }));

      expect(res.status).toBe(status.created);
    });

    it("MEAL-09 [Borde] acepta 30 alimentos y rechaza 31", async () => {
      const { maxItems } = EXPECTED;
      const thirty = Array.from({ length: maxItems }, () => ({ foodId: food.id, quantity: EXPECTED.quantities.small }));
      const ok = await client.post<MealResponse>("/api/meals", body({ items: thirty }));
      expect(ok.status).toBe(status.created);
      expect(ok.body.items).toHaveLength(maxItems);

      const tooMany = await client.post<ErrorBody>(
        "/api/meals",
        body({ items: [...thirty, { foodId: food.id, quantity: EXPECTED.quantities.small }] })
      );
      expect(tooMany.status).toBe(status.badRequest);
      expect(tooMany.body.error).toBe(messages.tooManyItems);
    });

    it("MEAL-10 [Validación] rechaza un alimento que no existe", async () => {
      const res = await client.post<ErrorBody>(
        "/api/meals",
        body({ items: [{ foodId: EXPECTED.missingFoodId, quantity: EXPECTED.quantities.small }] })
      );

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.foodMissing);
    });

    it("MEAL-11 [Autorización] rechaza un alimento propio de otro usuario", async () => {
      const theirs = await createFood(intruder);
      const res = await client.post<ErrorBody>(
        "/api/meals",
        body({ items: [{ foodId: theirs.id, quantity: EXPECTED.quantities.small }] })
      );

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.foodMissing);
    });

    it("MEAL-12 [Validación] responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("POST", "/api/meals", EXPECTED.malformedJson);

      expect(res.status).toBe(status.badRequest);
      expect((res.body as ErrorBody).error).toBe(messages.nameRequired);
    });

    it("MEAL-13 [Regla de negocio] responde 409 si ya existe una comida propia con ese nombre", async () => {
      const first = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.small }]);
      const res = await client.post<ErrorBody>("/api/meals", body({ name: ` ${first.name} ` }));

      expect(res.status).toBe(status.conflict);
      expect(res.body.error).toBe(messages.nameTaken);
    });

    it("MEAL-14 [Regla de negocio] otro usuario puede usar el mismo nombre de comida", async () => {
      const mine = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.small }]);
      const theirFood = await createFood(intruder);
      const res = await intruder.post<MealResponse>("/api/meals", {
        name: mine.name,
        items: [{ foodId: theirFood.id, quantity: EXPECTED.quantities.small }],
      });

      expect(res.status).toBe(status.created);
    });
  });

  describe("MEAL · PUT /api/meals/[id]", () => {
    it("MEAL-15 [Contrato] reemplaza nombre, ícono, alimentos y datos de porciones", async () => {
      const { replaceOther, replaceFood, standard } = EXPECTED.quantities;
      const meal = await createMeal(client, [{ foodId: food.id, quantity: standard }], EXPECTED.original);
      const newName = uniqueName("Nueva");
      const res = await client.put<MealResponse>(`/api/meals/${meal.id}`, {
        name: newName,
        items: [
          { foodId: other.id, quantity: replaceOther },
          { foodId: food.id, quantity: replaceFood },
        ],
      });

      expect(res.status).toBe(status.ok);
      expect(res.body.name).toBe(newName);
      expect(res.body.icon).toBe(EXPECTED.defaultIcon);
      expect(res.body.servings).toBeNull();
      expect(res.body.cookedWeight).toBeNull();
      expect(res.body.items.map((i) => [i.foodId, i.quantity, i.position])).toEqual([
        [other.id, replaceOther, 0],
        [food.id, replaceFood, 1],
      ]);
      const list = await client.get<MealResponse[]>("/api/meals");
      expect(list.body.find((m) => m.id === meal.id)?.items).toHaveLength(2);
    });

    it("MEAL-16 [Regla de negocio] conservar el propio nombre no es un conflicto", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.standard }]);
      const res = await client.put<MealResponse>(`/api/meals/${meal.id}`, {
        name: meal.name,
        items: [{ foodId: food.id, quantity: EXPECTED.quantities.kept }],
      });

      expect(res.status).toBe(status.ok);
      expect(res.body.items[0].quantity).toBe(EXPECTED.quantities.kept);
    });

    it("MEAL-17 [Regla de negocio] responde 409 si el nombre coincide con otra comida propia", async () => {
      const { standard } = EXPECTED.quantities;
      const first = await createMeal(client, [{ foodId: food.id, quantity: standard }]);
      const second = await createMeal(client, [{ foodId: food.id, quantity: standard }]);
      const res = await client.put<ErrorBody>(`/api/meals/${second.id}`, {
        name: first.name,
        items: [{ foodId: food.id, quantity: standard }],
      });

      expect(res.status).toBe(status.conflict);
      expect(res.body.error).toBe(messages.nameTaken);
    });

    it("MEAL-18 [Validación] valida el cuerpo igual que al crear y no modifica la comida", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.standard }]);
      const res = await client.put<ErrorBody>(`/api/meals/${meal.id}`, { name: meal.name, items: [] });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.itemsRequired);
      const list = await client.get<MealResponse[]>("/api/meals");
      expect(list.body.find((m) => m.id === meal.id)?.items).toHaveLength(1);
    });

    it("MEAL-19 [Validación] rechaza un alimento inexistente", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.standard }]);
      const res = await client.put<ErrorBody>(`/api/meals/${meal.id}`, {
        name: meal.name,
        items: [{ foodId: EXPECTED.missingFoodId, quantity: EXPECTED.quantities.minimal }],
      });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.foodMissing);
    });

    it("MEAL-20 [Autorización] B recibe 404 aunque el cuerpo sea inválido, y la comida no cambia", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.standard }]);
      const invalidRes = await intruder.put<ErrorBody>(`/api/meals/${meal.id}`, {});
      const validRes = await intruder.put<ErrorBody>(`/api/meals/${meal.id}`, {
        name: EXPECTED.hackedName,
        items: [{ foodId: food.id, quantity: EXPECTED.quantities.minimal }],
      });

      expect(invalidRes.status).toBe(status.notFound);
      expect(validRes.status).toBe(status.notFound);
      expect(validRes.body.error).toBe(messages.notFound);
      const list = await client.get<MealResponse[]>("/api/meals");
      expect(list.body.find((m) => m.id === meal.id)?.name).toBe(meal.name);
    });

    it("MEAL-21 [Borde] un id inexistente responde 404", async () => {
      const res = await client.put<ErrorBody>(`/api/meals/${EXPECTED.missingFoodId}`, body());
      expect(res.status).toBe(status.notFound);
    });
  });

  describe("MEAL · DELETE /api/meals/[id]", () => {
    it("MEAL-22 [Contrato] borra la comida, pero no sus alimentos", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.standard }]);
      const res = await client.delete<{ ok: boolean }>(`/api/meals/${meal.id}`);

      expect(res.status).toBe(status.ok);
      expect(res.body).toEqual(EXPECTED.deleteOk);
      const meals = await client.get<MealResponse[]>("/api/meals");
      expect(meals.body.map((m) => m.id)).not.toContain(meal.id);
      const foods = await client.get<FoodResponse[]>("/api/foods");
      expect(foods.body.map((f) => f.id)).toContain(food.id);
    });

    it("MEAL-23 [Borde] un segundo DELETE responde 404", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.standard }]);
      await client.delete(`/api/meals/${meal.id}`);
      const again = await client.delete<ErrorBody>(`/api/meals/${meal.id}`);

      expect(again.status).toBe(status.notFound);
      expect(again.body.error).toBe(messages.notFound);
    });

    it("MEAL-24 [Autorización] B recibe 404 al borrar una comida de D y la comida sigue existiendo", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: EXPECTED.quantities.standard }]);
      const res = await intruder.delete<ErrorBody>(`/api/meals/${meal.id}`);

      expect(res.status).toBe(status.notFound);
      const list = await client.get<MealResponse[]>("/api/meals");
      expect(list.body.map((m) => m.id)).toContain(meal.id);
    });
  });
});
