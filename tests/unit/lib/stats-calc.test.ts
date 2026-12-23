import { describe, expect, it } from "vitest";
import {
  EXCESS_KEYS,
  MACRO_KCAL,
  dayStatus,
  deviation,
  excessBreakdown,
  excessTotals,
  expectedVsReal,
  fmt,
  longDay,
  macroAccuracy,
  niceMax,
  pastDays,
  shortDay,
  signed,
  slotAverages,
  summary,
  weightTrend,
} from "@/lib/stats-calc";
import type { StatsDay } from "@/lib/stats-types";

const day = (over: Partial<StatsDay> = {}): StatsDay => ({
  date: "2026-01-01",
  logged: true,
  calories: 2000,
  protein: 0,
  carbs: 0,
  fat: 0,
  otherKcal: 0,
  bySlot: { BREAKFAST: 0, LUNCH: 0, SNACK: 0, DINNER: 0, EXTRA: 0 },
  goal: 2000,
  proteinG: 100,
  carbsG: 200,
  fatG: 60,
  maintenance: 2000,
  sports: [],
  sportKcal: 0,
  waterReached: false,
  supplementsDone: null,
  ...over,
});

describe("fmt y signed", () => {
  it("fmt redondea y separa miles a la española (solo desde 5 dígitos)", () => {
    expect(fmt(2333.33)).toBe("2333");
    expect(fmt(2333.5)).toBe("2334");
    expect(fmt(12345)).toBe("12.345");
    expect(fmt(0)).toBe("0");
    expect(fmt(1234.56, 1)).toBe("1234,6");
    expect(fmt(2, 1)).toBe("2,0");
  });

  it("signed pone + a los positivos, − (menos tipográfico) a los negativos y nada al 0", () => {
    expect(signed(234)).toBe("+234");
    expect(signed(-99)).toBe("−99");
    expect(signed(0)).toBe("0");
    expect(signed(2.34, 1)).toBe("+2,3");
    expect(signed(-0.1, 1)).toBe("−0,1");
  });
});

describe("deviation y dayStatus (±10 % de la meta)", () => {
  it("deviation: 2200 sobre 2000 = +10 %; 1000 sobre 2000 = −50 %; meta 0 = 0", () => {
    expect(deviation(day({ calories: 2200 }))).toBeCloseTo(0.1, 10);
    expect(deviation(day({ calories: 1000 }))).toBe(-0.5);
    expect(deviation(day({ calories: 500, goal: 0 }))).toBe(0);
  });

  it.each([
    [2000, "on"],
    [2199, "on"],
    [2201, "over"],
    [4000, "over"],
    [1801, "on"],
    [1799, "under"],
    [1000, "under"],
    [0, "under"],
  ] as const)("2000 de meta y %i consumidas → %s", (calories, expected) => {
    expect(dayStatus(day({ calories }))).toBe(expected);
  });

  it("meta 0: siempre en meta (no hay desvío que medir)", () => {
    expect(dayStatus(day({ calories: 900, goal: 0 }))).toBe("on");
  });
});

describe("pastDays", () => {
  it("conserva los días hasta hoy (inclusive) y descarta los futuros", () => {
    const days = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"].map((date) => day({ date }));
    expect(pastDays(days, "2026-01-03").map((d) => d.date)).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    expect(pastDays(days, "2025-12-31")).toEqual([]);
  });
});

describe("summary", () => {
  // 2000 (en meta), 1000 (por debajo), 4000 (por encima) y un día sin registro.
  const days = [
    day({ date: "2026-01-01", calories: 2000 }),
    day({ date: "2026-01-02", calories: 1000 }),
    day({ date: "2026-01-03", calories: 4000 }),
    day({ date: "2026-01-04", logged: false, calories: 0 }),
  ];

  it("cuenta solo los días registrados: 3 registrados, 1 en meta", () => {
    const s = summary(days);
    expect(s.logged).toBe(3);
    expect(s.onTarget).toBe(1);
  });

  it("promedios: (2000 + 1000 + 4000) / 3 = 2333,33; meta 2000; balance (0 − 1000 + 2000) / 3 = 333,33", () => {
    const s = summary(days);
    expect(s.avgCalories).toBeCloseTo(2333.333, 3);
    expect(s.avgGoal).toBe(2000);
    expect(s.avgBalance).toBeCloseTo(333.333, 3);
  });

  it("usa la meta de cada día para el promedio de metas y el balance", () => {
    const s = summary([day({ calories: 2000, goal: 2000 }), day({ calories: 2500, goal: 3000 })]);
    expect(s.avgGoal).toBe(2500);
    expect(s.avgBalance).toBe(-250); // (0 + (−500)) / 2
  });

  it("sin días registrados todo es 0", () => {
    expect(summary([])).toEqual({ logged: 0, onTarget: 0, avgCalories: 0, avgGoal: 0, avgBalance: 0 });
    expect(summary([day({ logged: false })]).logged).toBe(0);
  });
});

