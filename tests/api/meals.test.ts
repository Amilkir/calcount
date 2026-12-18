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
const NAME_TAKEN = "Ya tienes una comida con ese nombre.";

describe("comidas guardadas", () => {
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
    items: [{ foodId: food.id, quantity: 100 }],
    ...overrides,
  });

  describe("GET /api/meals", () => {
    it("lista las comidas propias con sus alimentos", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 150 }]);
      const res = await client.get<MealResponse[]>("/api/meals");

      expect(res.status).toBe(200);
      const found = res.body.find((m) => m.id === meal.id);
      expect(found?.items).toHaveLength(1);
      expect(found?.items[0]).toMatchObject({ foodId: food.id, quantity: 150 });
      expect(found?.items[0].food.id).toBe(food.id);
    });

    it("no lista las comidas de otro usuario", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const res = await intruder.get<MealResponse[]>("/api/meals");

      expect(res.body.map((m) => m.id)).not.toContain(meal.id);
    });
  });

  describe("POST /api/meals", () => {
    it("crea una comida con valores por defecto y conserva el orden de los alimentos", async () => {
      const res = await client.post<MealResponse>("/api/meals", {
        name: `  ${uniqueName("Plato")}  `,
        items: [
          { foodId: other.id, quantity: 2 },
          { foodId: food.id, quantity: 300 },
        ],
      });

      expect(res.status).toBe(201);
      expect(res.body.name).toBe(res.body.name.trim());
      expect(res.body.icon).toBe("🍱");
      expect(res.body.servings).toBeNull();
      expect(res.body.cookedWeight).toBeNull();
      expect(res.body.items.map((i) => [i.foodId, i.quantity, i.position])).toEqual([
        [other.id, 2, 0],
        [food.id, 300, 1],
      ]);
    });

    it("guarda el ícono, las porciones y el peso cocido", async () => {
      const res = await client.post<MealResponse>(
        "/api/meals",
        body({ icon: " 🍲 ", servings: 4, cookedWeight: 800 })
      );

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ icon: "🍲", servings: 4, cookedWeight: 800 });
    });

    it("acepta un alimento del catálogo global", async () => {
      const res = await client.post<MealResponse>(
        "/api/meals",
        body({ items: [{ foodId: "global-arroz-cocido", quantity: 150 }] })
      );

      expect(res.status).toBe(201);
    });

    const invalid: { caso: string; override: Record<string, unknown>; error: string }[] = [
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
    ];

    it.each(invalid)("rechaza con 400: $caso", async ({ override, error }) => {
      const res = await client.post<ErrorBody>("/api/meals", body(override));

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(error);
    });

    it.each([
      ["menor que 1", 0.5],
      ["mayor que 50.000", 50001],
      ["como texto", "100"],
    ])("rechaza el peso cocido %s", async (_caso, cookedWeight) => {
      const res = await client.post<ErrorBody>("/api/meals", body({ cookedWeight }));

      expect(res.status).toBe(400);
      expect(res.body.error).toContain("El peso cocido debe estar entre 1 y");
    });

    it.each([
      ["porciones mínimas (2)", { servings: 2 }],
      ["porciones máximas (100)", { servings: 100 }],
      ["peso cocido mínimo (1)", { cookedWeight: 1 }],
      ["peso cocido máximo (50.000)", { cookedWeight: 50000 }],
      ["nombre de 80 caracteres", { name: "a".repeat(80) }],
    ])("acepta el borde: %s", async (_caso, override) => {
      const name = "name" in override ? override.name : uniqueName("Borde");
      const res = await client.post<MealResponse>("/api/meals", body({ ...override, name }));

      expect(res.status).toBe(201);
    });

    it("acepta 30 alimentos y rechaza 31", async () => {
      const thirty = Array.from({ length: 30 }, () => ({ foodId: food.id, quantity: 10 }));
      const ok = await client.post<MealResponse>("/api/meals", body({ items: thirty }));
      expect(ok.status).toBe(201);
      expect(ok.body.items).toHaveLength(30);

      const tooMany = await client.post<ErrorBody>(
        "/api/meals",
        body({ items: [...thirty, { foodId: food.id, quantity: 10 }] })
      );
      expect(tooMany.status).toBe(400);
      expect(tooMany.body.error).toBe("Una comida puede tener hasta 30 alimentos.");
    });

    it("rechaza un alimento que no existe", async () => {
      const res = await client.post<ErrorBody>(
        "/api/meals",
        body({ items: [{ foodId: "no-existe", quantity: 10 }] })
      );

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Alguno de los alimentos no existe.");
    });

    it("rechaza un alimento propio de otro usuario", async () => {
      const theirs = await createFood(intruder);
      const res = await client.post<ErrorBody>(
        "/api/meals",
        body({ items: [{ foodId: theirs.id, quantity: 10 }] })
      );

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Alguno de los alimentos no existe.");
    });

    it("responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("POST", "/api/meals", "{no es json");

      expect(res.status).toBe(400);
      expect((res.body as ErrorBody).error).toBe(NAME_REQUIRED);
    });

    it("responde 409 si ya existe una comida propia con ese nombre", async () => {
      const first = await createMeal(client, [{ foodId: food.id, quantity: 10 }]);
      const res = await client.post<ErrorBody>("/api/meals", body({ name: ` ${first.name} ` }));

      expect(res.status).toBe(409);
      expect(res.body.error).toBe(NAME_TAKEN);
    });

    it("otro usuario puede usar el mismo nombre de comida", async () => {
      const mine = await createMeal(client, [{ foodId: food.id, quantity: 10 }]);
      const theirFood = await createFood(intruder);
      const res = await intruder.post<MealResponse>("/api/meals", {
        name: mine.name,
        items: [{ foodId: theirFood.id, quantity: 10 }],
      });

      expect(res.status).toBe(201);
    });
  });

  describe("PUT /api/meals/[id]", () => {
    it("reemplaza nombre, ícono, alimentos y datos de porciones", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }], {
        servings: 4,
        cookedWeight: 800,
        icon: "🍲",
      });
      const newName = uniqueName("Nueva");
      const res = await client.put<MealResponse>(`/api/meals/${meal.id}`, {
        name: newName,
        items: [
          { foodId: other.id, quantity: 3 },
          { foodId: food.id, quantity: 50 },
        ],
      });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe(newName);
      expect(res.body.icon).toBe("🍱");
      expect(res.body.servings).toBeNull();
      expect(res.body.cookedWeight).toBeNull();
      expect(res.body.items.map((i) => [i.foodId, i.quantity, i.position])).toEqual([
        [other.id, 3, 0],
        [food.id, 50, 1],
      ]);
      const list = await client.get<MealResponse[]>("/api/meals");
      expect(list.body.find((m) => m.id === meal.id)?.items).toHaveLength(2);
    });

    it("conservar el propio nombre no es un conflicto", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const res = await client.put<MealResponse>(`/api/meals/${meal.id}`, {
        name: meal.name,
        items: [{ foodId: food.id, quantity: 120 }],
      });

      expect(res.status).toBe(200);
      expect(res.body.items[0].quantity).toBe(120);
    });

    it("responde 409 si el nombre coincide con otra comida propia", async () => {
      const first = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const second = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const res = await client.put<ErrorBody>(`/api/meals/${second.id}`, {
        name: first.name,
        items: [{ foodId: food.id, quantity: 100 }],
      });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe(NAME_TAKEN);
    });

    it("valida el cuerpo igual que al crear y no modifica la comida", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const res = await client.put<ErrorBody>(`/api/meals/${meal.id}`, { name: meal.name, items: [] });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(ITEMS_REQUIRED);
      const list = await client.get<MealResponse[]>("/api/meals");
      expect(list.body.find((m) => m.id === meal.id)?.items).toHaveLength(1);
    });

    it("rechaza un alimento inexistente", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const res = await client.put<ErrorBody>(`/api/meals/${meal.id}`, {
        name: meal.name,
        items: [{ foodId: "no-existe", quantity: 1 }],
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Alguno de los alimentos no existe.");
    });

    it("B recibe 404 aunque el cuerpo sea inválido, y la comida no cambia", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const invalidRes = await intruder.put<ErrorBody>(`/api/meals/${meal.id}`, {});
      const validRes = await intruder.put<ErrorBody>(`/api/meals/${meal.id}`, {
        name: "Hackeada",
        items: [{ foodId: food.id, quantity: 1 }],
      });

      expect(invalidRes.status).toBe(404);
      expect(validRes.status).toBe(404);
      expect(validRes.body.error).toBe("Comida no encontrada.");
      const list = await client.get<MealResponse[]>("/api/meals");
      expect(list.body.find((m) => m.id === meal.id)?.name).toBe(meal.name);
    });

    it("un id inexistente responde 404", async () => {
      const res = await client.put<ErrorBody>("/api/meals/no-existe", body());
      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/meals/[id]", () => {
    it("borra la comida, pero no sus alimentos", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const res = await client.delete<{ ok: boolean }>(`/api/meals/${meal.id}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      const meals = await client.get<MealResponse[]>("/api/meals");
      expect(meals.body.map((m) => m.id)).not.toContain(meal.id);
      const foods = await client.get<FoodResponse[]>("/api/foods");
      expect(foods.body.map((f) => f.id)).toContain(food.id);
    });

    it("un segundo DELETE responde 404", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      await client.delete(`/api/meals/${meal.id}`);
      const again = await client.delete<ErrorBody>(`/api/meals/${meal.id}`);

      expect(again.status).toBe(404);
      expect(again.body.error).toBe("Comida no encontrada.");
    });

    it("B recibe 404 al borrar una comida de D y la comida sigue existiendo", async () => {
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);
      const res = await intruder.delete<ErrorBody>(`/api/meals/${meal.id}`);

      expect(res.status).toBe(404);
      const list = await client.get<MealResponse[]>("/api/meals");
      expect(list.body.map((m) => m.id)).toContain(meal.id);
    });
  });
});
