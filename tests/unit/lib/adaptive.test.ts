import { describe, expect, it } from "vitest";
import {
  ADAPTIVE_WINDOW_DAYS,
  estimateObservedTdee,
  type WeightPoint,
} from "@/lib/adaptive";

/*
 * Pruebas de src/lib/adaptive.ts · gasto real (TDEE) a partir del peso y la ingesta
 *
 *   TDEE observado = ingesta media − (kg/día × 7700)
 *   Ej.: bajar 0.1 kg/día comiendo 2000 kcal → 2000 + 0.1 · 7700 = 2770 kcal de gasto.
 *
 * Tres compuertas EN ORDEN (si una falla, devuelve observedTdee = null y un mensaje):
 *   1. al menos 4 pesos en los últimos 28 días
 *   2. del primer al último peso hay al menos 14 días
 *   3. calorías registradas en al menos el 70 % de los días del período
 *
 * La función recibe "hoy" como parámetro (no lee el reloj), así que es 100 % determinista.
 */

const TODAY = "2026-12-15";

// Referencia de calendario independiente del código bajo prueba (aritmética UTC):
// dateAt(0) = 2026-12-01, dateAt(14) = 2026-12-15 (= TODAY), dateAt(-14) = 2026-11-17.
const dateAt = (n: number) => new Date(Date.UTC(2026, 11, 1 + n)).toISOString().slice(0, 10);

const weights = (points: [day: number, kg: number][]): WeightPoint[] =>
  points.map(([day, weightKg]) => ({ date: dateAt(day), weightKg }));

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const calories = (days: number[], kcal = 2000): Record<string, number> =>
  Object.fromEntries(days.map((n) => [dateAt(n), kcal]));

// 15 días de ingesta constante (días 0 a 14) y pesos diarios lineales para los casos base.
const ALL_DAYS = range(0, 14);
const dailyWeights = (kgPerDay: number, startKg = 80) =>
  weights(ALL_DAYS.map((n) => [n, startKg + kgPerDay * n]));

describe("constantes", () => {
  it("la ventana de análisis es de 28 días", () => {
    expect(ADAPTIVE_WINDOW_DAYS).toBe(28);
  });
});