describe("macroAccuracy", () => {
  const days = [
    // Proteína 100/100 (1,0), carbohidratos 90/100 (0,9), grasa 150/100 (1,5). Calorías en meta.
    day({ protein: 100, carbs: 90, fat: 150, proteinG: 100, carbsG: 100, fatG: 100 }),
    // Proteína 50/100 (0,5), carbohidratos 100/100 (1,0), grasa 100/100 (1,0). Calorías por debajo.
    day({ protein: 50, carbs: 100, fat: 100, proteinG: 100, carbsG: 100, fatG: 100, calories: 1000 }),
    // Todo exacto.
    day({ protein: 100, carbs: 100, fat: 100, proteinG: 100, carbsG: 100, fatG: 100 }),
    // Calorías por encima de la meta (3000 sobre 2000) pero con los macros exactos.
    day({ protein: 100, carbs: 100, fat: 100, proteinG: 100, carbsG: 100, fatG: 100, calories: 3000 }),
    // Sin registro: se ignora.
    day({ logged: false, protein: 999, carbs: 999, fat: 999 }),
  ];
  const result = macroAccuracy(days);
  const macro = (key: string) => result.perMacro.find((m) => m.key === key)!;

  it("devuelve los tres macros en orden proteína, carbohidratos, grasa", () => {
    expect(result.perMacro.map((m) => m.key)).toEqual(["protein", "carbs", "fat"]);
    expect(result.logged).toBe(4);
  });

  it("proteína: ratios 1, 0,5, 1 y 1 → promedio 87,5 %, 3 días en meta; 87,5 g de 100 g", () => {
    expect(macro("protein").avgPct).toBeCloseTo(0.875, 10);
    expect(macro("protein").onTarget).toBe(3);
    expect(macro("protein").avgGrams).toBeCloseTo(87.5, 10);
    expect(macro("protein").avgTarget).toBe(100);
  });

  it("carbohidratos: 0,9 cuenta en meta (límite del ±10 %)", () => {
    expect(macro("carbs").avgPct).toBeCloseTo(0.975, 10);
    expect(macro("carbs").onTarget).toBe(4);
  });

  it("grasa: 1,5 queda fuera; 1, 1 y 1 dentro", () => {
    expect(macro("fat").avgPct).toBeCloseTo(1.125, 10);
    expect(macro("fat").onTarget).toBe(3);
  });

  it("días con los tres macros en meta y días con calorías en meta", () => {
    expect(result.allMacrosOn).toBe(2); // el tercero y el cuarto
    expect(result.caloriesOn).toBe(2); // el primero y el tercero; el segundo está por debajo y el cuarto por encima
  });

  it("un día con meta de un macro en 0 no entra en el ratio de ese macro ni en allMacrosOn", () => {
    const r = macroAccuracy([day({ protein: 50, proteinG: 0, carbs: 100, carbsG: 100, fat: 60, fatG: 60 })]);
    const protein = r.perMacro.find((m) => m.key === "protein")!;
    expect(protein.avgPct).toBe(0);
    expect(protein.onTarget).toBe(0);
    expect(r.allMacrosOn).toBe(0);
  });

  it("sin días registrados todo es 0", () => {
    const empty = macroAccuracy([]);
    expect(empty.logged).toBe(0);
    expect(empty.allMacrosOn).toBe(0);
    expect(empty.caloriesOn).toBe(0);
    expect(empty.perMacro.every((m) => m.avgPct === 0 && m.onTarget === 0)).toBe(true);
  });
});

