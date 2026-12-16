import { describe, expect, it } from "vitest";
import {
  calculateCalorieTargets,
  targetForGoal,
  type CalorieInput,
  type CalorieTargets,
} from "@/lib/calories";
import {
  cartesianSize,
  countPairs,
  generatePairwise,
  type Factor,
} from "../../helpers/pairwise";

/*
 * Pruebas PAIRWISE de calculateCalorieTargets
 *
 * PROBLEMA: la función tiene ~25 parámetros. Probar todas las combinaciones es imposible
 * (el modelo de abajo tiene decenas de miles de millones). Los tests de calories.test.ts
 * cambian UN factor a la vez, así que no detectan fallos de INTERACCIÓN entre reglas.
 *
 * SOLUCIÓN: pairwise. Cada par de valores de dos factores cualesquiera aparece al menos una vez.
 *
 * PROBLEMA DEL ORÁCULO: con tantos casos no se puede calcular a mano cada resultado. En su lugar
 * se verifican INVARIANTES: reglas de negocio que deben cumplirse en CUALQUIER combinación.
 * Si una se rompe, el reporte lista los casos exactos que la violan.
 *
 * Los valores concretos calculados a mano para interacciones específicas están al final.
 */

// ---------------------------------------------------------------------------------------------
// 1. Modelo: factores y sus valores (clases de equivalencia + valores límite)
// ---------------------------------------------------------------------------------------------

interface Level {
  label: string;
  patch: Partial<CalorieInput>;
}
const lv = (label: string, patch: Partial<CalorieInput> = {}): Level => ({ label, patch });