// ---------------------------------------------------------------------------------------------
describe("estimateObservedTdee · cálculo (datos que superan las 3 compuertas)", () => {
  it("peso baja 0.1 kg/día con 2000 kcal → TDEE 2770", () => {
    // 2000 − (−0.1 · 7700) = 2770
    const r = estimateObservedTdee(dailyWeights(-0.1), calories(ALL_DAYS), TODAY);

    expect(r).toEqual({
      observedTdee: 2770,
      reason: null,
      slopeKgPerWeek: -0.7,
      avgIntake: 2000,
      spanDays: 14,
      loggedDays: 15,
    });
  });

  it("peso sube 0.05 kg/día con 2500 kcal → TDEE 2115", () => {
    // 2500 − (0.05 · 7700) = 2500 − 385 = 2115
    const r = estimateObservedTdee(dailyWeights(0.05), calories(ALL_DAYS, 2500), TODAY);

    expect(r.observedTdee).toBe(2115);
    expect(r.slopeKgPerWeek).toBe(0.35);
  });

  it("peso estable → el TDEE es igual a la ingesta media", () => {
    const r = estimateObservedTdee(dailyWeights(0), calories(ALL_DAYS, 2200), TODAY);

    expect(r.observedTdee).toBe(2200);
    expect(r.slopeKgPerWeek).toBeCloseTo(0, 9);
  });

  it("con pesos en días irregulares sobre una recta exacta recupera la pendiente", () => {
    // Puntos sobre y = 80 − 0.05·x, en x = 0, 3, 7, 14 → pendiente −0.05 → TDEE = 2000 + 385
    const w = weights([[0, 80], [3, 79.85], [7, 79.65], [14, 79.3]]);
    const r = estimateObservedTdee(w, calories(ALL_DAYS), TODAY);

    expect(r.observedTdee).toBe(2385);
    expect(r.slopeKgPerWeek).toBe(-0.35);
  });

  it("con datos que NO están sobre una recta usa mínimos cuadrados (cuenta a mano)", () => {
    // Puntos (0, 80), (5, 80), (9, 79), (14, 79)
    //   media x = 7 · media y = 79.5 · Σ(dx·dy) = −9 · Σdx² = 106  → pendiente = −9/106 = −0.08491 kg/día
    //   TDEE = 2000 + (9/106) · 7700 = 2000 + 653.77 = 2653.77 → 2654 · semanal = −0.5943 → −0.59
    const w = weights([[0, 80], [5, 80], [9, 79], [14, 79]]);
    const r = estimateObservedTdee(w, calories(ALL_DAYS), TODAY);

    expect(r.observedTdee).toBe(2654);
    expect(r.slopeKgPerWeek).toBe(-0.59);
  });

  describe("solo cuentan los días con comida registrada DENTRO del período de pesos", () => {
    it("los días con 0 kcal se consideran 'sin registro' y no bajan el promedio", () => {
      // 11 días con 2000 y 4 días con 0 → cobertura 11/15 = 73 % (pasa) y promedio 2000, no 1467
      const cals = { ...calories(range(0, 10)), ...calories(range(11, 14), 0) };
      const r = estimateObservedTdee(dailyWeights(0), cals, TODAY);

      expect(r.loggedDays).toBe(11);
      expect(r.avgIntake).toBe(2000);
    });

    it("las calorías de días fuera del primer–último peso se ignoran", () => {
      // Hay 9999 kcal antes del primer peso y después del último: no deben influir.
      const cals = { ...calories(ALL_DAYS), [dateAt(-3)]: 9999, [dateAt(16)]: 9999 };
      const r = estimateObservedTdee(dailyWeights(0), cals, TODAY);

      expect(r.avgIntake).toBe(2000);
      expect(r.loggedDays).toBe(15);
    });
  });

  // Técnica: relaciones metamórficas. Cambian la entrada de una forma conocida y se verifica
  // que la salida cambie exactamente como se espera, sin necesidad de recalcular a mano.
  describe("relaciones metamórficas", () => {
    const base = () => estimateObservedTdee(dailyWeights(-0.1), calories(ALL_DAYS), TODAY);

    it("comer 200 kcal más cada día suma 200 al TDEE", () => {
      const r = estimateObservedTdee(dailyWeights(-0.1), calories(ALL_DAYS, 2200), TODAY);

      expect(r.observedTdee).toBe(base().observedTdee! + 200);
    });

    it("sumar una constante a todos los pesos no cambia el TDEE (solo importa la tendencia)", () => {
      const r = estimateObservedTdee(dailyWeights(-0.1, 120), calories(ALL_DAYS), TODAY);

      expect(r.observedTdee).toBe(base().observedTdee);
      expect(r.slopeKgPerWeek).toBe(base().slopeKgPerWeek);
    });

    it("bajar y subir al mismo ritmo dan TDEE simétricos respecto de la ingesta", () => {
      const baja = estimateObservedTdee(dailyWeights(-0.1), calories(ALL_DAYS), TODAY).observedTdee!;
      const sube = estimateObservedTdee(dailyWeights(0.1), calories(ALL_DAYS), TODAY).observedTdee!;

      expect(baja + sube).toBe(2 * 2000); // 2770 + 1230
    });

    it("el orden en que llegan los pesos no importa", () => {
      const ordenados = dailyWeights(-0.1);
      const desordenados = [...ordenados].reverse();
      const mezclados = [ordenados[7], ordenados[0], ordenados[14], ...ordenados.filter((_, i) => ![0, 7, 14].includes(i))];

      const esperado = estimateObservedTdee(ordenados, calories(ALL_DAYS), TODAY);

      expect(estimateObservedTdee(desordenados, calories(ALL_DAYS), TODAY)).toEqual(esperado);
      expect(estimateObservedTdee(mezclados, calories(ALL_DAYS), TODAY)).toEqual(esperado);
    });
  });
});