describe("excessBreakdown (de dónde viene lo que sobra)", () => {
  // Meta 2000 y consumo 2600: sobran 600 kcal. Exceso por macro: P +20 g × 4 = 80; C +50 g × 4 = 200; G +20 g × 9 = 180.
  // Más 140 kcal de cheat meals: 80 + 200 + 180 + 140 = 600, así que las partes suman exacto sin escalar.
  const over = day({
    calories: 2600,
    protein: 120,
    carbs: 250,
    fat: 80,
    otherKcal: 140,
    proteinG: 100,
    carbsG: 200,
    fatG: 60,
  });

  it("reparte el exceso entre macros y cheat meals", () => {
    const { total, parts } = excessBreakdown(over);
    expect(total).toBe(600);
    expect(parts.protein).toBeCloseTo(80, 6);
    expect(parts.carbs).toBeCloseTo(200, 6);
    expect(parts.fat).toBeCloseTo(180, 6);
    expect(parts.cheat).toBeCloseTo(140, 6);
  });

  it("escala las partes para que sumen exactamente lo que sobra (300 de 600 = la mitad)", () => {
    const { total, parts } = excessBreakdown({ ...over, calories: 2300 });
    expect(total).toBe(300);
    expect(parts.protein).toBeCloseTo(40, 6);
    expect(parts.carbs).toBeCloseTo(100, 6);
    expect(parts.fat).toBeCloseTo(90, 6);
    expect(parts.cheat).toBeCloseTo(70, 6);
    expect(EXCESS_KEYS.reduce((s, k) => s + parts[k], 0)).toBeCloseTo(300, 6);
  });

  it("un macro por debajo de su meta no aporta al exceso", () => {
    const { parts } = excessBreakdown(day({ calories: 2400, protein: 50, carbs: 200, fat: 90, otherKcal: 0 }));
    expect(parts.protein).toBe(0);
    expect(parts.carbs).toBe(0);
    expect(parts.fat).toBeCloseTo(400, 6); // lo único que se pasó
  });

  it("sin exceso (consumo ≤ meta) todo es 0", () => {
    const { total, parts } = excessBreakdown(day({ calories: 1500, protein: 200, otherKcal: 300 }));
    expect(total).toBe(0);
    expect(EXCESS_KEYS.every((k) => parts[k] === 0)).toBe(true);
  });

  it("si se pasó de calorías pero ningún macro ni cheat explica el exceso, las partes quedan en 0", () => {
    const { total, parts } = excessBreakdown(day({ calories: 2300 }));
    expect(total).toBe(300);
    expect(EXCESS_KEYS.every((k) => parts[k] === 0)).toBe(true);
  });

  it("MACRO_KCAL: 4, 4 y 9 kcal por gramo", () => {
    expect(MACRO_KCAL).toEqual({ protein: 4, carbs: 4, fat: 9 });
  });
});

describe("excessTotals", () => {
  const over = (date: string, extra: Partial<StatsDay> = {}) =>
    day({ date, calories: 2600, fat: 80, fatG: 60, protein: 0, carbs: 0, proteinG: 0, carbsG: 0, ...extra });

  it("solo cuenta los días 'por encima' (más del +10 %) y suma sus excesos", () => {
    const days = [
      over("2026-01-01"), // +600, todo por grasa (20 g × 9 = 180 → escalado a 600)
      over("2026-01-02", { calories: 2400 }), // +400
      day({ date: "2026-01-03", calories: 2100 }), // en meta: no cuenta aunque supere la meta
      day({ date: "2026-01-04", calories: 1000 }), // por debajo
      day({ date: "2026-01-05", logged: false, calories: 9999 }), // sin registro
    ];
    const result = excessTotals(days);

    expect(result.overDays.map((d) => d.date)).toEqual(["2026-01-01", "2026-01-02"]);
    expect(result.total).toBe(1000);
    expect(result.totals.fat).toBeCloseTo(1000, 6);
    expect(result.totals.cheat).toBe(0);
  });

  it("sin días por encima todo es 0", () => {
    const result = excessTotals([day()]);
    expect(result.total).toBe(0);
    expect(result.overDays).toEqual([]);
  });
});