const MODEL: Factor<Level>[] = [
  { name: "sexo", values: [lv("hombre", { sex: "MALE" }), lv("mujer", { sex: "FEMALE" })] },
  {
    name: "objetivo",
    values: [
      lv("déficit", { goal: "DEFICIT" }),
      lv("mantenimiento", { goal: "MAINTENANCE" }),
      lv("superávit", { goal: "SURPLUS" }),
    ],
  },
  {
    name: "modo",
    values: [lv("simple", { activityMode: "SIMPLE" }), lv("detallado", { activityMode: "DETAILED" })],
  },
  {
    name: "nivel",
    values: [
      lv("sedentario", { activityLevel: "SEDENTARY" }),
      lv("ligero", { activityLevel: "LIGHT" }),
      lv("moderado", { activityLevel: "MODERATE" }),
      lv("activo", { activityLevel: "ACTIVE" }),
    ],
  },
  {
    name: "trabajo",
    values: [
      lv("trab-sedentario", { jobActivity: "SEDENTARY" }),
      lv("trab-moderado", { jobActivity: "MODERATE" }),
      lv("trab-pesado", { jobActivity: "HEAVY" }),
    ],
  },
  {
    name: "pasos",
    values: [
      lv("sin-pasos"),
      lv("3000-pasos", { dailySteps: 3000 }), // línea base
      lv("12000-pasos", { dailySteps: 12000 }),
      lv("50000-pasos", { dailySteps: 50000 }), // sobre el tope de 30000
    ],
  },
  {
    name: "entreno",
    values: [
      lv("sin-entreno"),
      lv("fuerza-3x60", { workoutsPerWeek: 3, workoutMinutes: 60, workoutType: "STRENGTH" }),
      lv("hiit-6x120", { workoutsPerWeek: 6, workoutMinutes: 120, workoutType: "HIIT" }),
    ],
  },
  {
    name: "peso",
    values: [lv("50kg", { weightKg: 50 }), lv("80kg", { weightKg: 80 }), lv("120kg", { weightKg: 120 })],
  },
  {
    name: "edad",
    values: [lv("18a", { age: 18 }), lv("30a", { age: 30 }), lv("70a", { age: 70 })],
  },
  {
    name: "altura",
    values: [lv("150cm", { heightCm: 150 }), lv("175cm", { heightCm: 175 }), lv("200cm", { heightCm: 200 })],
  },
  {
    name: "fórmula",
    values: [
      lv("AUTO", { bmrFormula: "AUTO" }),
      lv("MIFFLIN", { bmrFormula: "MIFFLIN" }),
      lv("HARRIS", { bmrFormula: "HARRIS_BENEDICT" }),
      lv("KATCH", { bmrFormula: "KATCH_MCARDLE" }),
    ],
  },
  {
    name: "grasa",
    values: [
      lv("sin-grasa"),
      lv("grasa-manual-20", { bodyFatPct: 20 }),
      lv("medidas", { neckCm: 36, waistCm: 85, hipCm: 95 }),
    ],
  },
  {
    name: "tiroides",
    values: [
      lv("tiroides-normal", { thyroidCondition: "NONE" }),
      lv("hipotiroidismo", { thyroidCondition: "HYPOTHYROID" }),
      lv("hipertiroidismo", { thyroidCondition: "HYPERTHYROID" }),
    ],
  },
  {
    name: "estado",
    // Se incluye también en hombres a propósito: el código debe ignorarlo (dato incoherente).
    values: [
      lv("sin-estado", { physiologicalState: "NONE" }),
      lv("embarazo-T2", { physiologicalState: "PREGNANT_T2" }),
      lv("lactancia", { physiologicalState: "LACTATING" }),
    ],
  },
  {
    name: "ajuste",
    values: [
      lv("ajuste-defecto"),
      lv("15%", { adjustmentPct: 15 }),
      lv("40%", { adjustmentPct: 40 }), // fuerza el piso en muchos perfiles
      lv("ritmo-0.5kg", { weeklyRateKg: 0.5 }),
      lv("ritmo-1.5kg", { weeklyRateKg: 1.5 }), // extremo: 1650 kcal/día
    ],
  },
  {
    name: "adaptativo",
    values: [
      lv("sin-adaptativo"),
      lv("obs-1500", { observedTdee: 1500 }), // normalmente bajo el rango
      lv("obs-2500", { observedTdee: 2500 }),
      lv("obs-6000", { observedTdee: 6000 }), // normalmente sobre el rango
    ],
  },
  {
    name: "objetivo-peso",
    values: [lv("sin-peso-objetivo"), lv("objetivo-70kg", { targetWeightKg: 70 }), lv("objetivo-90kg", { targetWeightKg: 90 })],
  },
  {
    name: "macros",
    values: [
      lv("equilibrado", { macroPreset: "BALANCED" }),
      lv("alta-proteína", { macroPreset: "HIGH_PROTEIN" }),
      lv("low-carb", { macroPreset: "LOW_CARB" }),
      lv("custom-4g/kg", { macroPreset: "CUSTOM", proteinPerKg: 4 }), // fuerza carbohidratos en 0
    ],
  },
  {
    name: "clima",
    values: [
      lv("templado", { climate: "TEMPERATE" }),
      lv("caluroso", { climate: "HOT" }),
      lv("frío", { climate: "COLD" }),
    ],
  },
];

interface Case {
  n: number;
  ctx: string;
  input: CalorieInput;
}

const cases: Case[] = generatePairwise(MODEL).map((indices, n) => {
  const levels = indices.map((valueIndex, i) => MODEL[i].values[valueIndex] as Level);
  const input = Object.assign({}, ...levels.map((l) => l.patch)) as CalorieInput;
  return { n: n + 1, ctx: `#${n + 1} ${levels.map((l) => l.label).join(" | ")}`, input };
});

// Se congela la entrada: si la función la modificara, el test fallaría al instante.
const results = cases.map((c) => ({ ...c, result: calculateCalorieTargets(Object.freeze({ ...c.input })) }));

// ---------------------------------------------------------------------------------------------
// 2. Oráculo: invariantes que deben cumplirse en toda combinación
// ---------------------------------------------------------------------------------------------

