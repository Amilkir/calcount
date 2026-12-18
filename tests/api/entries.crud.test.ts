import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import {
  createFood,
  createMeal,
  ensureProfile,
  type EntryResponse,
  type ErrorBody,
  type FoodResponse,
  type MealResponse,
  type ProfileResponse,
} from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

const INVALID_ENTRY = "Datos de registro inválidos o incompletos.";
const today = utcDateKey(0);

describe("registros de comida", () => {
  let client: ApiClient;
  let intruder: ApiClient;
  let profile: ProfileResponse;
  let grams: FoodResponse; // 200 kcal por 100 g, sin macros
  let unit: FoodResponse; // 70 kcal por unidad, sin macros

  beforeAll(async () => {
    client = clientFor("E");
    intruder = clientFor("B");
    profile = await ensureProfile(client);
    grams = await createFood(client, { calories: 200, servingUnit: "GRAMS_100", foodType: "CARBOHIDRATOS" });
    unit = await createFood(client, { calories: 70, servingUnit: "UNIT", foodType: "PROTEINAS" });
  });

  const entriesOn = async (date = today) =>
    (await client.get<EntryResponse[]>(`/api/entries?profileId=${profile.id}&date=${date}`)).body;

  afterEach(async () => {
    for (const entry of await entriesOn()) await client.delete(`/api/entries/${entry.id}`);
  });

  const post = (body: Record<string, unknown>) =>
    client.post<EntryResponse & ErrorBody & { count: number }>("/api/entries", {
      profileId: profile.id,
      mealSlot: "LUNCH",
      date: today,
      ...body,
    });

  describe("POST con un alimento", () => {
    it("calcula las calorías por 100 g", async () => {
      const res = await post({ foodId: grams.id, quantity: 150 });

      expect(res.status).toBe(201);
      expect(res.body.calories).toBe(300);
      expect(res.body.quantity).toBe(150);
      expect(res.body.food?.id).toBe(grams.id);
      expect(res.body.mealSlot).toBe("LUNCH");
    });

    it("calcula las calorías por unidad", async () => {
      const res = await post({ foodId: unit.id, quantity: 3 });

      expect(res.status).toBe(201);
      expect(res.body.calories).toBe(210);
    });

    it("acepta un alimento del catálogo global", async () => {
      const res = await post({ foodId: "global-arroz-cocido", quantity: 200 });

      expect(res.status).toBe(201);
      expect(res.body.calories).toBe(260);
    });

    it.each(["BREAKFAST", "LUNCH", "DINNER", "SNACK", "EXTRA"])("acepta el momento %s", async (mealSlot) => {
      const res = await post({ foodId: grams.id, quantity: 100, mealSlot });

      expect(res.status).toBe(201);
      expect(res.body.mealSlot).toBe(mealSlot);
    });

    it("el registro aparece al consultar el día y se devuelven en orden de creación", async () => {
      const first = await post({ foodId: grams.id, quantity: 100 });
      const second = await post({ foodId: unit.id, quantity: 1 });

      const list = await entriesOn();
      expect(list.map((e) => e.id)).toEqual([first.body.id, second.body.id]);
    });

    const invalid: { caso: string; override: Record<string, unknown>; status: number; error: string }[] = [
      { caso: "sin profileId", override: { profileId: undefined, foodId: "x", quantity: 1 }, status: 400, error: INVALID_ENTRY },
      { caso: "momento de comida desconocido", override: { mealSlot: "BRUNCH", foodId: "x", quantity: 1 }, status: 400, error: INVALID_ENTRY },
      { caso: "momento de comida ausente", override: { mealSlot: undefined, foodId: "x", quantity: 1 }, status: 400, error: INVALID_ENTRY },
      { caso: "sin alimento ni descripción", override: { quantity: 1 }, status: 400, error: INVALID_ENTRY },
      { caso: "cantidad 0", override: { foodId: "x", quantity: 0 }, status: 400, error: INVALID_ENTRY },
      { caso: "cantidad negativa", override: { foodId: "x", quantity: -5 }, status: 400, error: INVALID_ENTRY },
      { caso: "cantidad como texto", override: { foodId: "x", quantity: "5" }, status: 400, error: INVALID_ENTRY },
      { caso: "descripción en blanco sin alimento", override: { freeDescription: "   ", calories: 100 }, status: 400, error: INVALID_ENTRY },
      { caso: "alimento inexistente", override: { foodId: "no-existe", quantity: 1 }, status: 404, error: "Alimento no encontrado." },
    ];

    it.each(invalid)("rechaza: $caso", async ({ override, status, error }) => {
      const res = await post(override);

      expect(res.status).toBe(status);
      expect(res.body.error).toBe(error);
      expect(await entriesOn()).toEqual([]);
    });

    it("rechaza un alimento propio de otro usuario (404)", async () => {
      const theirs = await createFood(intruder);
      const res = await post({ foodId: theirs.id, quantity: 100 });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Alimento no encontrado.");
    });

    it("responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("POST", "/api/entries", "{no es json");

      expect(res.status).toBe(400);
      expect((res.body as ErrorBody).error).toBe(INVALID_ENTRY);
    });
  });

  describe("POST con alimento libre", () => {
    it("guarda descripción, calorías y macros sin calcular nada", async () => {
      const res = await post({
        freeDescription: "  Pizza casera  ",
        calories: 350,
        protein: 20,
        carbs: 30.5,
        fat: 10,
      });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        freeDescription: "Pizza casera",
        calories: 350,
        protein: 20,
        carbs: 30.5,
        fat: 10,
        foodId: null,
      });
    });

    it("los macros son opcionales", async () => {
      const res = await post({ freeDescription: "Café", calories: 5 });

      expect(res.status).toBe(201);
      expect(res.body.protein).toBeNull();
    });

    it.each([
      ["calorías 0", { calories: 0 }],
      ["calorías negativas", { calories: -10 }],
      ["calorías ausentes", { calories: undefined }],
      ["calorías como texto", { calories: "100" }],
    ])("rechaza: %s", async (_caso, override) => {
      const res = await post({ freeDescription: "Algo", calories: 100, ...override });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Datos de alimento libre inválidos o incompletos.");
    });

    it("rechaza macros negativos", async () => {
      const res = await post({ freeDescription: "Algo", calories: 100, fat: -1 });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Macronutrientes inválidos.");
    });
  });

  describe("POST con varios alimentos", () => {
    it("crea un registro por alimento con sus calorías", async () => {
      const res = await post({
        foods: [
          { foodId: grams.id, quantity: 100 },
          { foodId: unit.id, quantity: 2 },
        ],
      });

      expect(res.status).toBe(201);
      expect(res.body.count).toBe(2);
      expect((await entriesOn()).map((e) => e.calories).sort((a, b) => a - b)).toEqual([140, 200]);
    });

    it.each([
      ["no es una lista", "x"],
      ["lista vacía", []],
      ["más de 20 alimentos", Array.from({ length: 21 }, () => ({ foodId: "x", quantity: 1 }))],
      ["cantidad 0", [{ foodId: "x", quantity: 0 }]],
      ["sin foodId", [{ quantity: 1 }]],
      ["ítem nulo", [null]],
    ])("rechaza: %s", async (_caso, foods) => {
      const res = await post({ foods });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Lista de alimentos inválida.");
    });

    it("acepta 20 alimentos", async () => {
      const res = await post({ foods: Array.from({ length: 20 }, () => ({ foodId: grams.id, quantity: 10 })) });

      expect(res.status).toBe(201);
      expect(res.body.count).toBe(20);
    });

    it("responde 404 si algún alimento no existe y no guarda ninguno", async () => {
      const res = await post({
        foods: [
          { foodId: grams.id, quantity: 100 },
          { foodId: "no-existe", quantity: 1 },
        ],
      });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Alimento no encontrado.");
      expect(await entriesOn()).toEqual([]);
    });
  });

  describe("POST con una comida guardada", () => {
    let normal: MealResponse;

    beforeAll(async () => {
      normal = await createMeal(client, [
        { foodId: grams.id, quantity: 100 },
        { foodId: unit.id, quantity: 1 },
      ]);
    });

    it("crea un registro por cada alimento de la comida", async () => {
      const res = await post({ mealTemplateId: normal.id });

      expect(res.status).toBe(201);
      expect(res.body.count).toBe(2);
      expect((await entriesOn()).map((e) => e.calories).sort((a, b) => a - b)).toEqual([70, 200]);
    });

    it("permite elegir alimentos y ajustar sus cantidades", async () => {
      const res = await post({ mealTemplateId: normal.id, items: [{ itemId: normal.items[0].id, quantity: 50 }] });

      expect(res.status).toBe(201);
      expect(res.body.count).toBe(1);
      expect((await entriesOn()).map((e) => e.calories)).toEqual([100]);
    });

    it.each([
      ["lista de ítems vacía", () => [], "Elige al menos un alimento."],
      ["ítem desconocido", () => [{ itemId: "x", quantity: 1 }], "Cantidades de la comida inválidas."],
      ["ítem repetido", () => [{ itemId: normal.items[0].id, quantity: 1 }, { itemId: normal.items[0].id, quantity: 2 }], "Cantidades de la comida inválidas."],
      ["cantidad 0", () => [{ itemId: normal.items[0].id, quantity: 0 }], "Cantidades de la comida inválidas."],
    ])("rechaza la selección: %s", async (_caso, items, error) => {
      const res = await post({ mealTemplateId: normal.id, items: items() });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(error);
    });

    it("rechaza un id de comida vacío", async () => {
      const res = await post({ mealTemplateId: "" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Comida inválida.");
    });

    it("responde 404 si la comida no existe", async () => {
      const res = await post({ mealTemplateId: "no-existe" });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Comida no encontrada.");
    });

    it("responde 404 con la comida guardada de otro usuario", async () => {
      const theirFood = await createFood(intruder);
      const theirs = await createMeal(intruder, [{ foodId: theirFood.id, quantity: 100 }]);
      const res = await post({ mealTemplateId: theirs.id });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Comida no encontrada.");
    });

    describe("comida porcionable (4 porciones, 300 g de alimento de 200 kcal/100 g = 600 kcal)", () => {
      let portioned: MealResponse;

      beforeAll(async () => {
        portioned = await createMeal(client, [{ foodId: grams.id, quantity: 300 }], {
          servings: 4,
          cookedWeight: 800,
        });
      });

      it("2 porciones aportan la mitad de las calorías y de los macros", async () => {
        const res = await post({ mealTemplateId: portioned.id, portions: 2 });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({
          freeDescription: portioned.name,
          portions: 2,
          quantity: null,
          calories: 300,
          carbs: 75,
          protein: 0,
          fat: 0,
        });
      });

      it("200 g cocidos de 800 g equivalen a 1 porción", async () => {
        const res = await post({ mealTemplateId: portioned.id, cookedGrams: 200 });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ portions: 1, quantity: 200, calories: 150 });
      });

      it.each([
        ["sin porciones", {}],
        ["porciones 0", { portions: 0 }],
        ["porciones fuera de medias porciones", { portions: 1.3 }],
        ["porciones como texto", { portions: "2" }],
      ])("rechaza: %s", async (_caso, extra) => {
        const res = await post({ mealTemplateId: portioned.id, ...extra });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Indica cuántas porciones comiste (de a media porción).");
      });

      it.each([0, -5, 50001, "200"])("rechaza gramos cocidos inválidos (%s)", async (cookedGrams) => {
        const res = await post({ mealTemplateId: portioned.id, cookedGrams });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Indica cuántos gramos cocidos comiste.");
      });

      it("rechaza cargar por gramos una comida sin peso cocido", async () => {
        const noWeight = await createMeal(client, [{ foodId: grams.id, quantity: 300 }], { servings: 4 });
        const res = await post({ mealTemplateId: noWeight.id, cookedGrams: 200 });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Esta comida no tiene peso cocido; agrégalo en Comidas.");
      });
    });

    describe("comida con peso cocido y sin porciones (600 kcal en 800 g)", () => {
      it("200 g cocidos son un cuarto de la receta", async () => {
        const byWeight = await createMeal(client, [{ foodId: grams.id, quantity: 300 }], { cookedWeight: 800 });
        const res = await post({ mealTemplateId: byWeight.id, cookedGrams: 200 });

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ portions: 0.25, quantity: 200, calories: 150 });
      });

      it("exige los gramos cocidos", async () => {
        const byWeight = await createMeal(client, [{ foodId: grams.id, quantity: 300 }], { cookedWeight: 800 });
        const res = await post({ mealTemplateId: byWeight.id });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Indica cuántos gramos cocidos comiste.");
      });
    });
  });

  describe("PATCH /api/entries/[id]", () => {
    const patch = (id: string, body: unknown) => client.patch<EntryResponse & ErrorBody>(`/api/entries/${id}`, body);

    it("alimento: recalcula las calorías con la nueva cantidad", async () => {
      const entry = await post({ foodId: grams.id, quantity: 150 });
      const res = await patch(entry.body.id, { quantity: 50 });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ quantity: 50, calories: 100 });
    });

    it.each([0, -1, "5"])("alimento: rechaza la cantidad %s", async (quantity) => {
      const entry = await post({ foodId: grams.id, quantity: 150 });
      const res = await patch(entry.body.id, { quantity });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Cantidad inválida.");
    });

    it("libre: modifica calorías y descripción", async () => {
      const entry = await post({ freeDescription: "Pizza", calories: 350 });
      const res = await patch(entry.body.id, { calories: 400, freeDescription: "  Pizza grande  " });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ calories: 400, freeDescription: "Pizza grande" });
    });

    it("libre: un cuerpo vacío no cambia nada", async () => {
      const entry = await post({ freeDescription: "Pizza", calories: 350 });
      const res = await patch(entry.body.id, {});

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ calories: 350, freeDescription: "Pizza" });
    });

    it.each([
      ["calorías 0", { calories: 0 }, "Calorías inválidas."],
      ["calorías negativas", { calories: -1 }, "Calorías inválidas."],
      ["descripción vacía", { freeDescription: " " }, "Descripción inválida."],
    ])("libre: rechaza %s", async (_caso, body, error) => {
      const entry = await post({ freeDescription: "Pizza", calories: 350 });
      const res = await patch(entry.body.id, body);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(error);
    });

    describe("comida porcionable (600 kcal, 4 porciones, 800 g cocidos)", () => {
      let portioned: MealResponse;

      beforeAll(async () => {
        portioned = await createMeal(client, [{ foodId: grams.id, quantity: 300 }], {
          servings: 4,
          cookedWeight: 800,
        });
      });

      it("cargada por porciones: reescala calorías y macros", async () => {
        const entry = await post({ mealTemplateId: portioned.id, portions: 2 });
        const res = await patch(entry.body.id, { portions: 3 });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ portions: 3, calories: 450, carbs: 112.5 });
      });

      it("cargada por porciones: rechaza porciones inválidas", async () => {
        const entry = await post({ mealTemplateId: portioned.id, portions: 2 });
        const res = await patch(entry.body.id, { portions: 0.3 });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Porciones inválidas.");
      });

      it("cargada por peso: se edita en gramos y se reescala todo", async () => {
        const entry = await post({ mealTemplateId: portioned.id, cookedGrams: 200 });
        const res = await patch(entry.body.id, { quantity: 400 });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ quantity: 400, portions: 2, calories: 300 });
      });

      it.each([0, 50001, "400"])("cargada por peso: rechaza los gramos %s", async (quantity) => {
        const entry = await post({ mealTemplateId: portioned.id, cookedGrams: 200 });
        const res = await patch(entry.body.id, { quantity });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Gramos inválidos.");
      });
    });

    it("responde 404 si el registro no existe", async () => {
      const res = await patch("no-existe", { quantity: 1 });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Registro no encontrado.");
    });

    it("B recibe 404 al modificar un registro de E y el registro no cambia", async () => {
      const entry = await post({ foodId: grams.id, quantity: 150 });
      const res = await intruder.patch<ErrorBody>(`/api/entries/${entry.body.id}`, { quantity: 1 });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Registro no encontrado.");
      expect((await entriesOn())[0]).toMatchObject({ quantity: 150, calories: 300 });
    });
  });

  describe("DELETE /api/entries/[id]", () => {
    it("borra el registro", async () => {
      const entry = await post({ foodId: grams.id, quantity: 100 });
      const res = await client.delete<{ ok: boolean }>(`/api/entries/${entry.body.id}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      expect(await entriesOn()).toEqual([]);
    });

    it("un segundo DELETE responde 404", async () => {
      const entry = await post({ foodId: grams.id, quantity: 100 });
      await client.delete(`/api/entries/${entry.body.id}`);
      const again = await client.delete<ErrorBody>(`/api/entries/${entry.body.id}`);

      expect(again.status).toBe(404);
      expect(again.body.error).toBe("Registro no encontrado.");
    });

    it("B recibe 404 al borrar un registro de E y el registro sigue existiendo", async () => {
      const entry = await post({ foodId: grams.id, quantity: 100 });
      const res = await intruder.delete<ErrorBody>(`/api/entries/${entry.body.id}`);

      expect(res.status).toBe(404);
      expect((await entriesOn()).map((e) => e.id)).toContain(entry.body.id);
    });
  });
});