describe("slotAverages", () => {
  const days = [
    day({ calories: 1200, bySlot: { BREAKFAST: 500, LUNCH: 700, SNACK: 0, DINNER: 0, EXTRA: 0 } }),
    day({ calories: 1000, bySlot: { BREAKFAST: 300, LUNCH: 0, SNACK: 0, DINNER: 700, EXTRA: 0 } }),
    day({ logged: false, calories: 0, bySlot: { BREAKFAST: 9999, LUNCH: 0, SNACK: 0, DINNER: 0, EXTRA: 0 } }),
  ];

  it("promedio por día registrado y participación sobre el total, en orden desayuno a adicional", () => {
    const rows = slotAverages(days);
    expect(rows.map((r) => r.slot)).toEqual(["BREAKFAST", "LUNCH", "SNACK", "DINNER", "EXTRA"]);
    expect(rows.map((r) => r.avg)).toEqual([400, 350, 0, 350, 0]);
    expect(rows[0].share).toBeCloseTo(800 / 2200, 10);
    expect(rows[1].share).toBeCloseTo(700 / 2200, 10);
    expect(rows[3].share).toBeCloseTo(700 / 2200, 10);
    expect(rows[2].share).toBe(0);
  });

  it("sin días registrados, todo en 0 (sin dividir entre cero)", () => {
    for (const row of slotAverages([day({ logged: false })])) {
      expect(row.avg).toBe(0);
      expect(row.share).toBe(0);
    }
    expect(slotAverages([])).toHaveLength(5);
  });
});

describe("weightTrend (promedio de los 7 días previos)", () => {
  it("promedia los registros de la ventana de 7 días que termina en cada punto", () => {
    const trend = weightTrend([
      { date: "2026-01-01", weightKg: 80 },
      { date: "2026-01-03", weightKg: 82 },
      { date: "2026-01-04", weightKg: 78 },
      { date: "2026-01-08", weightKg: 79 },
    ]);
    expect(trend.map((p) => p.date)).toEqual(["2026-01-01", "2026-01-03", "2026-01-04", "2026-01-08"]);
    expect(trend[0].weightKg).toBe(80); // solo él mismo
    expect(trend[1].weightKg).toBe(81); // (80 + 82) / 2
    expect(trend[2].weightKg).toBe(80); // (80 + 82 + 78) / 3
    // El 1.º de enero queda justo a 7 días: la ventana es (t − 7 días, t], así que no entra;
    // el 3 (5 días antes) y el 4 (4 días antes) sí.
    expect(trend[3].weightKg).toBeCloseTo(79.6667, 3); // (82 + 78 + 79) / 3
  });

  it("un registro a exactamente 6 días entra en la ventana", () => {
    const trend = weightTrend([
      { date: "2026-01-02", weightKg: 70 },
      { date: "2026-01-08", weightKg: 80 },
    ]);
    expect(trend[1].weightKg).toBe(75);
  });

  it("un solo punto es su propia tendencia; sin puntos, lista vacía", () => {
    expect(weightTrend([{ date: "2026-01-01", weightKg: 75.5 }])).toEqual([{ date: "2026-01-01", weightKg: 75.5 }]);
    expect(weightTrend([])).toEqual([]);
  });
});

