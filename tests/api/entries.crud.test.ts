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

const EXPECTED = {
  status: { ok: 200, created: 201, badRequest: 400, notFound: 404 },
  messages: {
    invalidEntry: "Datos de registro inválidos o incompletos.",
    foodNotFound: "Alimento no encontrado.",
    freeInvalid: "Datos de alimento libre inválidos o incompletos.",
    negativeMacros: "Macronutrientes inválidos.",
    foodListInvalid: "Lista de alimentos inválida.",
    chooseOneFood: "Elige al menos un alimento.",
    mealQuantitiesInvalid: "Cantidades de la comida inválidas.",
    mealInvalid: "Comida inválida.",
    mealNotFound: "Comida no encontrada.",
    portionsRequired: "Indica cuántas porciones comiste (de a media porción).",
    cookedGramsRequired: "Indica cuántos gramos cocidos comiste.",
    noCookedWeight: "Esta comida no tiene peso cocido; agrégalo en Comidas.",
    quantityInvalid: "Cantidad inválida.",
    caloriesInvalid: "Calorías inválidas.",
    descriptionInvalid: "Descripción inválida.",
    portionsInvalid: "Porciones inválidas.",
    gramsInvalid: "Gramos inválidos.",
    entryNotFound: "Registro no encontrado.",
  },
  // Alimentos de prueba: grams = 200 kcal por 100 g, unit = 70 kcal por unidad (sin macros).
  foods: {
    grams: { calories: 200, servingUnit: "GRAMS_100", foodType: "CARBOHIDRATOS" },
    unit: { calories: 70, servingUnit: "UNIT", foodType: "PROTEINAS" },
    globalId: "global-arroz-cocido",
    missingId: "no-existe",
    placeholderId: "x",
  },
  slots: { default: "LUNCH", all: ["BREAKFAST", "LUNCH", "DINNER", "SNACK", "EXTRA"], unknown: "BRUNCH" },
  single: {
    // 150 g × 200 kcal/100 g = 300 kcal; 3 u × 70 = 210 kcal; 200 g de arroz global = 260 kcal.
    gramsQuantity: 150,
    gramsCalories: 300,
    unitQuantity: 3,
    unitCalories: 210,
    globalQuantity: 200,
    globalCalories: 260,
    quantity100: 100,
    quantityText: "5",
    negativeQuantity: -5,
  },
  free: {
    rawDescription: "  Pizza casera  ",
    description: "Pizza casera",
    calories: 350,
    protein: 20,
    carbs: 30.5,
    fat: 10,
    coffee: { description: "Café", calories: 5 },
    placeholder: "Algo",
    caloriesAsText: "100",
    negativeCalories: -10,
    negativeFat: -1,
  },
  multi: {
    // 100 g → 200 kcal; 2 u × 70 = 140 kcal.
    sortedCalories: [140, 200],
    maxItems: 20,
    overLimitItems: 21,
    itemQuantity: 10,
  },
  meals: {
    // Comida normal: 100 g (200 kcal) + 1 u (70 kcal).
    normalCalories: [70, 200],
    adjustedQuantity: 50,
    adjustedCalories: [100],
    // Porcionable: 300 g de alimento de 200 kcal/100 g = 600 kcal, 4 porciones, 800 g cocidos.
    ingredientGrams: 300,
    servings: 4,
    cookedWeight: 800,
    twoPortions: { portions: 2, calories: 300, carbs: 75, protein: 0, fat: 0 },
    // 200 g cocidos de 800 g = 1 porción de 4 → 150 kcal.
    byCookedGrams: { cookedGrams: 200, portions: 1, calories: 150 },
    // Sin porciones: 200 g de 800 g = un cuarto de la receta.
    byWeightOnly: { portions: 0.25, quantity: 200, calories: 150 },
    invalidCookedGrams: [0, -5, 50001, "200"],
    unknownItemId: "x",
    emptyId: "",
  },
  patch: {
    newQuantity: 50,
    newCalories: 100,
    freeBefore: { description: "Pizza", calories: 350 },
    freeAfter: { rawDescription: "  Pizza grande  ", description: "Pizza grande", calories: 400 },
    invalidQuantities: [0, -1, "5"],
    // 2 porciones → 3 porciones de 600 kcal / 4 = 450 kcal; carbs 75 / 2 × 3 = 112.5.
    portions3: { portions: 3, calories: 450, carbs: 112.5 },
    badPortions: 0.3,
    // 200 g → 400 g cocidos de 800 g = 2 porciones = 300 kcal.
    cookedGrams400: { quantity: 400, portions: 2, calories: 300 },
    invalidGrams: [0, 50001, "400"],
    intruderQuantity: 1,
  },
  malformedJson: "{no es json",
} as const;

