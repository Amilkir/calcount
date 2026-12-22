import { describe, expect, it } from "vitest";
import { suggestPortions, type AutofillOption, type Remaining } from "@/lib/autofill";

type Food = Parameters<typeof suggestPortions>[0][number];

let seq = 0;
const food = (over: Record<string, unknown> = {}) =>
  ({
    id: `f${++seq}`,
    name: `Alimento ${seq}`,
    servingUnit: "GRAMS_100",
    calories: 100,
    protein: null,
    carbs: null,
    fat: null,
    foodType: null,
    ...over,
  }) as unknown as Food;

const left = (calories: number, protein = 0, carbs = 0, fat = 0): Remaining => ({ calories, protein, carbs, fat });

const totalKcal = (option: AutofillOption) => option.items.reduce((s, i) => s + i.calories, 0);

describe("suggestPortions: cuándo no propone nada", () => {
  it("sin alimentos disponibles", () => {
    expect(suggestPortions([], left(500))).toBeNull();
  });

  it("sin calorías por completar (0 o ya te pasaste)", () => {
    expect(suggestPortions([food()], left(0))).toBeNull();
    expect(suggestPortions([food()], left(-120))).toBeNull();
  });
});

describe("suggestPortions: un solo alimento", () => {
  it("por 100 g, completa exactamente: 400 kcal con un alimento de 200 kcal = 200 g", () => {
    const rice = food({ calories: 200 });
    const result = suggestPortions([rice], left(400))!;

    expect(result.exact.items).toHaveLength(1);
    expect(result.exact.items[0]).toMatchObject({ food: rice, quantity: 200, calories: 400 });
    expect(result.exact.totals.calories).toBe(400);
  });

  it("por unidad: 300 kcal con un alimento de 100 kcal = 3 unidades", () => {
    const egg = food({ servingUnit: "UNIT", calories: 100 });
    const result = suggestPortions([egg], left(300))!;

    expect(result.exact.items[0]).toMatchObject({ quantity: 3, calories: 300 });
  });

  it("por unidad que no cierra justo, elige la cantidad más cercana: 240 kcal → 2 unidades (no 3)", () => {
    const egg = food({ servingUnit: "UNIT", calories: 100 });
    expect(suggestPortions([egg], left(240))!.exact.items[0].quantity).toBe(2);
    expect(suggestPortions([egg], left(260))!.exact.items[0].quantity).toBe(3);
  });

  it("respeta los topes por alimento: 350 g y 8 unidades", () => {
    const rice = food({ calories: 100 });
    const egg = food({ servingUnit: "UNIT", calories: 100 });

    expect(suggestPortions([rice], left(5000))!.exact.items[0].quantity).toBe(350);
    expect(suggestPortions([egg], left(5000))!.exact.items[0].quantity).toBe(8);
  });

  it("las calorías chicas dan cantidades chicas: 50 kcal de un alimento de 100 kcal = 50 g", () => {
    expect(suggestPortions([food()], left(50))!.exact.items[0].quantity).toBe(50);
  });

  it("sin macros pendientes no hay segunda opción", () => {
    expect(suggestPortions([food()], left(300))!.macros).toBeNull();
    // Macros ya superados (negativos) tampoco cuentan como pendientes.
    expect(suggestPortions([food()], left(300, -10, -5, -2))!.macros).toBeNull();
  });
});

describe("suggestPortions: opción por macros", () => {
  // 200 kcal por 100 g con P 20, C 10, G 8. Dos porciones (200 g) completan exactamente 400 kcal y los macros.
  const dish = food({ calories: 200, protein: 20, carbs: 10, fat: 8 });

  it("cuando calorías y macros coinciden, ambas opciones proponen lo mismo (200 g)", () => {
    const result = suggestPortions([dish], left(400, 40, 20, 16))!;

    expect(result.exact.items[0].quantity).toBe(200);
    expect(result.macros).not.toBeNull();
    expect(result.macros!.items[0].quantity).toBe(200);
    expect(result.macros!.totals.protein).toBeCloseTo(40, 6);
    expect(result.macros!.totals.carbs).toBeCloseTo(20, 6);
    expect(result.macros!.totals.fat).toBeCloseTo(16, 6);
  });

  it("los totales de cada opción son la suma de sus alimentos", () => {
    const rice = food({ calories: 130, carbs: 28, protein: 3, fat: 0.3 });
    const chicken = food({ calories: 165, protein: 31, carbs: 0, fat: 3.6 });
    const result = suggestPortions([rice, chicken], left(600, 40, 60, 12))!;

    for (const option of [result.exact, result.macros!]) {
      const sum = (k: "calories" | "protein" | "carbs" | "fat") => option.items.reduce((s, i) => s + i[k], 0);
      expect(option.totals.calories).toBeCloseTo(sum("calories"), 6);
      expect(option.totals.protein).toBeCloseTo(sum("protein"), 6);
      expect(option.totals.carbs).toBeCloseTo(sum("carbs"), 6);
      expect(option.totals.fat).toBeCloseTo(sum("fat"), 6);
    }
  });
});