describe("expectedVsReal (peso esperado según lo comido vs. la balanza)", () => {
  // La meta (2200) es distinta del mantenimiento (2000): el esperado usa el mantenimiento.
  const days = ["01", "02", "03", "04", "05"].map((d) =>
    day({ date: `2026-01-${d}`, logged: false, calories: 0, goal: 2200, maintenance: 2000 })
  );
  // Días con registro entre el primer y el último peso: 01 (2500), 03 (3000) y 04 (1000) contra mantenimiento 2000.
  days[0] = { ...days[0], logged: true, calories: 2500 };
  days[2] = { ...days[2], logged: true, calories: 3000 };
  days[3] = { ...days[3], logged: true, calories: 1000 };

  it("esperado = (500 + 1000 − 1000) kcal / 7700; real = 79 − 80", () => {
    const result = expectedVsReal(days, [
      { date: "2026-01-01", weightKg: 80 },
      { date: "2026-01-05", weightKg: 79 },
    ])!;

    expect(result.expected).toBeCloseTo(500 / 7700, 10);
    expect(result.real).toBe(-1);
    expect(result.from.date).toBe("2026-01-01");
    expect(result.to.date).toBe("2026-01-05");
    // Los días contados son del primer peso hasta el anterior al último: 01, 02, 03 y 04.
    expect(result.totalDays).toBe(4);
    expect(result.loggedDays).toBe(3);
  });

  it("el día del último peso no suma al balance", () => {
    const withFive = days.map((d) => (d.date === "2026-01-05" ? { ...d, logged: true, calories: 9000 } : d));
    const result = expectedVsReal(withFive, [
      { date: "2026-01-01", weightKg: 80 },
      { date: "2026-01-05", weightKg: 79 },
    ])!;
    expect(result.expected).toBeCloseTo(500 / 7700, 10);
  });

  it("usa el primer y el último peso que caen dentro del rango, e ignora los de afuera", () => {
    const result = expectedVsReal(days, [
      { date: "2025-12-20", weightKg: 90 },
      { date: "2026-01-02", weightKg: 80 },
      { date: "2026-01-03", weightKg: 80.5 },
      { date: "2026-01-04", weightKg: 81 },
      { date: "2026-02-20", weightKg: 70 },
    ])!;
    expect(result.from.date).toBe("2026-01-02");
    expect(result.to.date).toBe("2026-01-04");
    expect(result.real).toBe(1);
    // Entre el 02 y el 03: el 02 sin registro y el 03 con 3000 → (3000 − 2000) / 7700.
    expect(result.expected).toBeCloseTo(1000 / 7700, 10);
    expect(result.totalDays).toBe(2);
    expect(result.loggedDays).toBe(1);
  });

  it("con menos de dos pesos dentro del rango no hay comparación", () => {
    expect(expectedVsReal(days, [])).toBeNull();
    expect(expectedVsReal(days, [{ date: "2026-01-02", weightKg: 80 }])).toBeNull();
    expect(
      expectedVsReal(days, [
        { date: "2025-12-01", weightKg: 80 },
        { date: "2026-01-03", weightKg: 80 },
      ])
    ).toBeNull();
    expect(expectedVsReal([], [{ date: "2026-01-01", weightKg: 80 }, { date: "2026-01-02", weightKg: 80 }])).toBeNull();
  });

  it("un balance negativo da un esperado negativo", () => {
    const low = days.map((d) => ({ ...d, logged: true, calories: 1000 }));
    const result = expectedVsReal(low, [
      { date: "2026-01-01", weightKg: 80 },
      { date: "2026-01-03", weightKg: 79 },
    ])!;
    expect(result.expected).toBeCloseTo(-2000 / 7700, 10); // 2 días × (1000 − 2000)
  });
});

describe("shortDay y longDay", () => {
  it("shortDay: dos letras del día y el número (7 días seguidos de enero de 2026)", () => {
    const labels = ["05", "06", "07", "08", "09", "10", "11"].map((d) => shortDay(`2026-01-${d}`));
    expect(labels).toEqual(["lu 5", "ma 6", "mi 7", "ju 8", "vi 9", "sá 10", "do 11"]);
  });

  it("longDay: día de la semana completo, número y mes abreviado", () => {
    expect(longDay("2026-01-05")).toBe("lunes, 5 ene");
    expect(longDay("2026-12-25")).toBe("viernes, 25 dic");
  });
});

describe("niceMax (máximo 'redondo' para un eje)", () => {
  it.each([
    [420, 500],
    [1300, 2000],
    [1, 1],
    [1.5, 2],
    [2.2, 2.5],
    [2500, 2500],
    [2501, 5000],
    [100, 100],
    [101, 200],
    [999, 1000],
    [25, 25],
    [26, 50],
    [0.3, 0.5],
  ])("%s → %s", (value, expected) => {
    expect(niceMax(value)).toBeCloseTo(expected, 10);
  });

  it("con 0 o negativos devuelve 1", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(-50)).toBe(1);
  });
});
