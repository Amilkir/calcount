import { describe, expect, it } from "vitest";
import {
  entryMacros,
  foodMacrosPerServing,
  formatFreeDescription,
  isCustomEntry,
  parseFreeDescription,
  sumDayMacros,
  type PredominantMacro,
} from "@/lib/macros";
import { makeEntry, makeFood } from "../../helpers/factories";

/*
 * Pruebas de src/lib/macros.ts · de dónde sale cada gramo del resumen del día
 *
 * Constantes que se usan en las cuentas a mano: 1 g de proteína o carbohidrato = 4 kcal;
 * 1 g de grasa = 9 kcal.
 *
 * entryMacros es un árbol de decisión de 4 caminos que se evalúa EN ORDEN:
 *   1. el registro tiene "portions"            → macros guardados en el registro   (exact)
 *   2. no tiene alimento:
 *        a. con macros escritos a mano         → esos macros                       (exact)
 *        b. con etiqueta [PROTEINAS|CARBOHIDRATOS|GRASAS] → kcal asignadas a ese macro (estimated)
 *        c. sin etiqueta / [CHEAT_MEAL]        → todo a "otras kcal"               (other)
 *   3. alimento CON macros                     → macros escalados por kcal         (exact)
 *   4. alimento SIN macros                     → estimado por tipo de alimento     (estimated)
 */

const TAGS: PredominantMacro[] = ["PROTEINAS", "CARBOHIDRATOS", "GRASAS", "CHEAT_MEAL"];

// ---------------------------------------------------------------------------------------------
describe("formatFreeDescription", () => {
  it.each(TAGS)("agrega la etiqueta [%s] al final", (macro) => {
    expect(formatFreeDescription("Pizza", macro)).toBe(`Pizza [${macro}]`);
  });

  it("recorta espacios sobrantes antes de etiquetar", () => {
    expect(formatFreeDescription("  Pizza   ", "GRASAS")).toBe("Pizza [GRASAS]");
  });

  it.each([
    { previa: "Pizza [GRASAS]", caso: "etiqueta previa" },
    { previa: "Pizza [grasas]", caso: "etiqueta previa en minúsculas" },
    { previa: "Pizza   [CHEAT_MEAL]", caso: "etiqueta previa con espacios antes" },
  ])("reemplaza una $caso en lugar de duplicarla", ({ previa }) => {
    expect(formatFreeDescription(previa, "PROTEINAS")).toBe("Pizza [PROTEINAS]");
  });
});

describe("parseFreeDescription", () => {
  it.each(TAGS)("lee la etiqueta [%s]", (macro) => {
    expect(parseFreeDescription(`Arroz con pollo [${macro}]`)).toEqual({
      description: "Arroz con pollo",
      macro,
    });
  });

  it("la etiqueta no distingue mayúsculas y se normaliza", () => {
    expect(parseFreeDescription("Pollo [proteinas]")).toEqual({ description: "Pollo", macro: "PROTEINAS" });
    expect(parseFreeDescription("Pollo [Grasas]")).toEqual({ description: "Pollo", macro: "GRASAS" });
  });

  it.each([
    { caso: "sin etiqueta", raw: "Arroz con pollo", description: "Arroz con pollo" },
    { caso: "etiqueta desconocida", raw: "Pizza [OTRO]", description: "Pizza [OTRO]" },
    { caso: "etiqueta en el medio (solo se lee al final)", raw: "pollo [GRASAS] con arroz", description: "pollo [GRASAS] con arroz" },
  ])("$caso → macro CHEAT_MEAL y texto intacto", ({ raw, description }) => {
    expect(parseFreeDescription(raw)).toEqual({ description, macro: "CHEAT_MEAL" });
  });

  it.each([null, undefined, ""])("entrada vacía (%s) → descripción vacía y CHEAT_MEAL", (raw) => {
    expect(parseFreeDescription(raw)).toEqual({ description: "", macro: "CHEAT_MEAL" });
  });

  // Técnica: ida y vuelta. Lo que se guarda con format debe leerse igual con parse.
  it.each(
    ["Pizza", "Arroz con pollo", "Ensalada (grande)", "Café 2x1"].flatMap((description) =>
      TAGS.map((macro) => ({ description, macro }))
    )
  )("ida y vuelta: '$description' + $macro", ({ description, macro }) => {
    expect(parseFreeDescription(formatFreeDescription(description, macro))).toEqual({ description, macro });
  });
});