describe("suggestPortions: varios alimentos", () => {
  const rice = food({ calories: 130, carbs: 28, protein: 3, fat: 0.3 });
  const chicken = food({ calories: 165, protein: 31, carbs: 0, fat: 3.6 });
  const egg = food({ servingUnit: "UNIT", calories: 70, protein: 6, carbs: 0.5, fat: 5 });
  const remaining = left(600, 40, 60, 12);

  it("la opción exacta queda a menos de 2 kcal de lo pedido", () => {
    const result = suggestPortions([rice, chicken, egg], remaining)!;
    expect(Math.abs(totalKcal(result.exact) - 600)).toBeLessThan(2);
  });

  it("todas las cantidades son enteras, positivas y dentro de los topes", () => {
    const foods = [rice, chicken, egg];
    const result = suggestPortions(foods, remaining)!;

    for (const option of [result.exact, result.macros!]) {
      expect(option.items.length).toBeGreaterThan(0);
      for (const item of option.items) {
        expect(Number.isInteger(item.quantity)).toBe(true);
        expect(item.quantity).toBeGreaterThan(0);
        expect(item.quantity).toBeLessThanOrEqual(item.food.servingUnit === "UNIT" ? 8 : 350);
        expect(foods).toContain(item.food);
      }
    }
  });

  it("cada alimento aparece una sola vez por opción", () => {
    const result = suggestPortions([rice, chicken, egg], remaining)!;
    for (const option of [result.exact, result.macros!]) {
      const ids = option.items.map((i) => i.food.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("las calorías de cada ítem coinciden con su cantidad", () => {
    const result = suggestPortions([rice, chicken, egg], remaining)!;
    for (const item of result.exact.items) {
      const expected = item.food.servingUnit === "UNIT" ? item.food.calories * item.quantity : (item.food.calories * item.quantity) / 100;
      expect(item.calories).toBeCloseTo(expected, 6);
    }
  });

  it("es determinista y no modifica los datos de entrada", () => {
    const foods = [rice, chicken, egg];
    const snapshot = JSON.stringify({ foods, remaining });

    const first = suggestPortions(foods, remaining);
    const second = suggestPortions(foods, remaining);

    expect(second).toEqual(first);
    expect(JSON.stringify({ foods, remaining })).toBe(snapshot);
  });

  it("con muchas calorías por completar y varios alimentos, no pasa de los topes y se queda corto", () => {
    const result = suggestPortions([rice, chicken], left(10_000))!;
    const maxPossible = 3.5 * 130 + 3.5 * 165; // 350 g de cada uno
    expect(totalKcal(result.exact)).toBeLessThanOrEqual(maxPossible + 1e-6);
  });
});

describe("suggestPortions: precisión", () => {
  const rice = food({ calories: 130, carbs: 28, protein: 3, fat: 0.3 });
  const chicken = food({ calories: 165, protein: 31, carbs: 0, fat: 3.6 });

  // Hasta 1032 kcal alcanzan los topes (350 g de cada uno). El paso más fino son 1,3 kcal (1 g de arroz): el ajuste final deja la diferencia en media paso o menos.
  it.each([333, 777, 900, 1000])("la opción exacta de %i kcal queda a 1 kcal o menos", (kcal) => {
    const result = suggestPortions([rice, chicken], left(kcal, 30, 80, 10))!;
    expect(Math.abs(totalKcal(result.exact) - kcal)).toBeLessThanOrEqual(1);
  });

  it("los macros ya superados cuentan como 0: dan la misma propuesta que con 0 pendiente", () => {
    const foods = [rice, chicken];
    expect(suggestPortions(foods, left(500, -50, 40, 10))).toEqual(suggestPortions(foods, left(500, 0, 40, 10)));
  });

  // Alimentos "puros" por 100 g: proteína (400 kcal, 100 g de P), carbohidrato (400 kcal, 100 g de C) y grasa (900 kcal, 100 g de G).
  const pure = [
    food({ calories: 400, protein: 100, carbs: 0, fat: 0 }),
    food({ calories: 400, protein: 0, carbs: 100, fat: 0 }),
    food({ calories: 900, protein: 0, carbs: 0, fat: 100 }),
  ];

  it("la opción por macros llega a los gramos pedidos (±2 g): 40 g de P, 100 g de C y 20 g de G", () => {
    const result = suggestPortions(pure, left(1000, 40, 100, 20))!;
    expect(result.macros!.totals.protein).toBeCloseTo(40, 0);
    expect(Math.abs(result.macros!.totals.protein - 40)).toBeLessThanOrEqual(2);
    expect(Math.abs(result.macros!.totals.carbs - 100)).toBeLessThanOrEqual(2);
    expect(Math.abs(result.macros!.totals.fat - 20)).toBeLessThanOrEqual(2);
  });

  it("reparte las calorías en la proporción de macros que quedan: 50 g de G y 137,5 g de C para 1000 kcal", () => {
    // 50 g de grasa = 450 kcal y 137,5 g de carbohidrato = 550 kcal.
    const result = suggestPortions([pure[1], pure[2]], left(1000, 0, 137.5, 50))!;
    const quantity = (f: Food) => result.exact.items.find((i) => i.food === f)?.quantity ?? 0;

    expect(Math.abs(quantity(pure[2]) - 50)).toBeLessThanOrEqual(1);
    expect(Math.abs(quantity(pure[1]) - 137.5)).toBeLessThanOrEqual(1.5);
  });

  it("no incluye alimentos que no hacen falta (cantidad 0 no aparece)", () => {
    // Solo falta proteína: el alimento de carbohidratos no se propone.
    const result = suggestPortions([pure[0], pure[1]], left(400, 100, 0, 0))!;
    expect(result.exact.items.map((i) => i.food)).toEqual([pure[0]]);
    expect(result.exact.items[0].quantity).toBe(100);
  });

  it("con alimentos por unidad usa la combinación entera que cierra: 340 kcal = 2 huevos (70) + 2 yogures (100)", () => {
    const egg = food({ servingUnit: "UNIT", calories: 70 });
    const yogurt = food({ servingUnit: "UNIT", calories: 100 });
    const result = suggestPortions([egg, yogurt], left(340))!;

    expect(result.exact.items.map((i) => [i.food, i.quantity])).toEqual([
      [egg, 2],
      [yogurt, 2],
    ]);
  });
});
