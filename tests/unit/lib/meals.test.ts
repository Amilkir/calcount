import { describe, expect, it } from "vitest";
import {
  MAX_COOKED_WEIGHT,
  MAX_MEAL_ITEMS,
  entryCalories,
  formatGrams,
  formatPortions,
  formatQuantity,
  gramsPerServing,
  gramsToPortions,
  isValidCookedGrams,
  isValidPortion,
  kcalPer100Cooked,
  parseMealTemplateInput,
  portionTotals,
  templateCalories,
  templateTotals,
} from "@/lib/meals";

type FoodLike = Parameters<typeof templateTotals>[0][number]["food"];

const food = (over: Record<string, unknown> = {}) =>
  ({
    id: "f",
    name: "Alimento",
    servingUnit: "GRAMS_100",
    calories: 100,
    protein: null,
    carbs: null,
    fat: null,
    foodType: null,
    ...over,
  }) as unknown as FoodLike;

describe("isValidPortion (de a media porción)", () => {
  it.each([0.5, 1, 1.5, 2, 10, 99.5])("acepta %s", (n) => expect(isValidPortion(n)).toBe(true));
  it.each([0, -1, -0.5, 0.3, 1.25, 1.75, NaN, Infinity, "1", null, undefined])("rechaza %s", (v) =>
    expect(isValidPortion(v)).toBe(false)
  );
});

describe("isValidCookedGrams", () => {
  it.each([1, 0.5, 250, MAX_COOKED_WEIGHT])("acepta %s", (n) => expect(isValidCookedGrams(n)).toBe(true));
  it.each([0, -1, MAX_COOKED_WEIGHT + 1, NaN, Infinity, "100", null])("rechaza %s", (v) =>
    expect(isValidCookedGrams(v)).toBe(false)
  );
});

describe("gramos y porciones de una comida cocida", () => {
  it("gramsPerServing: 600 g en 4 porciones = 150 g por porción", () => {
    expect(gramsPerServing({ servings: 4, cookedWeight: 600 })).toBe(150);
  });

  it("gramsPerServing es null si falta cualquiera de los dos datos", () => {
    expect(gramsPerServing({ servings: null, cookedWeight: 600 })).toBeNull();
    expect(gramsPerServing({ servings: 4, cookedWeight: null })).toBeNull();
  });

  it("gramsToPortions: 150 g de 600 g en 4 porciones = 1 porción; 300 g = 2", () => {
    const meal = { servings: 4, cookedWeight: 600 };
    expect(gramsToPortions(meal, 150)).toBe(1);
    expect(gramsToPortions(meal, 300)).toBe(2);
    expect(gramsToPortions(meal, 600)).toBe(4);
  });

  it("gramsToPortions sin porciones cuenta la receta entera como 1", () => {
    expect(gramsToPortions({ servings: null, cookedWeight: 500 }, 125)).toBe(0.25);
    expect(gramsToPortions({ servings: null, cookedWeight: 500 }, 500)).toBe(1);
  });

  it("kcalPer100Cooked: 600 kcal en 400 g = 150 kcal por 100 g", () => {
    expect(kcalPer100Cooked(600, 400)).toBe(150);
    expect(kcalPer100Cooked(300, 100)).toBe(300);
  });
});

describe("formatos", () => {
  it("formatGrams redondea y separa miles a la española", () => {
    expect(formatGrams(150)).toBe("150 g");
    expect(formatGrams(149.6)).toBe("150 g");
    expect(formatGrams(12000)).toBe("12.000 g");
  });

  it("formatPortions: singular solo para exactamente 1", () => {
    expect(formatPortions(1)).toBe("1 porción");
    expect(formatPortions(2)).toBe("2 porciones");
    expect(formatPortions(0.5)).toBe("0,5 porciones");
    expect(formatPortions(1.5)).toBe("1,5 porciones");
    expect(formatPortions(2.25)).toBe("2,3 porciones");
  });

  it("formatQuantity usa g o u según la unidad", () => {
    expect(formatQuantity({ servingUnit: "GRAMS_100" }, 200)).toBe("200 g");
    expect(formatQuantity({ servingUnit: "UNIT" }, 3)).toBe("3 u");
  });
});

describe("entryCalories", () => {
  it("por 100 g: 130 kcal × 200 g = 260; 50 g = 65", () => {
    expect(entryCalories({ servingUnit: "GRAMS_100", calories: 130 }, 200)).toBe(260);
    expect(entryCalories({ servingUnit: "GRAMS_100", calories: 130 }, 50)).toBe(65);
  });

  it("por unidad: 70 kcal × 3 = 210", () => {
    expect(entryCalories({ servingUnit: "UNIT", calories: 70 }, 3)).toBe(210);
  });

  it("cantidad 0 = 0 kcal", () => {
    expect(entryCalories({ servingUnit: "GRAMS_100", calories: 130 }, 0)).toBe(0);
    expect(entryCalories({ servingUnit: "UNIT", calories: 70 }, 0)).toBe(0);
  });
});