// ---------------------------------------------------------------------------------------------
describe("isCustomEntry", () => {
  // Personalizado = sin alimento, sin porciones y con AL MENOS un macro informado (0 cuenta como informado).
  it.each([
    { caso: "solo proteína", over: { protein: 10 }, esperado: true },
    { caso: "solo carbohidratos", over: { carbs: 10 }, esperado: true },
    { caso: "solo grasa", over: { fat: 10 }, esperado: true },
    { caso: "macros en 0 (0 no es 'sin dato')", over: { protein: 0 }, esperado: true },
    { caso: "ningún macro", over: {}, esperado: false },
    { caso: "con porciones", over: { protein: 10, portions: 2 }, esperado: false },
    { caso: "con alimento", over: { protein: 10, food: makeFood() }, esperado: false },
  ])("$caso → $esperado", ({ over, esperado }) => {
    expect(isCustomEntry(makeEntry(over))).toBe(esperado);
  });
});

// ---------------------------------------------------------------------------------------------
describe("entryMacros · los 4 caminos", () => {
  describe("camino 1: comida porcionable (portions)", () => {
    it("usa los macros guardados en el registro; los null cuentan como 0", () => {
      const r = entryMacros(makeEntry({ portions: 2, protein: 20, carbs: null, fat: 5, calories: 300 }));

      expect(r).toEqual({ protein: 20, carbs: 0, fat: 5, kind: "exact" });
    });

    it("portions = 0 sigue siendo este camino (0 no es null)", () => {
      const r = entryMacros(makeEntry({ portions: 0, protein: 7, calories: 100 }));

      expect(r).toEqual({ protein: 7, carbs: 0, fat: 0, kind: "exact" });
    });

    it("tiene prioridad sobre el alimento asociado", () => {
      const food = makeFood({ calories: 100, protein: 50, carbs: 50, fat: 50 });
      const r = entryMacros(makeEntry({ portions: 1, protein: 1, carbs: 2, fat: 3, calories: 100, food }));

      expect(r).toEqual({ protein: 1, carbs: 2, fat: 3, kind: "exact" });
    });
  });

  describe("camino 2a: Personalizado (sin alimento, macros a mano)", () => {
    it("usa los macros tal cual, sin escalar ni estimar", () => {
      const r = entryMacros(makeEntry({ protein: 10, carbs: 30, fat: 5, calories: 205 }));

      expect(r).toEqual({ protein: 10, carbs: 30, fat: 5, kind: "exact" });
    });

    it("con un solo macro informado, los demás son 0", () => {
      expect(entryMacros(makeEntry({ protein: 10, calories: 40 }))).toEqual({
        protein: 10,
        carbs: 0,
        fat: 0,
        kind: "exact",
      });
    });

    it("ignora la etiqueta de la descripción si hay macros escritos a mano", () => {
      const r = entryMacros(makeEntry({ protein: 10, calories: 40, freeDescription: "Algo [GRASAS]" }));

      expect(r.fat).toBe(0);
      expect(r.kind).toBe("exact");
    });
  });

  describe("camino 2b: descripción libre con etiqueta (estimado)", () => {
    // Todas las kcal se asignan al macro de la etiqueta: ÷4 proteína/carbohidratos, ÷9 grasa.
    it.each([
      { tag: "PROTEINAS", kcal: 400, esperado: { protein: 100, carbs: 0, fat: 0 } },
      { tag: "CARBOHIDRATOS", kcal: 400, esperado: { protein: 0, carbs: 100, fat: 0 } },
      { tag: "GRASAS", kcal: 450, esperado: { protein: 0, carbs: 0, fat: 50 } },
    ])("[$tag] con $kcal kcal", ({ tag, kcal, esperado }) => {
      const r = entryMacros(makeEntry({ calories: kcal, freeDescription: `Algo [${tag}]` }));

      expect(r).toEqual({ ...esperado, kind: "estimated" });
    });
  });

  describe("camino 2c: sin macro predominante (other)", () => {
    it.each([
      { caso: "CHEAT_MEAL", freeDescription: "Helado [CHEAT_MEAL]" },
      { caso: "sin etiqueta", freeDescription: "Helado" },
      { caso: "sin descripción", freeDescription: null },
    ])("$caso → macros en 0 y kind 'other'", ({ freeDescription }) => {
      const r = entryMacros(makeEntry({ calories: 250, freeDescription }));

      expect(r).toEqual({ protein: 0, carbs: 0, fat: 0, kind: "other" });
    });
  });

  describe("camino 3: alimento CON macros (escala por calorías)", () => {
    // Alimento de referencia por porción: 200 kcal · P 10 · C 30 · G 5
    const food = makeFood({ calories: 200, protein: 10, carbs: 30, fat: 5 });

    it.each([
      { kcal: 200, factor: "×1", esperado: { protein: 10, carbs: 30, fat: 5 } },
      { kcal: 400, factor: "×2", esperado: { protein: 20, carbs: 60, fat: 10 } },
      { kcal: 100, factor: "×0.5", esperado: { protein: 5, carbs: 15, fat: 2.5 } },
      { kcal: 0, factor: "×0", esperado: { protein: 0, carbs: 0, fat: 0 } },
    ])("registro de $kcal kcal ($factor)", ({ kcal, esperado }) => {
      const r = entryMacros(makeEntry({ food, calories: kcal }));

      expect(r).toEqual({ ...esperado, kind: "exact" });
    });

    it("macros null del alimento cuentan como 0", () => {
      const r = entryMacros(makeEntry({ food: makeFood({ calories: 100, protein: 10 }), calories: 200 }));

      expect(r).toEqual({ protein: 20, carbs: 0, fat: 0, kind: "exact" });
    });

    it("alimento con 0 kcal no produce NaN ni Infinity: los macros quedan en 0", () => {
      // Defensivo: la app no deja crear alimentos con 0 kcal, pero la función no debe romperse.
      const r = entryMacros(makeEntry({ food: makeFood({ calories: 0, protein: 10, carbs: 5, fat: 1 }), calories: 100 }));

      expect(r).toEqual({ protein: 0, carbs: 0, fat: 0, kind: "exact" });
    });

    it("usa los macros del ALIMENTO, no los del registro", () => {
      const r = entryMacros(makeEntry({ food, calories: 200, protein: 999, carbs: 999, fat: 999 }));

      expect(r.protein).toBe(10);
    });
  });

  describe("camino 4: alimento SIN macros (estimado por tipo)", () => {
    it.each([
      { foodType: "PROTEINAS", kcal: 300, esperado: { protein: 75, carbs: 0, fat: 0 } },
      { foodType: "CARBOHIDRATOS", kcal: 300, esperado: { protein: 0, carbs: 75, fat: 0 } },
      { foodType: "GRASAS", kcal: 270, esperado: { protein: 0, carbs: 0, fat: 30 } },
    ] as const)("$foodType con $kcal kcal", ({ foodType, kcal, esperado }) => {
      const r = entryMacros(makeEntry({ food: makeFood({ foodType, calories: 100 }), calories: kcal }));

      expect(r).toEqual({ ...esperado, kind: "estimated" });
    });

    it("el estimado usa las kcal del REGISTRO, no las del alimento", () => {
      const r = entryMacros(makeEntry({ food: makeFood({ foodType: "PROTEINAS", calories: 100 }), calories: 600 }));

      expect(r.protein).toBe(150);
    });
  });

  // Técnica: invariante. En un estimado, toda la energía va a UN macro, así que la energía
  // reconstruida (4·P + 4·C + 9·G) debe igualar las kcal del registro.
  describe("invariante: la energía de un estimado coincide con las kcal del registro", () => {
    const kcals = [0, 1, 99.5, 250, 1000];

    it.each(
      (["PROTEINAS", "CARBOHIDRATOS", "GRASAS"] as const).flatMap((foodType) => kcals.map((kcal) => ({ foodType, kcal })))
    )("alimento $foodType, $kcal kcal", ({ foodType, kcal }) => {
      const r = entryMacros(makeEntry({ food: makeFood({ foodType }), calories: kcal }));

      expect(r.protein * 4 + r.carbs * 4 + r.fat * 9).toBeCloseTo(kcal, 9);
    });

    it.each(
      (["PROTEINAS", "CARBOHIDRATOS", "GRASAS"] as const).flatMap((tag) => kcals.map((kcal) => ({ tag, kcal })))
    )("descripción libre [$tag], $kcal kcal", ({ tag, kcal }) => {
      const r = entryMacros(makeEntry({ freeDescription: `X [${tag}]`, calories: kcal }));

      expect(r.protein * 4 + r.carbs * 4 + r.fat * 9).toBeCloseTo(kcal, 9);
    });
  });

  // Técnica: relación metamórfica. Si se duplican las kcal comidas, se duplican los macros.
  it("es proporcional: con el doble de kcal, el doble de macros (alimento con macros)", () => {
    const food = makeFood({ calories: 200, protein: 10, carbs: 30, fat: 5 });
    const uno = entryMacros(makeEntry({ food, calories: 150 }));
    const doble = entryMacros(makeEntry({ food, calories: 300 }));

    expect(doble.protein).toBeCloseTo(uno.protein * 2, 9);
    expect(doble.carbs).toBeCloseTo(uno.carbs * 2, 9);
    expect(doble.fat).toBeCloseTo(uno.fat * 2, 9);
  });
});