// ---------------------------------------------------------------------------------------------
describe("compuerta 1 · al menos 4 pesos en los últimos 28 días", () => {
  // Técnica: valores límite (3 falla, 4 pasa).
  it("con 3 pesos no calcula y explica por qué", () => {
    const r = estimateObservedTdee(weights([[0, 80], [7, 79.5], [14, 79]]), calories(ALL_DAYS), TODAY);

    expect(r.observedTdee).toBeNull();
    expect(r.reason).toContain("al menos 4 pesos");
    expect(r.reason).toContain("28 días");
  });

  it("con 4 pesos (que cumplen las otras compuertas) sí calcula", () => {
    const r = estimateObservedTdee(weights([[0, 80], [5, 79.7], [9, 79.4], [14, 79]]), calories(ALL_DAYS), TODAY);

    expect(r.observedTdee).not.toBeNull();
    expect(r.reason).toBeNull();
  });

  it("con 0 pesos tampoco calcula", () => {
    expect(estimateObservedTdee([], calories(ALL_DAYS), TODAY).observedTdee).toBeNull();
  });

  describe("límites de la ventana de 28 días (hoy = 2026-12-15 → desde 2026-11-17 inclusive)", () => {
    const tres = [[0, 80], [7, 79.5], [14, 79]] as [number, number][];

    it("un peso del 17-nov (justo en el borde) SÍ cuenta → hay 4 y calcula", () => {
      const r = estimateObservedTdee(weights([[-14, 81], ...tres]), calories(range(-14, 14)), TODAY);

      expect(r.observedTdee).not.toBeNull();
      expect(r.spanDays).toBe(28);
      expect(r.loggedDays).toBe(29);
    });

    it("un peso del 16-nov (un día fuera) NO cuenta → quedan 3 y no calcula", () => {
      const r = estimateObservedTdee(weights([[-15, 81], ...tres]), calories(range(-15, 14)), TODAY);

      expect(r.observedTdee).toBeNull();
      expect(r.reason).toContain("al menos 4 pesos");
    });

    it("un peso con fecha futura (16-dic) NO cuenta", () => {
      const r = estimateObservedTdee(weights([...tres, [15, 78.5]]), calories(range(0, 15)), TODAY);

      expect(r.observedTdee).toBeNull();
      expect(r.reason).toContain("al menos 4 pesos");
    });

    it("un peso de HOY sí cuenta (el límite superior es inclusivo)", () => {
      const r = estimateObservedTdee(weights([[0, 80], [5, 79.7], [9, 79.4], [14, 79]]), calories(ALL_DAYS), TODAY);

      expect(r.observedTdee).not.toBeNull();
    });
  });
});

// ---------------------------------------------------------------------------------------------
describe("compuerta 2 · los pesos abarcan al menos 14 días", () => {
  it("13 días de diferencia entre primer y último peso → no calcula", () => {
    const r = estimateObservedTdee(weights([[1, 80], [5, 79.7], [9, 79.4], [14, 79]]), calories(ALL_DAYS), TODAY);

    expect(r.observedTdee).toBeNull();
    expect(r.reason).toContain("14 días");
    expect(r.spanDays).toBe(13);
  });

  it("14 días de diferencia (exacto) → calcula", () => {
    const r = estimateObservedTdee(weights([[0, 80], [5, 79.7], [9, 79.4], [14, 79]]), calories(ALL_DAYS), TODAY);

    expect(r.observedTdee).not.toBeNull();
    expect(r.spanDays).toBe(14);
  });
});

// ---------------------------------------------------------------------------------------------
describe("compuerta 3 · calorías registradas en al menos el 70 % de los días", () => {
  const cuatroPesos = weights([[0, 80], [5, 79.7], [9, 79.4], [14, 79]]); // período de 15 días

  // Técnica: valores límite. 70 % de 15 días = 10.5 → 10 días (66.7 %) no alcanza, 11 (73.3 %) sí.
  it("10 de 15 días (66.7 %) → no calcula", () => {
    const r = estimateObservedTdee(cuatroPesos, calories(range(0, 9)), TODAY);

    expect(r.observedTdee).toBeNull();
    expect(r.reason).toContain("70 %");
    expect(r.spanDays).toBe(14);
    expect(r.loggedDays).toBe(10);
  });

  it("11 de 15 días (73.3 %) → calcula", () => {
    const r = estimateObservedTdee(cuatroPesos, calories(range(0, 10)), TODAY);

    expect(r.observedTdee).not.toBeNull();
    expect(r.loggedDays).toBe(11);
  });

  // Con 15 días el 70 % cae en 10.5 y ningún caso queda justo en el límite. Con un período de
  // 20 días (del día −5 al 14), 14 días registrados son EXACTAMENTE el 70 %: la regla dice
  // "al menos 70 %", así que debe calcular. Detecta si alguien cambia < por <=.
  describe("límite exacto: período de 20 días", () => {
    const veinteDias = weights([[-5, 81], [2, 80.5], [9, 80], [14, 79.5]]);

    it("14 de 20 días (70 % exacto) → calcula", () => {
      const r = estimateObservedTdee(veinteDias, calories(range(-5, 8)), TODAY);

      expect(r.loggedDays).toBe(14);
      expect(r.spanDays).toBe(19);
      expect(r.observedTdee).not.toBeNull();
    });

    it("13 de 20 días (65 %) → no calcula", () => {
      const r = estimateObservedTdee(veinteDias, calories(range(-5, 7)), TODAY);

      expect(r.loggedDays).toBe(13);
      expect(r.observedTdee).toBeNull();
    });
  });

  it("sin ninguna caloría registrada → no calcula", () => {
    const r = estimateObservedTdee(cuatroPesos, {}, TODAY);

    expect(r.observedTdee).toBeNull();
    expect(r.loggedDays).toBe(0);
  });

  it("los días registrados cuentan aunque estén en cualquier parte del período", () => {
    const salteados = [0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 14]; // 11 días no consecutivos
    const r = estimateObservedTdee(cuatroPesos, calories(salteados), TODAY);

    expect(r.observedTdee).not.toBeNull();
    expect(r.loggedDays).toBe(11);
  });
});