describe("templateCalories", () => {
  it("suma los alimentos: 200 g de 130 kcal + 3 unidades de 70 = 470", () => {
    const template = {
      items: [
        { food: food({ calories: 130 }), quantity: 200 },
        { food: food({ calories: 70, servingUnit: "UNIT" }), quantity: 3 },
      ],
    } as unknown as Parameters<typeof templateCalories>[0];
    expect(templateCalories(template)).toBe(470);
  });

  it("una comida sin alimentos suma 0", () => {
    expect(templateCalories({ items: [] } as unknown as Parameters<typeof templateCalories>[0])).toBe(0);
  });
});

describe("templateTotals (calorías y macros de la receta)", () => {
  it("con macros reales: 200 g de 130 kcal, P 3, C 28, G 0,3 → ×2", () => {
    const t = templateTotals([{ food: food({ calories: 130, protein: 3, carbs: 28, fat: 0.3 }), quantity: 200 }]);
    expect(t.calories).toBe(260);
    expect(t.protein).toBe(6);
    expect(t.carbs).toBe(56);
    expect(t.fat).toBeCloseTo(0.6, 10);
  });

  it("sin macros, los estima por tipo: 150 g de 200 kcal de carbohidratos → 300 kcal y 75 g de carbohidratos", () => {
    const t = templateTotals([{ food: food({ calories: 200, foodType: "CARBOHIDRATOS" }), quantity: 150 }]);
    expect(t).toEqual({ calories: 300, protein: 0, carbs: 75, fat: 0 });
  });

  it("proteínas se estiman a 4 kcal/g y grasas a 9 kcal/g", () => {
    const protein = templateTotals([{ food: food({ calories: 200, foodType: "PROTEINAS" }), quantity: 100 }]);
    const fat = templateTotals([{ food: food({ calories: 180, foodType: "GRASAS" }), quantity: 100 }]);
    expect(protein.protein).toBe(50);
    expect(fat.fat).toBe(20);
  });

  it("por unidad: 3 unidades de 70 kcal, P 6, C 0,5, G 5 → 210 kcal, 18 g, 1,5 g, 15 g", () => {
    const t = templateTotals([
      { food: food({ calories: 70, servingUnit: "UNIT", protein: 6, carbs: 0.5, fat: 5 }), quantity: 3 },
    ]);
    expect(t.calories).toBe(210);
    expect(t.protein).toBe(18);
    expect(t.carbs).toBeCloseTo(1.5, 10);
    expect(t.fat).toBe(15);
  });

  it("un macro en 0 explícito cuenta como dato real (no se estima)", () => {
    const t = templateTotals([{ food: food({ calories: 200, protein: 0, foodType: "CARBOHIDRATOS" }), quantity: 100 }]);
    expect(t.carbs).toBe(0);
  });

  it("suma varios alimentos y una lista vacía da ceros", () => {
    const t = templateTotals([
      { food: food({ calories: 130, protein: 3, carbs: 28, fat: 0 }), quantity: 100 },
      { food: food({ calories: 70, servingUnit: "UNIT", protein: 6, carbs: 0, fat: 5 }), quantity: 2 },
    ]);
    expect(t).toEqual({ calories: 270, protein: 15, carbs: 28, fat: 10 });
    expect(templateTotals([])).toEqual({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  });
});

describe("portionTotals", () => {
  // 300 g de un alimento de 200 kcal (P 10, C 20, G 5 por 100 g) = 600 kcal, P 30, C 60, G 15.
  const items = [{ food: food({ calories: 200, protein: 10, carbs: 20, fat: 5 }), quantity: 300 }];

  it("receta de 4 porciones: 1 porción = 150 kcal; 2 = 300; 4 = 600", () => {
    const meal = { items, servings: 4 } as unknown as Parameters<typeof portionTotals>[0];
    expect(portionTotals(meal, 1)).toEqual({ calories: 150, protein: 7.5, carbs: 15, fat: 3.75 });
    expect(portionTotals(meal, 2)).toEqual({ calories: 300, protein: 15, carbs: 30, fat: 7.5 });
    expect(portionTotals(meal, 4)).toEqual({ calories: 600, protein: 30, carbs: 60, fat: 15 });
  });

  it("sin porciones, la receta entera es 1: 0,5 = la mitad", () => {
    const meal = { items, servings: null } as unknown as Parameters<typeof portionTotals>[0];
    expect(portionTotals(meal, 1).calories).toBe(600);
    expect(portionTotals(meal, 0.5)).toEqual({ calories: 300, protein: 15, carbs: 30, fat: 7.5 });
  });
});

describe("parseMealTemplateInput", () => {
  const valid = { name: "Pasta", items: [{ foodId: "a", quantity: 200 }] };
  const error = (body: unknown) => {
    const r = parseMealTemplateInput(body);
    return r.ok ? null : r.error;
  };
  const data = (body: unknown) => {
    const r = parseMealTemplateInput(body);
    if (!r.ok) throw new Error(r.error);
    return r.data;
  };

  it("una comida mínima válida: ícono por defecto, sin porciones ni peso cocido", () => {
    expect(data(valid)).toEqual({
      name: "Pasta",
      icon: "🍱",
      servings: null,
      cookedWeight: null,
      items: [{ foodId: "a", quantity: 200 }],
    });
  });

  it("recorta el nombre y el ícono; un ícono en blanco usa el de por defecto", () => {
    expect(data({ ...valid, name: "  Pasta  ", icon: " 🍝 " })).toMatchObject({ name: "Pasta", icon: "🍝" });
    expect(data({ ...valid, icon: "   " }).icon).toBe("🍱");
  });

  it("el nombre es obligatorio y llega hasta 80 caracteres", () => {
    for (const name of [undefined, "", "   ", 5, null]) {
      expect(error({ ...valid, name })).toBe("Ingresa un nombre para la comida.");
    }
    expect(error({ ...valid, name: "a".repeat(81) })).toBe("Ingresa un nombre para la comida.");
    expect(error({ ...valid, name: "a".repeat(80) })).toBeNull();
    expect(error(null)).toBe("Ingresa un nombre para la comida.");
    expect(error(undefined)).toBe("Ingresa un nombre para la comida.");
  });

  it("pide al menos un alimento y admite hasta 30", () => {
    for (const items of [undefined, [], "x", {}]) {
      expect(error({ name: "P", items })).toBe("Agrega al menos un alimento a la comida.");
    }
    const many = (n: number) => Array.from({ length: n }, () => ({ foodId: "a", quantity: 1 }));
    expect(error({ name: "P", items: many(MAX_MEAL_ITEMS) })).toBeNull();
    expect(error({ name: "P", items: many(MAX_MEAL_ITEMS + 1) })).toBe(
      `Una comida puede tener hasta ${MAX_MEAL_ITEMS} alimentos.`
    );
  });

  it("cada alimento necesita foodId y una cantidad numérica mayor que 0", () => {
    const bad = [
      { foodId: "", quantity: 1 },
      { foodId: "  ", quantity: 1 },
      { foodId: 5, quantity: 1 },
      { quantity: 1 },
      { foodId: "a", quantity: 0 },
      { foodId: "a", quantity: -3 },
      { foodId: "a", quantity: "5" },
      { foodId: "a", quantity: NaN },
      { foodId: "a", quantity: Infinity },
      { foodId: "a" },
      null,
    ];
    for (const item of bad) {
      expect(error({ name: "P", items: [{ foodId: "ok", quantity: 1 }, item] })).toBe(
        "Cada alimento necesita una cantidad válida."
      );
    }
    expect(error({ name: "P", items: [{ foodId: "a", quantity: 0.5 }] })).toBeNull();
  });

  it("solo copia foodId y quantity de cada alimento", () => {
    const r = data({ name: "P", items: [{ foodId: "a", quantity: 2, extra: "x" }] });
    expect(r.items).toEqual([{ foodId: "a", quantity: 2 }]);
  });

  it("las porciones son enteras entre 2 y 100 (null o ausente = comida normal)", () => {
    const msg = "Las porciones deben ser un número entero entre 2 y 100.";
    for (const servings of [0, 1, 101, 2.5, -4, "4", NaN]) {
      expect(error({ ...valid, servings })).toBe(msg);
    }
    expect(data({ ...valid, servings: 2 }).servings).toBe(2);
    expect(data({ ...valid, servings: 100 }).servings).toBe(100);
    expect(data({ ...valid, servings: null }).servings).toBeNull();
    expect(data({ ...valid }).servings).toBeNull();
  });

  it("el peso cocido va de 1 a 50.000 g (null o ausente = sin pesar)", () => {
    const msg = "El peso cocido debe estar entre 1 y 50.000 g.";
    for (const cookedWeight of [0, 0.5, -10, 50001, "100", NaN, Infinity]) {
      expect(error({ ...valid, cookedWeight })).toBe(msg);
    }
    expect(data({ ...valid, cookedWeight: 1 }).cookedWeight).toBe(1);
    expect(data({ ...valid, cookedWeight: 50000 }).cookedWeight).toBe(50000);
    expect(data({ ...valid, cookedWeight: 600.5 }).cookedWeight).toBe(600.5);
    expect(data({ ...valid, cookedWeight: null }).cookedWeight).toBeNull();
    expect(data({ ...valid }).cookedWeight).toBeNull();
  });

  it("valida en orden: nombre, alimentos, porciones y peso cocido", () => {
    const all = { name: "", items: [], servings: 1, cookedWeight: 0 };
    expect(error(all)).toBe("Ingresa un nombre para la comida.");
    expect(error({ ...all, name: "P" })).toBe("Agrega al menos un alimento a la comida.");
    expect(error({ ...all, name: "P", items: valid.items })).toMatch(/^Las porciones/);
    expect(error({ ...all, name: "P", items: valid.items, servings: 2 })).toMatch(/^El peso cocido/);
  });
});