// ---------------------------------------------------------------------------------------------
describe("foodMacrosPerServing", () => {
  it("con macros devuelve los guardados (null → 0) y estimated = false", () => {
    const r = foodMacrosPerServing(makeFood({ calories: 200, protein: 10, carbs: null, fat: 5 }));

    expect(r).toEqual({ calories: 200, protein: 10, carbs: 0, fat: 5, estimated: false });
  });

  it.each([
    { foodType: "PROTEINAS", esperado: { protein: 50, carbs: 0, fat: 0 } },
    { foodType: "CARBOHIDRATOS", esperado: { protein: 0, carbs: 50, fat: 0 } },
    { foodType: "GRASAS", esperado: { protein: 0, carbs: 0, fat: 200 / 9 } },
  ] as const)("sin macros, tipo $foodType: estimado (200 kcal)", ({ foodType, esperado }) => {
    const r = foodMacrosPerServing(makeFood({ foodType, calories: 200 }));

    expect(r.calories).toBe(200);
    expect(r.estimated).toBe(true);
    expect(r.protein).toBeCloseTo(esperado.protein, 9);
    expect(r.carbs).toBeCloseTo(esperado.carbs, 9);
    expect(r.fat).toBeCloseTo(esperado.fat, 9);
  });

  it("con UN solo macro informado ya cuenta como 'con macros': los otros quedan en 0, sin estimar", () => {
    // Criterio de hasMacros: basta con que alguno no sea null.
    const r = foodMacrosPerServing(makeFood({ calories: 200, protein: 10 }));

    expect(r).toEqual({ calories: 200, protein: 10, carbs: 0, fat: 0, estimated: false });
  });

  // Técnica: consistencia entre dos funciones. La lógica por porción está duplicada en entryMacros;
  // comer EXACTAMENTE una porción debe dar lo mismo por ambos caminos.
  it.each([
    { caso: "con macros", food: makeFood({ calories: 200, protein: 10, carbs: 30, fat: 5 }) },
    { caso: "sin macros, PROTEINAS", food: makeFood({ calories: 180, foodType: "PROTEINAS" }) },
    { caso: "sin macros, CARBOHIDRATOS", food: makeFood({ calories: 180, foodType: "CARBOHIDRATOS" }) },
    { caso: "sin macros, GRASAS", food: makeFood({ calories: 180, foodType: "GRASAS" }) },
  ])("una porción por entryMacros = foodMacrosPerServing ($caso)", ({ food }) => {
    const porcion = foodMacrosPerServing(food);
    const registro = entryMacros(makeEntry({ food, calories: food.calories }));

    expect(registro.protein).toBeCloseTo(porcion.protein, 9);
    expect(registro.carbs).toBeCloseTo(porcion.carbs, 9);
    expect(registro.fat).toBeCloseTo(porcion.fat, 9);
    expect(registro.kind).toBe(porcion.estimated ? "estimated" : "exact");
  });
});