const { status, messages, foods: foodData, slots, single, free, multi, meals, patch: patchData } = EXPECTED;
const today = utcDateKey(0);

describe("ENTRY · registros de comida (crear, modificar y borrar)", () => {
  let client: ApiClient;
  let intruder: ApiClient;
  let profile: ProfileResponse;
  let grams: FoodResponse;
  let unit: FoodResponse;

  beforeAll(async () => {
    client = clientFor("E");
    intruder = clientFor("B");
    profile = await ensureProfile(client);
    grams = await createFood(client, { ...foodData.grams });
    unit = await createFood(client, { ...foodData.unit });
  });

  const entriesOn = async (date = today) =>
    (await client.get<EntryResponse[]>(`/api/entries?profileId=${profile.id}&date=${date}`)).body;

  afterEach(async () => {
    for (const entry of await entriesOn()) await client.delete(`/api/entries/${entry.id}`);
  });

  const post = (body: Record<string, unknown>) =>
    client.post<EntryResponse & ErrorBody & { count: number }>("/api/entries", {
      profileId: profile.id,
      mealSlot: slots.default,
      date: today,
      ...body,
    });

  describe("ENTRY · POST con un alimento", () => {
    it("ENTRY-01 [Regla de negocio] calcula las calorías por 100 g", async () => {
      const res = await post({ foodId: grams.id, quantity: single.gramsQuantity });

      expect(res.status).toBe(status.created);
      expect(res.body.calories).toBe(single.gramsCalories);
      expect(res.body.quantity).toBe(single.gramsQuantity);
      expect(res.body.food?.id).toBe(grams.id);
      expect(res.body.mealSlot).toBe(slots.default);
    });

    it("ENTRY-02 [Regla de negocio] calcula las calorías por unidad", async () => {
      const res = await post({ foodId: unit.id, quantity: single.unitQuantity });

      expect(res.status).toBe(status.created);
      expect(res.body.calories).toBe(single.unitCalories);
    });

    it("ENTRY-03 [Contrato] acepta un alimento del catálogo global", async () => {
      const res = await post({ foodId: foodData.globalId, quantity: single.globalQuantity });

      expect(res.status).toBe(status.created);
      expect(res.body.calories).toBe(single.globalCalories);
    });

    it.each(slots.all)("ENTRY-04 [Contrato] acepta el momento %s", async (mealSlot) => {
      const res = await post({ foodId: grams.id, quantity: single.quantity100, mealSlot });

      expect(res.status).toBe(status.created);
      expect(res.body.mealSlot).toBe(mealSlot);
    });

    it("ENTRY-05 [Contrato] el registro aparece al consultar el día y se devuelven en orden de creación", async () => {
      const first = await post({ foodId: grams.id, quantity: single.quantity100 });
      const second = await post({ foodId: unit.id, quantity: 1 });

      const list = await entriesOn();
      expect(list.map((e) => e.id)).toEqual([first.body.id, second.body.id]);
    });

    const invalid: { caso: string; override: Record<string, unknown>; status: number; error: string }[] = [
      { caso: "sin profileId", override: { profileId: undefined, foodId: foodData.placeholderId, quantity: 1 }, status: status.badRequest, error: messages.invalidEntry },
      { caso: "momento de comida desconocido", override: { mealSlot: slots.unknown, foodId: foodData.placeholderId, quantity: 1 }, status: status.badRequest, error: messages.invalidEntry },
      { caso: "momento de comida ausente", override: { mealSlot: undefined, foodId: foodData.placeholderId, quantity: 1 }, status: status.badRequest, error: messages.invalidEntry },
      { caso: "sin alimento ni descripción", override: { quantity: 1 }, status: status.badRequest, error: messages.invalidEntry },
      { caso: "cantidad 0", override: { foodId: foodData.placeholderId, quantity: 0 }, status: status.badRequest, error: messages.invalidEntry },
      { caso: "cantidad negativa", override: { foodId: foodData.placeholderId, quantity: single.negativeQuantity }, status: status.badRequest, error: messages.invalidEntry },
      { caso: "cantidad como texto", override: { foodId: foodData.placeholderId, quantity: single.quantityText }, status: status.badRequest, error: messages.invalidEntry },
      { caso: "descripción en blanco sin alimento", override: { freeDescription: "   ", calories: 100 }, status: status.badRequest, error: messages.invalidEntry },
      { caso: "alimento inexistente", override: { foodId: foodData.missingId, quantity: 1 }, status: status.notFound, error: messages.foodNotFound },
    ];

    it.each(invalid)("ENTRY-06 [Validación] rechaza: $caso", async ({ override, status: expectedStatus, error }) => {
      const res = await post(override);

      expect(res.status).toBe(expectedStatus);
      expect(res.body.error).toBe(error);
      expect(await entriesOn()).toEqual([]);
    });

    it("ENTRY-07 [Autorización] rechaza un alimento propio de otro usuario (404)", async () => {
      const theirs = await createFood(intruder);
      const res = await post({ foodId: theirs.id, quantity: single.quantity100 });

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.foodNotFound);
    });

    it("ENTRY-08 [Borde] responde 400 ante un JSON mal formado", async () => {
      const res = await client.raw("POST", "/api/entries", EXPECTED.malformedJson);

      expect(res.status).toBe(status.badRequest);
      expect((res.body as ErrorBody).error).toBe(messages.invalidEntry);
    });
  });

  describe("ENTRY · POST con alimento libre", () => {
    it("ENTRY-09 [Contrato] guarda descripción, calorías y macros sin calcular nada", async () => {
      const res = await post({
        freeDescription: free.rawDescription,
        calories: free.calories,
        protein: free.protein,
        carbs: free.carbs,
        fat: free.fat,
      });

      expect(res.status).toBe(status.created);
      expect(res.body).toMatchObject({
        freeDescription: free.description,
        calories: free.calories,
        protein: free.protein,
        carbs: free.carbs,
        fat: free.fat,
        foodId: null,
      });
    });

    it("ENTRY-10 [Borde] los macros son opcionales", async () => {
      const res = await post({ freeDescription: free.coffee.description, calories: free.coffee.calories });

      expect(res.status).toBe(status.created);
      expect(res.body.protein).toBeNull();
    });

    it.each([
      ["calorías 0", { calories: 0 }],
      ["calorías negativas", { calories: free.negativeCalories }],
      ["calorías ausentes", { calories: undefined }],
      ["calorías como texto", { calories: free.caloriesAsText }],
    ])("ENTRY-11 [Validación] rechaza: %s", async (_caso, override) => {
      const res = await post({ freeDescription: free.placeholder, ...override });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.freeInvalid);
    });

    it("ENTRY-12 [Validación] rechaza macros negativos", async () => {
      const res = await post({ freeDescription: free.placeholder, calories: 100, fat: free.negativeFat });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.negativeMacros);
    });
  });

  describe("ENTRY · POST con varios alimentos", () => {
    it("ENTRY-13 [Regla de negocio] crea un registro por alimento con sus calorías", async () => {
      const res = await post({
        foods: [
          { foodId: grams.id, quantity: single.quantity100 },
          { foodId: unit.id, quantity: 2 },
        ],
      });

      expect(res.status).toBe(status.created);
      expect(res.body.count).toBe(2);
      expect((await entriesOn()).map((e) => e.calories).sort((a, b) => a - b)).toEqual(multi.sortedCalories);
    });

    it.each([
      ["no es una lista", "x"],
      ["lista vacía", []],
      ["más de 20 alimentos", Array.from({ length: multi.overLimitItems }, () => ({ foodId: foodData.placeholderId, quantity: 1 }))],
      ["cantidad 0", [{ foodId: foodData.placeholderId, quantity: 0 }]],
      ["sin foodId", [{ quantity: 1 }]],
      ["ítem nulo", [null]],
    ])("ENTRY-14 [Validación] rechaza: %s", async (_caso, foods) => {
      const res = await post({ foods });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.foodListInvalid);
    });

    it("ENTRY-15 [Borde] acepta 20 alimentos", async () => {
      const res = await post({
        foods: Array.from({ length: multi.maxItems }, () => ({ foodId: grams.id, quantity: multi.itemQuantity })),
      });

      expect(res.status).toBe(status.created);
      expect(res.body.count).toBe(multi.maxItems);
    });

    it("ENTRY-16 [Efecto lateral] responde 404 si algún alimento no existe y no guarda ninguno", async () => {
      const res = await post({
        foods: [
          { foodId: grams.id, quantity: single.quantity100 },
          { foodId: foodData.missingId, quantity: 1 },
        ],
      });

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.foodNotFound);
      expect(await entriesOn()).toEqual([]);
    });
  });

  describe("ENTRY · POST con una comida guardada", () => {
    let normal: MealResponse;

    beforeAll(async () => {
      normal = await createMeal(client, [
        { foodId: grams.id, quantity: single.quantity100 },
        { foodId: unit.id, quantity: 1 },
      ]);
    });

    it("ENTRY-17 [Regla de negocio] crea un registro por cada alimento de la comida", async () => {
      const res = await post({ mealTemplateId: normal.id });

      expect(res.status).toBe(status.created);
      expect(res.body.count).toBe(2);
      expect((await entriesOn()).map((e) => e.calories).sort((a, b) => a - b)).toEqual(meals.normalCalories);
    });

    it("ENTRY-18 [Regla de negocio] permite elegir alimentos y ajustar sus cantidades", async () => {
      const res = await post({
        mealTemplateId: normal.id,
        items: [{ itemId: normal.items[0].id, quantity: meals.adjustedQuantity }],
      });

      expect(res.status).toBe(status.created);
      expect(res.body.count).toBe(1);
      expect((await entriesOn()).map((e) => e.calories)).toEqual(meals.adjustedCalories);
    });

    it.each([
      ["lista de ítems vacía", () => [], messages.chooseOneFood],
      ["ítem desconocido", () => [{ itemId: meals.unknownItemId, quantity: 1 }], messages.mealQuantitiesInvalid],
      ["ítem repetido", () => [{ itemId: normal.items[0].id, quantity: 1 }, { itemId: normal.items[0].id, quantity: 2 }], messages.mealQuantitiesInvalid],
      ["cantidad 0", () => [{ itemId: normal.items[0].id, quantity: 0 }], messages.mealQuantitiesInvalid],
    ])("ENTRY-19 [Validación] rechaza la selección: %s", async (_caso, items, error) => {
      const res = await post({ mealTemplateId: normal.id, items: items() });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(error);
    });

    it("ENTRY-20 [Validación] rechaza un id de comida vacío", async () => {
      const res = await post({ mealTemplateId: meals.emptyId });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.mealInvalid);
    });

    it("ENTRY-21 [Validación] responde 404 si la comida no existe", async () => {
      const res = await post({ mealTemplateId: foodData.missingId });

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.mealNotFound);
    });

    it("ENTRY-22 [Autorización] responde 404 con la comida guardada de otro usuario", async () => {
      const theirFood = await createFood(intruder);
      const theirs = await createMeal(intruder, [{ foodId: theirFood.id, quantity: single.quantity100 }]);
      const res = await post({ mealTemplateId: theirs.id });

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.mealNotFound);
    });

    describe("ENTRY · comida porcionable (4 porciones, 300 g de alimento de 200 kcal/100 g = 600 kcal)", () => {
      let portioned: MealResponse;

      beforeAll(async () => {
        portioned = await createMeal(client, [{ foodId: grams.id, quantity: meals.ingredientGrams }], {
          servings: meals.servings,
          cookedWeight: meals.cookedWeight,
        });
      });

      it("ENTRY-23 [Regla de negocio] 2 porciones aportan la mitad de las calorías y de los macros", async () => {
        const res = await post({ mealTemplateId: portioned.id, portions: meals.twoPortions.portions });

        expect(res.status).toBe(status.created);
        expect(res.body).toMatchObject({
          freeDescription: portioned.name,
          portions: meals.twoPortions.portions,
          quantity: null,
          calories: meals.twoPortions.calories,
          carbs: meals.twoPortions.carbs,
          protein: meals.twoPortions.protein,
          fat: meals.twoPortions.fat,
        });
      });

      it("ENTRY-24 [Regla de negocio] 200 g cocidos de 800 g equivalen a 1 porción", async () => {
        const res = await post({ mealTemplateId: portioned.id, cookedGrams: meals.byCookedGrams.cookedGrams });

        expect(res.status).toBe(status.created);
        expect(res.body).toMatchObject({
          portions: meals.byCookedGrams.portions,
          quantity: meals.byCookedGrams.cookedGrams,
          calories: meals.byCookedGrams.calories,
        });
      });

      it.each([
        ["sin porciones", {}],
        ["porciones 0", { portions: 0 }],
        ["porciones fuera de medias porciones", { portions: 1.3 }],
        ["porciones como texto", { portions: "2" }],
      ])("ENTRY-25 [Validación] rechaza: %s", async (_caso, extra) => {
        const res = await post({ mealTemplateId: portioned.id, ...extra });

        expect(res.status).toBe(status.badRequest);
        expect(res.body.error).toBe(messages.portionsRequired);
      });

      it.each(meals.invalidCookedGrams)("ENTRY-26 [Validación] rechaza gramos cocidos inválidos (%s)", async (cookedGrams) => {
        const res = await post({ mealTemplateId: portioned.id, cookedGrams });

        expect(res.status).toBe(status.badRequest);
        expect(res.body.error).toBe(messages.cookedGramsRequired);
      });

      it("ENTRY-27 [Validación] rechaza cargar por gramos una comida sin peso cocido", async () => {
        const noWeight = await createMeal(client, [{ foodId: grams.id, quantity: meals.ingredientGrams }], {
          servings: meals.servings,
        });
        const res = await post({ mealTemplateId: noWeight.id, cookedGrams: meals.byCookedGrams.cookedGrams });

        expect(res.status).toBe(status.badRequest);
        expect(res.body.error).toBe(messages.noCookedWeight);
      });
    });

    describe("ENTRY · comida con peso cocido y sin porciones (600 kcal en 800 g)", () => {
      it("ENTRY-28 [Regla de negocio] 200 g cocidos son un cuarto de la receta", async () => {
        const byWeight = await createMeal(client, [{ foodId: grams.id, quantity: meals.ingredientGrams }], {
          cookedWeight: meals.cookedWeight,
        });
        const res = await post({ mealTemplateId: byWeight.id, cookedGrams: meals.byWeightOnly.quantity });

        expect(res.status).toBe(status.created);
        expect(res.body).toMatchObject({
          portions: meals.byWeightOnly.portions,
          quantity: meals.byWeightOnly.quantity,
          calories: meals.byWeightOnly.calories,
        });
      });

      it("ENTRY-29 [Validación] exige los gramos cocidos", async () => {
        const byWeight = await createMeal(client, [{ foodId: grams.id, quantity: meals.ingredientGrams }], {
          cookedWeight: meals.cookedWeight,
        });
        const res = await post({ mealTemplateId: byWeight.id });

        expect(res.status).toBe(status.badRequest);
        expect(res.body.error).toBe(messages.cookedGramsRequired);
      });
    });
  });

  describe("ENTRY · PATCH /api/entries/[id]", () => {
    const patch = (id: string, body: unknown) => client.patch<EntryResponse & ErrorBody>(`/api/entries/${id}`, body);

    it("ENTRY-30 [Regla de negocio] alimento: recalcula las calorías con la nueva cantidad", async () => {
      const entry = await post({ foodId: grams.id, quantity: single.gramsQuantity });
      const res = await patch(entry.body.id, { quantity: patchData.newQuantity });

      expect(res.status).toBe(status.ok);
      expect(res.body).toMatchObject({ quantity: patchData.newQuantity, calories: patchData.newCalories });
    });

    it.each(patchData.invalidQuantities)("ENTRY-31 [Validación] alimento: rechaza la cantidad %s", async (quantity) => {
      const entry = await post({ foodId: grams.id, quantity: single.gramsQuantity });
      const res = await patch(entry.body.id, { quantity });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.quantityInvalid);
    });

    it("ENTRY-32 [Contrato] libre: modifica calorías y descripción", async () => {
      const entry = await post({ freeDescription: patchData.freeBefore.description, calories: patchData.freeBefore.calories });
      const res = await patch(entry.body.id, {
        calories: patchData.freeAfter.calories,
        freeDescription: patchData.freeAfter.rawDescription,
      });

      expect(res.status).toBe(status.ok);
      expect(res.body).toMatchObject({
        calories: patchData.freeAfter.calories,
        freeDescription: patchData.freeAfter.description,
      });
    });

    it("ENTRY-33 [Borde] libre: un cuerpo vacío no cambia nada", async () => {
      const entry = await post({ freeDescription: patchData.freeBefore.description, calories: patchData.freeBefore.calories });
      const res = await patch(entry.body.id, {});

      expect(res.status).toBe(status.ok);
      expect(res.body).toMatchObject({
        calories: patchData.freeBefore.calories,
        freeDescription: patchData.freeBefore.description,
      });
    });

    it.each([
      ["calorías 0", { calories: 0 }, messages.caloriesInvalid],
      ["calorías negativas", { calories: -1 }, messages.caloriesInvalid],
      ["descripción vacía", { freeDescription: " " }, messages.descriptionInvalid],
    ])("ENTRY-34 [Validación] libre: rechaza %s", async (_caso, body, error) => {
      const entry = await post({ freeDescription: patchData.freeBefore.description, calories: patchData.freeBefore.calories });
      const res = await patch(entry.body.id, body);

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(error);
    });

    describe("ENTRY · comida porcionable (600 kcal, 4 porciones, 800 g cocidos)", () => {
      let portioned: MealResponse;

      beforeAll(async () => {
        portioned = await createMeal(client, [{ foodId: grams.id, quantity: meals.ingredientGrams }], {
          servings: meals.servings,
          cookedWeight: meals.cookedWeight,
        });
      });

      it("ENTRY-35 [Regla de negocio] cargada por porciones: reescala calorías y macros", async () => {
        const entry = await post({ mealTemplateId: portioned.id, portions: meals.twoPortions.portions });
        const res = await patch(entry.body.id, { portions: patchData.portions3.portions });

        expect(res.status).toBe(status.ok);
        expect(res.body).toMatchObject({
          portions: patchData.portions3.portions,
          calories: patchData.portions3.calories,
          carbs: patchData.portions3.carbs,
        });
      });

      it("ENTRY-36 [Validación] cargada por porciones: rechaza porciones inválidas", async () => {
        const entry = await post({ mealTemplateId: portioned.id, portions: meals.twoPortions.portions });
        const res = await patch(entry.body.id, { portions: patchData.badPortions });

        expect(res.status).toBe(status.badRequest);
        expect(res.body.error).toBe(messages.portionsInvalid);
      });

      it("ENTRY-37 [Regla de negocio] cargada por peso: se edita en gramos y se reescala todo", async () => {
        const entry = await post({ mealTemplateId: portioned.id, cookedGrams: meals.byCookedGrams.cookedGrams });
        const res = await patch(entry.body.id, { quantity: patchData.cookedGrams400.quantity });

        expect(res.status).toBe(status.ok);
        expect(res.body).toMatchObject({
          quantity: patchData.cookedGrams400.quantity,
          portions: patchData.cookedGrams400.portions,
          calories: patchData.cookedGrams400.calories,
        });
      });

      it.each(patchData.invalidGrams)("ENTRY-38 [Validación] cargada por peso: rechaza los gramos %s", async (quantity) => {
        const entry = await post({ mealTemplateId: portioned.id, cookedGrams: meals.byCookedGrams.cookedGrams });
        const res = await patch(entry.body.id, { quantity });

        expect(res.status).toBe(status.badRequest);
        expect(res.body.error).toBe(messages.gramsInvalid);
      });
    });

    it("ENTRY-39 [Borde] responde 404 si el registro no existe", async () => {
      const res = await patch(foodData.missingId, { quantity: 1 });

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.entryNotFound);
    });

    it("ENTRY-40 [Autorización] B recibe 404 al modificar un registro de E y el registro no cambia", async () => {
      const entry = await post({ foodId: grams.id, quantity: single.gramsQuantity });
      const res = await intruder.patch<ErrorBody>(`/api/entries/${entry.body.id}`, { quantity: patchData.intruderQuantity });

      expect(res.status).toBe(status.notFound);
      expect(res.body.error).toBe(messages.entryNotFound);
      expect((await entriesOn())[0]).toMatchObject({ quantity: single.gramsQuantity, calories: single.gramsCalories });
    });
  });

  describe("ENTRY · DELETE /api/entries/[id]", () => {
    it("ENTRY-41 [Contrato] borra el registro", async () => {
      const entry = await post({ foodId: grams.id, quantity: single.quantity100 });
      const res = await client.delete<{ ok: boolean }>(`/api/entries/${entry.body.id}`);

      expect(res.status).toBe(status.ok);
      expect(res.body).toEqual({ ok: true });
      expect(await entriesOn()).toEqual([]);
    });

    it("ENTRY-42 [Borde] un segundo DELETE responde 404", async () => {
      const entry = await post({ foodId: grams.id, quantity: single.quantity100 });
      await client.delete(`/api/entries/${entry.body.id}`);
      const again = await client.delete<ErrorBody>(`/api/entries/${entry.body.id}`);

      expect(again.status).toBe(status.notFound);
      expect(again.body.error).toBe(messages.entryNotFound);
    });

    it("ENTRY-43 [Autorización] B recibe 404 al borrar un registro de E y el registro sigue existiendo", async () => {
      const entry = await post({ foodId: grams.id, quantity: single.quantity100 });
      const res = await intruder.delete<ErrorBody>(`/api/entries/${entry.body.id}`);

      expect(res.status).toBe(status.notFound);
      expect((await entriesOn()).map((e) => e.id)).toContain(entry.body.id);
    });
  });
});