const FLOOR = { MALE: 1500, FEMALE: 1200 } as const;
const PHYSIO_EXTRA = { NONE: 0, PREGNANT_T1: 0, PREGNANT_T2: 340, PREGNANT_T3: 452, LACTATING: 330 } as const;

const isPregLact = (i: CalorieInput) =>
  i.sex === "FEMALE" && (i.physiologicalState ?? "NONE") !== "NONE";
const hasWarning = (r: CalorieTargets, text: string) => r.warnings.some((w) => w.includes(text));

type Check = (input: CalorieInput, r: CalorieTargets) => string | null;

const INVARIANTS: { name: string; check: Check }[] = [
  {
    name: "todos los resultados numéricos son finitos (nunca NaN ni Infinity)",
    check: (_i, r) => {
      const values = {
        bmr: r.bmr,
        tdee: r.tdee,
        maintenance: r.maintenanceCalories,
        deficit: r.deficitCalories,
        surplus: r.surplusCalories,
        goal: r.goalCalories,
        protein: r.macros.proteinG,
        fat: r.macros.fatG,
        carbs: r.macros.carbsG,
        water: r.waterMl,
        weekly: r.weeklyChangeKg,
        tef: r.tefKcal,
        steps: r.stepsKcal,
        extra: r.extraKcal,
      };
      const bad = Object.entries(values).filter(([, v]) => !Number.isFinite(v));
      return bad.length ? `no finitos: ${bad.map(([k]) => k).join(", ")}` : null;
    },
  },
  {
    name: "BMR, mantenimiento, meta y agua son positivos; los macros no son negativos",
    check: (_i, r) =>
      r.bmr > 0 &&
      r.maintenanceCalories > 0 &&
      r.goalCalories > 0 &&
      r.waterMl > 0 &&
      r.macros.proteinG >= 0 &&
      r.macros.fatG >= 0 &&
      r.macros.carbsG >= 0
        ? null
        : `valores no positivos: ${JSON.stringify({ bmr: r.bmr, m: r.maintenanceCalories, g: r.goalCalories, macros: r.macros })}`,
  },
  {
    name: "la meta es la que corresponde al objetivo (goalCalories = targetForGoal)",
    check: (i, r) =>
      r.goalCalories === targetForGoal(r, i.goal ?? "MAINTENANCE")
        ? null
        : `goal=${r.goalCalories} vs ${targetForGoal(r, i.goal ?? "MAINTENANCE")}`,
  },
  {
    name: "orden: déficit ≤ mantenimiento ≤ superávit",
    check: (_i, r) =>
      r.deficitCalories <= r.maintenanceCalories && r.maintenanceCalories <= r.surplusCalories
        ? null
        : `${r.deficitCalories} / ${r.maintenanceCalories} / ${r.surplusCalories}`,
  },
  {
    name: "el déficit nunca baja del piso (1500 H / 1200 M) ni del mantenimiento si este es menor",
    check: (i, r) => {
      if (isPregLact(i)) return null; // sin déficit: ver invariante siguiente
      const piso = Math.min(FLOOR[i.sex], r.maintenanceCalories);
      return r.deficitCalories >= piso - 1 ? null : `déficit ${r.deficitCalories} < piso ${piso}`;
    },
  },
  {
    name: "embarazo/lactancia: no hay déficit (déficit = mantenimiento)",
    check: (i, r) =>
      !isPregLact(i) || r.deficitCalories === r.maintenanceCalories
        ? null
        : `déficit ${r.deficitCalories} ≠ mantenimiento ${r.maintenanceCalories}`,
  },
  {
    name: "el extra por estado fisiológico solo aplica a mujeres y coincide con la tabla",
    check: (i, r) => {
      const esperado = i.sex === "FEMALE" ? PHYSIO_EXTRA[i.physiologicalState ?? "NONE"] : 0;
      return r.extraKcal === esperado ? null : `extra ${r.extraKcal} ≠ ${esperado}`;
    },
  },
  {
    name: "adaptativo: el mantenimiento queda dentro de ±25 % de la fórmula (o es la fórmula)",
    check: (i, r) => {
      const formula = calculateCalorieTargets({ ...i, observedTdee: null }).maintenanceCalories;
      if (i.observedTdee == null) {
        return r.maintenanceSource === "formula" && r.maintenanceCalories === formula
          ? null
          : `sin dato observado debería ser la fórmula (${formula}), es ${r.maintenanceCalories}`;
      }
      const min = Math.floor(formula * 0.75) - 1;
      const max = Math.ceil(formula * 1.25) + 1;
      return r.maintenanceSource === "adaptive" &&
        r.maintenanceCalories >= min &&
        r.maintenanceCalories <= max
        ? null
        : `mantenimiento ${r.maintenanceCalories} fuera de [${min}, ${max}] (fórmula ${formula})`;
    },
  },
  {
    name: "macros: con carbohidratos > 0 la energía suma la meta (±9 kcal); con 0 nunca queda por debajo",
    check: (_i, r) => {
      const kcal = r.macros.proteinG * 4 + r.macros.carbsG * 4 + r.macros.fatG * 9;
      if (r.macros.carbsG > 0) {
        return Math.abs(kcal - r.goalCalories) <= 9 ? null : `energía ${kcal} vs meta ${r.goalCalories}`;
      }
      return kcal >= r.goalCalories - 9 ? null : `carbs=0 pero energía ${kcal} < meta ${r.goalCalories}`;
    },
  },
  {
    name: "el aviso de 'reduce la proteína' implica carbohidratos en 0",
    check: (_i, r) =>
      !hasWarning(r, "reduce la proteína por kg") || r.macros.carbsG === 0
        ? null
        : `aviso presente pero carbs=${r.macros.carbsG}`,
  },
  {
    name: "agua: múltiplo de 50 ml y al menos 35 ml/kg",
    check: (i, r) =>
      r.waterMl % 50 === 0 && r.waterMl >= i.weightKg * 35 - 25 ? null : `agua ${r.waterMl} ml (peso ${i.weightKg})`,
  },
  {
    name: "el cambio de peso semanal tiene el signo del objetivo",
    check: (i, r) => {
      const goal = i.goal ?? "MAINTENANCE";
      if (goal === "DEFICIT") return r.weeklyChangeKg <= 0 ? null : `déficit con cambio ${r.weeklyChangeKg}`;
      if (goal === "SURPLUS") return r.weeklyChangeKg >= 0 ? null : `superávit con cambio ${r.weeklyChangeKg}`;
      return Math.abs(r.weeklyChangeKg) < 0.005 ? null : `mantenimiento con cambio ${r.weeklyChangeKg}`;
    },
  },
  {
    name: "semanas hasta el objetivo: null o ≥ 0; y sin peso objetivo no hay semanas ni aviso",
    check: (i, r) => {
      if (r.weeksToTarget != null && !(r.weeksToTarget >= 0)) return `semanas ${r.weeksToTarget}`;
      if (i.targetWeightKg == null && (r.weeksToTarget !== null || hasWarning(r, "peso objetivo"))) {
        return "hay semanas o aviso sin peso objetivo";
      }
      return null;
    },
  },
  {
    name: "aviso 'bajo el metabolismo basal' ⇔ déficit, sin embarazo/lactancia y meta < BMR",
    check: (i, r) => {
      const warned = hasWarning(r, "metabolismo basal");
      const eligible = (i.goal ?? "MAINTENANCE") === "DEFICIT" && !isPregLact(i);
      if (warned && !eligible) return "aviso fuera de un déficit normal";
      if (eligible && r.goalCalories < r.bmr && !warned) return `meta ${r.goalCalories} < BMR ${r.bmr} sin aviso`;
      return null;
    },
  },
  {
    name: "aviso de piso solo con objetivo déficit y sin embarazo/lactancia",
    check: (i, r) =>
      !hasWarning(r, "limitó a") || ((i.goal ?? "MAINTENANCE") === "DEFICIT" && !isPregLact(i))
        ? null
        : "aviso de piso fuera de un déficit normal",
  },
  {
    name: "aviso de embarazo ⇔ objetivo déficit en mujer embarazada o lactante",
    check: (i, r) => {
      const warned = hasWarning(r, "embarazo o la lactancia");
      const esperado = (i.goal ?? "MAINTENANCE") === "DEFICIT" && isPregLact(i);
      return warned === esperado ? null : `aviso=${warned}, esperado=${esperado}`;
    },
  },
  {
    name: "la fórmula usada es coherente con la pedida y con los datos de grasa",
    check: (i, r) => {
      const pedida = i.bmrFormula ?? "AUTO";
      if (pedida === "MIFFLIN") return r.bmrFormulaUsed === "MIFFLIN" ? null : `usada ${r.bmrFormulaUsed}`;
      if (pedida === "HARRIS_BENEDICT") return r.bmrFormulaUsed === "HARRIS_BENEDICT" ? null : `usada ${r.bmrFormulaUsed}`;
      const hayGrasa = r.bodyFatPct != null;
      const esperada = hayGrasa ? "KATCH_MCARDLE" : "MIFFLIN";
      if (r.bmrFormulaUsed !== esperada) return `usada ${r.bmrFormulaUsed}, esperada ${esperada}`;
      const avisoKatch = hasWarning(r, "Katch-McArdle requiere");
      const debeAvisar = pedida === "KATCH_MCARDLE" && !hayGrasa;
      return avisoKatch === debeAvisar ? null : `aviso Katch=${avisoKatch}, esperado=${debeAvisar}`;
    },
  },
  {
    name: "la masa magra existe si y solo si hay % de grasa",
    check: (_i, r) => ((r.bodyFatPct == null) === (r.leanMassKg == null) ? null : "grasa y masa magra inconsistentes"),
  },
  {
    name: "es una función pura: la misma entrada da exactamente la misma salida",
    check: (i, r) =>
      JSON.stringify(calculateCalorieTargets({ ...i })) === JSON.stringify(r) ? null : "resultados distintos",
  },
];