// ---------------------------------------------------------------------------------------------
describe("sumDayMacros · el resumen del día", () => {
  const exacto = makeEntry({
    id: "a",
    food: makeFood({ calories: 200, protein: 10, carbs: 30, fat: 5 }),
    calories: 400, // ×2 → P 20 · C 60 · G 10
  });
  const estimado = makeEntry({
    id: "b",
    food: makeFood({ foodType: "PROTEINAS" }),
    calories: 300, // 300 / 4 = 75 g de proteína
  });
  const otra = makeEntry({ id: "c", freeDescription: "Helado [CHEAT_MEAL]", calories: 250 });

  it("sin registros: todo en 0 y sin estimación", () => {
    expect(sumDayMacros([])).toEqual({ protein: 0, carbs: 0, fat: 0, otherKcal: 0, estimated: false });
  });

  it("un día mixto suma cada tipo de registro por separado", () => {
    // Proteína 20 + 75 = 95 · Carbohidratos 60 · Grasa 10 · Otras 250 kcal · hay un estimado
    const r = sumDayMacros([exacto, estimado, otra]);

    expect(r).toEqual({ protein: 95, carbs: 60, fat: 10, otherKcal: 250, estimated: true });
  });

  it("solo registros exactos: estimated = false", () => {
    expect(sumDayMacros([exacto]).estimated).toBe(false);
  });

  it("'otras kcal' no se considera estimación", () => {
    const r = sumDayMacros([otra]);

    expect(r.estimated).toBe(false);
    expect(r.otherKcal).toBe(250);
  });

  it("solo las kcal de registros 'other' van a otherKcal (no las de exactos ni estimados)", () => {
    expect(sumDayMacros([exacto, estimado]).otherKcal).toBe(0);
  });

  it("el orden de los registros no cambia el resultado", () => {
    const a = sumDayMacros([exacto, estimado, otra]);
    const b = sumDayMacros([otra, estimado, exacto]);
    const c = sumDayMacros([estimado, otra, exacto]);

    for (const r of [b, c]) {
      expect(r.protein).toBeCloseTo(a.protein, 9);
      expect(r.carbs).toBeCloseTo(a.carbs, 9);
      expect(r.fat).toBeCloseTo(a.fat, 9);
      expect(r.otherKcal).toBe(a.otherKcal);
      expect(r.estimated).toBe(a.estimated);
    }
  });

  it("es aditivo: sumar dos grupos por separado = sumar todo junto", () => {
    const junto = sumDayMacros([exacto, estimado, otra]);
    const g1 = sumDayMacros([exacto]);
    const g2 = sumDayMacros([estimado, otra]);

    expect(g1.protein + g2.protein).toBeCloseTo(junto.protein, 9);
    expect(g1.carbs + g2.carbs).toBeCloseTo(junto.carbs, 9);
    expect(g1.fat + g2.fat).toBeCloseTo(junto.fat, 9);
    expect(g1.otherKcal + g2.otherKcal).toBe(junto.otherKcal);
  });

  it("mismo registro repetido N veces suma N veces", () => {
    const r = sumDayMacros([exacto, exacto, exacto]);

    expect(r.protein).toBe(60);
    expect(r.carbs).toBe(180);
    expect(r.fat).toBe(30);
  });
});

// ---------------------------------------------------------------------------------------------
describe("LIMITACIONES CONOCIDAS", () => {
  // Pruebas de caracterización: documentan el comportamiento de hoy. Ver tests/KNOWN-LIMITATIONS.md.
  it("LIM-02: una descripción vacía con etiqueta no vuelve idéntica de format → parse", () => {
    // No se puede alcanzar desde la UI (el botón 'Agregar' se deshabilita sin descripción),
    // pero la función no lo impide: la etiqueta queda dentro del texto de la descripción.
    expect(parseFreeDescription(formatFreeDescription("", "GRASAS"))).toEqual({
      description: "[GRASAS]",
      macro: "GRASAS",
    });
  });

  it("LIM-02: espacios DESPUÉS de la etiqueta hacen que no se reconozca", () => {
    // format() siempre deja la etiqueta al final sin espacios, así que los datos creados por la
    // app no tienen este problema; solo afectaría a datos escritos por otra vía.
    expect(parseFreeDescription("Pizza [GRASAS]  ")).toEqual({
      description: "Pizza [GRASAS]",
      macro: "CHEAT_MEAL",
    });
  });
});
