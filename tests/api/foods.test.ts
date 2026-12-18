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
const IDENTICAL = "Ya existe un alimento idéntico (mismo nombre, porción, calorías y macros).";
const INVALID_FOOD = "Datos de alimento inválidos o incompletos.";

describe("alimentos", () => {
  let client: ApiClient;
  let intruder: ApiClient;

  beforeAll(() => {
    client = clientFor("D");
    intruder = clientFor("B");
  });

  describe("GET /api/foods", () => {
    it("incluye el catálogo global y los alimentos propios", async () => {
      const own = await createFood(client);
      const res = await client.get<FoodResponse[]>("/api/foods");

      expect(res.status).toBe(200);
      const ids = res.body.map((f) => f.id);
      expect(ids).toContain(CATALOG_FOOD.id);
      expect(ids).toContain(own.id);
    });

    it("no incluye los alimentos propios de otro usuario", async () => {
      const own = await createFood(client);
      const res = await intruder.get<FoodResponse[]>("/api/foods");

      expect(res.body.map((f) => f.id)).not.toContain(own.id);
    });
  });

  describe("POST /api/foods", () => {
    it("crea un alimento con los datos recibidos y el ícono por defecto", async () => {
      const body = foodBody({ name: `  ${uniqueName("Lenteja")}  `, category: "  Legumbres  ", calories: 116 });
      const res = await client.post<FoodResponse>("/api/foods", body);

      expect(res.status).toBe(201);
      expect(res.body.name).toBe(body.name.trim());
      expect(res.body.category).toBe("Legumbres");
      expect(res.body.calories).toBe(116);
      expect(res.body.icon).toBe("🍽️");
      expect(res.body.userId).not.toBeNull();
      expect(res.body.protein).toBeNull();
    });

    it("guarda el ícono y los macros cuando se envían", async () => {
      const res = await client.post<FoodResponse>(
        "/api/foods",
        foodBody({ icon: " 🫘 ", protein: 9, carbs: 20.5, fat: 0.5, foodType: "PROTEINAS", servingUnit: "UNIT" })
      );

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        icon: "🫘",
        protein: 9,
        carbs: 20.5,
        fat: 0.5,
        foodType: "PROTEINAS",
        servingUnit: "UNIT",
      });
    });

    it("el alimento creado aparece en el listado del dueño", async () => {
      const created = await createFood(client);
      const list = await client.get<FoodResponse[]>("/api/foods");

      expect(list.body.find((f) => f.id === created.id)).toMatchObject({ name: created.name });
    });

    const invalid: { caso: string; override: Record<string, unknown> }[] = [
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
    ];

    it.each(invalid)("rechaza con 400: $caso", async ({ override }) => {
      const res = await client.post<ErrorBody>("/api/foods", foodBody(override));

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(INVALID_FOOD);
    });

    it.each([
      ["proteína negativa", { protein: -1 }],
      ["carbohidratos como texto", { carbs: "10" }],
      ["grasa no finita", { fat: null, protein: "x" }],
    ])("rechaza macros inválidos: %s", async (_caso, macros) => {
      const res = await client.post<ErrorBody>("/api/foods", foodBody(macros));

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Macronutrientes inválidos.");
    });

    it("acepta calorías mínimas válidas (0.1)", async () => {
      const res = await client.post<FoodResponse>("/api/foods", foodBody({ calories: 0.1 }));

      expect(res.status).toBe(201);
      expect(res.body.calories).toBe(0.1);
    });

    it("responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("POST", "/api/foods", "{no es json");

      expect(res.status).toBe(400);
      expect((res.body as ErrorBody).error).toBe(INVALID_FOOD);
    });

    describe("nombres repetidos: solo el alimento idéntico es error", () => {
      const withMacros = { calories: 200, protein: 10, carbs: 20, fat: 5 };

      it("responde 409 si ya existe un alimento propio idéntico", async () => {
        const first = await createFood(client, withMacros);
        const res = await client.post<ErrorBody>("/api/foods", foodBody({ ...withMacros, name: first.name }));

        expect(res.status).toBe(409);
        expect(res.body.error).toBe(IDENTICAL);
      });

      it("el duplicado se detecta ignorando espacios alrededor del nombre", async () => {
        const first = await createFood(client);
        const res = await client.post<ErrorBody>("/api/foods", foodBody({ name: `  ${first.name}  ` }));

        expect(res.status).toBe(409);
      });

      it("categoría, tipo e ícono distintos no evitan el duplicado", async () => {
        const first = await createFood(client, withMacros);
        const res = await client.post<ErrorBody>(
          "/api/foods",
          foodBody({ ...withMacros, name: first.name, category: "Otra", foodType: "GRASAS", icon: "🥑" })
        );

        expect(res.status).toBe(409);
      });

      it.each([
        ["calorías", { calories: 201 }],
        ["unidad de porción", { servingUnit: "UNIT" }],
        ["proteína", { protein: 11 }],
        ["carbohidratos", { carbs: 21 }],
        ["grasa", { fat: 6 }],
        ["un macro ausente", { fat: undefined }],
      ])("se permite el mismo nombre si difiere %s", async (_campo, override) => {
        const first = await createFood(client, withMacros);
        const res = await client.post<FoodResponse>(
          "/api/foods",
          foodBody({ ...withMacros, name: first.name, ...override })
        );

        expect(res.status).toBe(201);
        expect(res.body.id).not.toBe(first.id);
      });

      it("ambos alimentos con el mismo nombre quedan en el listado", async () => {
        const first = await createFood(client, withMacros);
        const second = await createFood(client, { ...withMacros, name: first.name, calories: 250 });
        const list = await client.get<FoodResponse[]>("/api/foods");

        const sameName = list.body.filter((f) => f.name === first.name).map((f) => f.id);
        expect(sameName.sort()).toEqual([first.id, second.id].sort());
      });

      it("responde 409 si es idéntico a un alimento del catálogo", async () => {
        const res = await client.post<ErrorBody>("/api/foods", foodBody({ ...CATALOG_FOOD, id: undefined }));

        expect(res.status).toBe(409);
        expect(res.body.error).toBe(IDENTICAL);
      });

      it("se permite el nombre del catálogo con otras calorías", async () => {
        const res = await client.post<FoodResponse>(
          "/api/foods",
          foodBody({ name: CATALOG_FOOD.name, calories: 999 })
        );

        expect(res.status).toBe(201);
      });
    });

    it("otro usuario puede crear un alimento con el mismo nombre que uno ajeno", async () => {
      const mine = await createFood(client);
      const res = await intruder.post<FoodResponse>("/api/foods", foodBody({ name: mine.name }));

      expect(res.status).toBe(201);
      expect(res.body.id).not.toBe(mine.id);
    });

    it("ignora id y userId enviados en el cuerpo", async () => {
      const res = await client.post<FoodResponse>(
        "/api/foods",
        foodBody({ id: "id-impuesto", userId: null })
      );

      expect(res.status).toBe(201);
      expect(res.body.id).not.toBe("id-impuesto");
      expect(res.body.userId).not.toBeNull();
    });
  });

  describe("PATCH /api/foods/[id]", () => {
    it("actualiza los campos enviados y conserva los demás", async () => {
      const food = await createFood(client, { calories: 100, protein: 5 });
      const res = await client.patch<FoodResponse>(`/api/foods/${food.id}`, {
        name: ` ${uniqueName("Renombrado")} `,
        calories: 150,
        icon: "🥣",
      });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe(res.body.name.trim());
      expect(res.body.name).not.toBe(food.name);
      expect(res.body.calories).toBe(150);
      expect(res.body.icon).toBe("🥣");
      expect(res.body.protein).toBe(5);
      expect(res.body.category).toBe(food.category);
    });

    it("permite cambiar categoría, unidad y tipo", async () => {
      const food = await createFood(client);
      const res = await client.patch<FoodResponse>(`/api/foods/${food.id}`, {
        category: "Otra",
        servingUnit: "UNIT",
        foodType: "GRASAS",
      });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ category: "Otra", servingUnit: "UNIT", foodType: "GRASAS" });
    });

    it("permite asignar y borrar macros (null)", async () => {
      const food = await createFood(client, { protein: 5 });
      const set = await client.patch<FoodResponse>(`/api/foods/${food.id}`, { carbs: 12, fat: 3 });
      expect(set.body).toMatchObject({ protein: 5, carbs: 12, fat: 3 });

      const cleared = await client.patch<FoodResponse>(`/api/foods/${food.id}`, { protein: null });
      expect(cleared.body.protein).toBeNull();
      expect(cleared.body.carbs).toBe(12);
    });

    it("un cuerpo vacío no cambia nada", async () => {
      const food = await createFood(client);
      const res = await client.patch<FoodResponse>(`/api/foods/${food.id}`, {});

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ name: food.name, calories: food.calories });
    });

    const invalid: { caso: string; body: Record<string, unknown>; error: string }[] = [
      { caso: "nombre vacío", body: { name: " " }, error: "Nombre inválido." },
      { caso: "categoría vacía", body: { category: "" }, error: "Categoría inválida." },
      { caso: "ícono vacío", body: { icon: "" }, error: "Ícono inválido." },
      { caso: "unidad desconocida", body: { servingUnit: "X" }, error: "Unidad de porción inválida." },
      { caso: "tipo desconocido", body: { foodType: "X" }, error: "Tipo de alimento inválido." },
      { caso: "calorías 0", body: { calories: 0 }, error: "Calorías inválidas." },
      { caso: "calorías negativas", body: { calories: -5 }, error: "Calorías inválidas." },
      { caso: "calorías como texto", body: { calories: "9" }, error: "Calorías inválidas." },
      { caso: "macros inválidos", body: { fat: -1 }, error: "Macronutrientes inválidos." },
    ];

    it.each(invalid)("rechaza con 400: $caso", async ({ body, error }) => {
      const food = await createFood(client);
      const res = await client.patch<ErrorBody>(`/api/foods/${food.id}`, body);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(error);
    });

    it("responde 400 ante un JSON mal formado", async () => {
      const food = await createFood(client);
      const res = await client.raw("PATCH", `/api/foods/${food.id}`, "{no es json");

      expect(res.status).toBe(400);
    });

    it("responde 409 si la edición deja el alimento idéntico a otro propio", async () => {
      const first = await createFood(client, { calories: 200 });
      const second = await createFood(client, { calories: 300 });
      const res = await client.patch<ErrorBody>(`/api/foods/${second.id}`, { name: first.name, calories: 200 });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe(IDENTICAL);
    });

    it("responde 409 si la edición lo deja idéntico a un alimento del catálogo", async () => {
      const food = await createFood(client, { calories: 999 });
      const res = await client.patch<ErrorBody>(`/api/foods/${food.id}`, {
        name: CATALOG_FOOD.name,
        calories: CATALOG_FOOD.calories,
        protein: CATALOG_FOOD.protein,
        carbs: CATALOG_FOOD.carbs,
        fat: CATALOG_FOOD.fat,
      });

      expect(res.status).toBe(409);
    });

    it("renombrar a un nombre existente es válido si los valores difieren", async () => {
      const first = await createFood(client, { calories: 200 });
      const second = await createFood(client, { calories: 300 });
      const res = await client.patch<FoodResponse>(`/api/foods/${second.id}`, { name: first.name });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe(first.name);
    });

    it("cambiar solo las calorías para igualar a otro alimento del mismo nombre responde 409", async () => {
      const first = await createFood(client, { calories: 200 });
      const second = await createFood(client, { name: first.name, calories: 300 });
      const res = await client.patch<ErrorBody>(`/api/foods/${second.id}`, { calories: 200 });

      expect(res.status).toBe(409);
    });

    it("conservar el propio nombre no es un conflicto", async () => {
      const food = await createFood(client);
      const res = await client.patch<FoodResponse>(`/api/foods/${food.id}`, {
        name: food.name,
        calories: 321,
      });

      expect(res.status).toBe(200);
      expect(res.body.calories).toBe(321);
    });

    it("renombrar al nombre de un alimento de otro usuario es válido", async () => {
      const theirs = await createFood(intruder);
      const mine = await createFood(client);
      const res = await client.patch<FoodResponse>(`/api/foods/${mine.id}`, { name: theirs.name });

      expect(res.status).toBe(200);
    });

    it("B recibe 404 al modificar un alimento de D y el alimento no cambia", async () => {
      const food = await createFood(client);
      const res = await intruder.patch<ErrorBody>(`/api/foods/${food.id}`, { name: "Hackeado" });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Alimento no encontrado.");
      const list = await client.get<FoodResponse[]>("/api/foods");
      expect(list.body.find((f) => f.id === food.id)?.name).toBe(food.name);
    });

    it("el catálogo global es de solo lectura (404)", async () => {
      const res = await client.patch<ErrorBody>(`/api/foods/${CATALOG_FOOD.id}`, { calories: 1 });

      expect(res.status).toBe(404);
      const list = await client.get<FoodResponse[]>("/api/foods");
      expect(list.body.find((f) => f.id === CATALOG_FOOD.id)?.calories).toBe(130);
    });

    it("un id inexistente responde 404", async () => {
      const res = await client.patch<ErrorBody>("/api/foods/no-existe", { name: "X" });
      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/foods/[id]", () => {
    it("borra el alimento propio y deja de listarse", async () => {
      const food = await createFood(client);
      const res = await client.delete<{ ok: boolean }>(`/api/foods/${food.id}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      const list = await client.get<FoodResponse[]>("/api/foods");
      expect(list.body.map((f) => f.id)).not.toContain(food.id);
    });

    it("un segundo DELETE responde 404", async () => {
      const food = await createFood(client);
      await client.delete(`/api/foods/${food.id}`);
      const again = await client.delete<ErrorBody>(`/api/foods/${food.id}`);

      expect(again.status).toBe(404);
      expect(again.body.error).toBe("Alimento no encontrado.");
    });

    it("B recibe 404 al borrar un alimento de D y el alimento sigue existiendo", async () => {
      const food = await createFood(client);
      const res = await intruder.delete<ErrorBody>(`/api/foods/${food.id}`);

      expect(res.status).toBe(404);
      const list = await client.get<FoodResponse[]>("/api/foods");
      expect(list.body.map((f) => f.id)).toContain(food.id);
    });

    it("el catálogo global no se puede borrar (404)", async () => {
      const res = await client.delete<ErrorBody>(`/api/foods/${CATALOG_FOOD.id}`);

      expect(res.status).toBe(404);
      const list = await client.get<FoodResponse[]>("/api/foods");
      expect(list.body.map((f) => f.id)).toContain(CATALOG_FOOD.id);
    });

    // LIM-05: el esquema borra en cascada. Eliminar un alimento propio borra también sus registros
    // de comida (incluido el historial de días pasados) y vacía las comidas guardadas que lo usan.
    it("LIM-05: borrar un alimento elimina los registros y los ítems de comidas que lo usan", async () => {
      const profile = await ensureProfile(client);
      const food = await createFood(client);
      const date = utcDateKey(0);
      const entry = await client.post<EntryResponse>("/api/entries", {
        profileId: profile.id,
        mealSlot: "LUNCH",
        date,
        foodId: food.id,
        quantity: 100,
      });
      expect(entry.status).toBe(201);
      const meal = await createMeal(client, [{ foodId: food.id, quantity: 100 }]);

      await client.delete(`/api/foods/${food.id}`);

      const entries = await client.get<EntryResponse[]>(`/api/entries?profileId=${profile.id}&date=${date}`);
      expect(entries.body.map((e) => e.id)).not.toContain(entry.body.id);
      const meals = await client.get<MealResponse[]>("/api/meals");
      expect(meals.body.find((m) => m.id === meal.id)?.items).toEqual([]);
    });
  });
});