// ---------------------------------------------------------------------------------------------
// 3. Tests
// ---------------------------------------------------------------------------------------------

describe("Pairwise · modelo", () => {
  it("cubre todos los pares con una fracción mínima del producto cartesiano", () => {
    const pares = countPairs(MODEL);
    const completo = cartesianSize(MODEL);

    // Informe para el lector: se ve al correr con --reporter=verbose
    console.info(
      `Pairwise: ${MODEL.length} factores · ${pares} pares · ${cases.length} casos ` +
        `(producto cartesiano completo: ${completo.toLocaleString("es")})`
    );

    expect(cases.length).toBeGreaterThan(0);
    expect(cases.length).toBeLessThan(500);
    expect(cases.length / completo).toBeLessThan(1e-6);
  });
});

describe("Pairwise · invariantes sobre cada combinación", () => {
  it.each(INVARIANTS)("$name", ({ check }) => {
    const violations = results
      .map(({ ctx, input, result }) => ({ ctx, error: check(input, result) }))
      .filter((v) => v.error !== null)
      .map((v) => `${v.ctx} → ${v.error}`);

    // Si falla, el reporte muestra exactamente qué combinaciones violan la regla.
    expect(violations).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// 4. Interacciones específicas con valor calculado a mano
//    (las lagunas detectadas tras calories.test.ts: cada regla probada junto a otra)
// ---------------------------------------------------------------------------------------------

const base: CalorieInput = {
  sex: "MALE",
  age: 30,
  heightCm: 175,
  weightKg: 80,
  activityLevel: "SEDENTARY",
  activityMode: "SIMPLE",
  goal: "DEFICIT",
};
// Hombre base: BMR 1748.75 · mantenimiento 2098.5.  Mujer base: BMR 1582.75 · mantenimiento 1899.3.

describe("Interacciones entre reglas (valores calculados a mano)", () => {
  it("ritmo semanal × piso: un ritmo agresivo se corta en el piso y el cambio real es menor al pedido", () => {
    // Ritmo 1 kg/sem = 1100 kcal/día → 2098.5 − 1100 = 998.5 → sube al piso 1500.
    // Cambio real: (1500 − 2098.5) · 7 / 7700 = −0.544 kg/sem, no −1.
    const r = calculateCalorieTargets({ ...base, weeklyRateKg: 1 });

    expect(r.goalCalories).toBe(1500);
    expect(r.weeklyChangeKg).toBe(-0.54);
    expect(r.warnings).toEqual(expect.arrayContaining([expect.stringContaining("limitó a 1500 kcal")]));
  });

  it("ritmo semanal × embarazo: el ritmo se ignora y la meta es el mantenimiento", () => {
    // Mantenimiento mujer embarazada T3: 1899.3 + 452 = 2351.3
    const r = calculateCalorieTargets({
      ...base,
      sex: "FEMALE",
      physiologicalState: "PREGNANT_T3",
      weeklyRateKg: 0.5,
    });

    expect(r.goalCalories).toBe(2351);
    expect(r.weeklyChangeKg).toBe(0);
    expect(r.warnings).toEqual(expect.arrayContaining([expect.stringContaining("embarazo o la lactancia")]));
  });

  it("adaptativo × embarazo: el rango ±25 % se calcula sobre el mantenimiento CON el extra incluido", () => {
    // Fórmula con extra = 2351.3 → mínimo del rango = 2351.3 · 0.75 = 1763.475. Observado 1600 se sube a ese mínimo.
    const r = calculateCalorieTargets({
      ...base,
      sex: "FEMALE",
      goal: "MAINTENANCE",
      physiologicalState: "PREGNANT_T3",
      observedTdee: 1600,
    });

    expect(r.maintenanceSource).toBe("adaptive");
    expect(r.maintenanceCalories).toBe(1763);
  });

  it("tiroides × Katch-McArdle: el factor de tiroides se aplica sobre cualquier fórmula", () => {
    // Katch con 20 % de grasa = 370 + 21.6 · 80 · 0.8 = 1752.4; hipotiroidismo × 0.95 = 1664.78
    const r = calculateCalorieTargets({
      ...base,
      bmrFormula: "KATCH_MCARDLE",
      bodyFatPct: 20,
      thyroidCondition: "HYPOTHYROID",
    });

    expect(r.bmrFormulaUsed).toBe("KATCH_MCARDLE");
    expect(r.bmr).toBe(1665);
  });

  it("agua: clima caluroso + lactancia + ejercicio se acumulan", () => {
    // 80 kg · 35 = 2800; ejercicio moderado 3×60 → 214.29; calor +500; lactancia +700 → 4214.29 → 4200
    const r = calculateCalorieTargets({
      ...base,
      sex: "FEMALE",
      activityLevel: "MODERATE",
      workoutMinutes: 60,
      climate: "HOT",
      physiologicalState: "LACTATING",
    });

    expect(r.waterMl).toBe(4200);
  });

  it("superávit con peso objetivo mayor: calcula las semanas estimadas", () => {
    // Superávit por defecto 2308.35 → +209.85 kcal/día → 0.19077 kg/sem. 5 kg / 0.19077 = 26.2 semanas
    const r = calculateCalorieTargets({ ...base, goal: "SURPLUS", targetWeightKg: 85 });

    expect(r.weeksToTarget).toBe(26.2);
    expect(r.warnings).not.toEqual(expect.arrayContaining([expect.stringContaining("peso objetivo")]));
  });
});