// ---------------------------------------------------------------------------------------------
describe("orden de las compuertas y forma de la respuesta cuando no calcula", () => {
  it("si fallan la 1 y la 3 a la vez, el mensaje es el de la compuerta 1", () => {
    const r = estimateObservedTdee(weights([[0, 80], [14, 79]]), {}, TODAY);

    expect(r.reason).toContain("al menos 4 pesos");
  });

  it("si fallan la 2 y la 3 a la vez, el mensaje es el de la compuerta 2", () => {
    const r = estimateObservedTdee(weights([[2, 80], [5, 79.7], [9, 79.4], [14, 79]]), {}, TODAY);

    expect(r.reason).toContain("14 días");
  });

  it.each([
    { caso: "compuerta 1", w: weights([[0, 80]]), cals: calories(ALL_DAYS) },
    { caso: "compuerta 2", w: weights([[2, 80], [5, 79.7], [9, 79.4], [14, 79]]), cals: calories(ALL_DAYS) },
    { caso: "compuerta 3", w: weights([[0, 80], [5, 79.7], [9, 79.4], [14, 79]]), cals: {} },
  ])("$caso: sin TDEE, sin pendiente, sin ingesta media y con motivo", ({ w, cals }) => {
    const r = estimateObservedTdee(w, cals, TODAY);

    expect(r.observedTdee).toBeNull();
    expect(r.slopeKgPerWeek).toBeNull();
    expect(r.avgIntake).toBeNull();
    expect(typeof r.reason).toBe("string");
  });

  it("cuando calcula, el motivo es null y todos los campos numéricos tienen valor", () => {
    const r = estimateObservedTdee(dailyWeights(-0.1), calories(ALL_DAYS), TODAY);

    expect(r.reason).toBeNull();
    expect(r.observedTdee).toEqual(expect.any(Number));
    expect(r.slopeKgPerWeek).toEqual(expect.any(Number));
    expect(r.avgIntake).toEqual(expect.any(Number));
  });
});

// ---------------------------------------------------------------------------------------------
describe("LIMITACIONES CONOCIDAS", () => {
  // Prueba de caracterización: documenta el comportamiento de hoy. Ver tests/KNOWN-LIMITATIONS.md.
  it("LIM-01: un día con registro PARCIAL cuenta como un día completo y sesga el TDEE hacia abajo", () => {
    // Peso estable y 2000 kcal reales todos los días, pero el día 14 solo se registró el desayuno (300 kcal).
    // Promedio = (14 · 2000 + 300) / 15 = 1886.7 → el TDEE sale 1887 en lugar de 2000 (≈ 113 kcal de sesgo).
    // El tope de ±25 % de calories.ts lo acota, pero no lo corrige.
    const cals = { ...calories(range(0, 13)), [dateAt(14)]: 300 };
    const r = estimateObservedTdee(dailyWeights(0), cals, TODAY);

    expect(r.avgIntake).toBe(1887);
    expect(r.observedTdee).toBe(1887);
    expect(r.observedTdee).not.toBe(2000);
  });
});
