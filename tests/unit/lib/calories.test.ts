import { describe, expect, it } from "vitest";
import {
  calculateCalorieTargets,
  estimateBodyFatNavy,
  resolveBodyFat,
  targetForGoal,
  type CalorieInput,
  type CalorieTargets,
} from "@/lib/calories";

/*
 * Pruebas unitarias de src/lib/calories.ts
 *
 * Convenciones de este archivo:
 *  - Todos los valores esperados se calcularon A MANO a partir de la fórmula, nunca copiando
 *    lo que devolvió el código. Si el test se escribiera con la salida del código, solo
 *    comprobaría que el código es igual a sí mismo.
 *  - Los redondeos importan: el resultado final usa Math.round, que redondea el .5 hacia arriba.
 *  - Cada bloque indica la técnica de diseño de casos que aplica.
 */

// Perfil base: hombre de 30 años, 175 cm, 80 kg, modo simple, objetivo déficit.
//   BMR (Mifflin)        = 10·80 + 6.25·175 − 5·30 + 5 = 1748.75
//   Mantenimiento (×1.2) = 2098.5
// Cada test parte de aquí y cambia solo lo que quiere probar.
const baseInput: CalorieInput = {
  sex: "MALE",
  age: 30,
  heightCm: 175,
  weightKg: 80,
  activityLevel: "SEDENTARY",
  activityMode: "SIMPLE",
  goal: "DEFICIT",
};

// Mujer con el mismo resto de datos. BMR = 800 + 1093.75 − 150 − 161 = 1582.75; mantenimiento = 1899.3
const femaleInput: CalorieInput = { ...baseInput, sex: "FEMALE" };

const calc = (overrides: Partial<CalorieInput> = {}): CalorieTargets =>
  calculateCalorieTargets({ ...baseInput, ...overrides });

const calcFemale = (overrides: Partial<CalorieInput> = {}): CalorieTargets =>
  calculateCalorieTargets({ ...femaleInput, ...overrides });

// Matcher: "la lista contiene un texto que incluya ...". Evita atar el test al mensaje completo.
const containing = (text: string) => expect.arrayContaining([expect.stringContaining(text)]);

// ---------------------------------------------------------------------------------------------
describe("BMR · elección de fórmula", () => {
  // Técnica: tabla de decisión (fórmula pedida × datos disponibles → fórmula usada).
  it.each([
    {
      caso: "Mifflin, hombre",
      input: baseInput,
      bmr: 1749, // 1748.75
      used: "MIFFLIN",
    },
    {
      caso: "Mifflin pedido explícitamente ignora el % de grasa",
      input: { ...baseInput, bmrFormula: "MIFFLIN" as const, bodyFatPct: 20 },
      bmr: 1749,
      used: "MIFFLIN",
    },
    {
      caso: "Mifflin, mujer",
      input: femaleInput,
      bmr: 1583, // 1582.75
      used: "MIFFLIN",
    },
    {
      caso: "Harris-Benedict, hombre",
      input: { ...baseInput, bmrFormula: "HARRIS_BENEDICT" as const },
      bmr: 1830, // 88.362 + 1071.76 + 839.825 − 170.31 = 1829.637
      used: "HARRIS_BENEDICT",
    },
    {
      caso: "Harris-Benedict, mujer",
      input: { ...femaleInput, bmrFormula: "HARRIS_BENEDICT" as const },
      bmr: 1600, // 447.593 + 739.76 + 542.15 − 129.9 = 1599.603
      used: "HARRIS_BENEDICT",
    },
    {
      caso: "Katch-McArdle con 20 % de grasa",
      input: { ...baseInput, bmrFormula: "KATCH_MCARDLE" as const, bodyFatPct: 20 },
      bmr: 1752, // 370 + 21.6 · 80 · 0.8 = 1752.4
      used: "KATCH_MCARDLE",
    },
    {
      caso: "AUTO con % de grasa → Katch-McArdle",
      input: { ...baseInput, bmrFormula: "AUTO" as const, bodyFatPct: 20 },
      bmr: 1752,
      used: "KATCH_MCARDLE",
    },
    {
      caso: "AUTO sin % de grasa → Mifflin",
      input: { ...baseInput, bmrFormula: "AUTO" as const },
      bmr: 1749,
      used: "MIFFLIN",
    },
    {
      caso: "Harris-Benedict ignora el % de grasa aunque exista",
      input: { ...baseInput, bmrFormula: "HARRIS_BENEDICT" as const, bodyFatPct: 20 },
      bmr: 1830,
      used: "HARRIS_BENEDICT",
    },
  ])("$caso", ({ input, bmr, used }) => {
    const result = calculateCalorieTargets(input);

    expect(result.bmr).toBe(bmr);
    expect(result.bmrFormulaUsed).toBe(used);
  });

  it("Katch-McArdle sin datos de grasa cae a Mifflin y lo avisa", () => {
    const result = calc({ bmrFormula: "KATCH_MCARDLE" });

    expect(result.bmrFormulaUsed).toBe("MIFFLIN");
    expect(result.bmr).toBe(1749);
    expect(result.warnings).toEqual(containing("Katch-McArdle requiere"));
  });

  it("AUTO sin datos de grasa cae a Mifflin SIN aviso (no fue una petición explícita)", () => {
    const result = calc({ bmrFormula: "AUTO" });

    expect(result.warnings).not.toEqual(containing("Katch-McArdle"));
  });

  it("usa la grasa estimada (Navy) cuando AUTO tiene cuello y cintura", () => {
    // Solo verifica el FLUJO (qué fórmula se elige y de dónde sale el dato), no el valor
    // numérico: el valor de Navy tiene un defecto conocido, ver el bloque siguiente.
    const result = calc({ bmrFormula: "AUTO", neckCm: 38, waistCm: 90 });

    expect(result.bodyFatSource).toBe("estimated");
    expect(result.bodyFatPct).not.toBeNull();
    expect(result.bmrFormulaUsed).toBe("KATCH_MCARDLE");
  });

  it("calcula la masa magra a partir del % de grasa manual", () => {
    const result = calc({ bodyFatPct: 20 });

    expect(result.bodyFatSource).toBe("manual");
    expect(result.leanMassKg).toBe(64); // 80 · (1 − 0.20)
  });

  it("sin datos de grasa no hay masa magra ni origen del dato", () => {
    const result = calc();

    expect(result.bodyFatPct).toBeNull();
    expect(result.bodyFatSource).toBeNull();
    expect(result.leanMassKg).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("estimateBodyFatNavy / resolveBodyFat", () => {
  // Técnica: particiones de equivalencia sobre los datos de entrada (completos / incompletos / inválidos).
  const male = { sex: "MALE" as const, heightCm: 175 };
  const female = { sex: "FEMALE" as const, heightCm: 165 };

  it.each([
    { caso: "hombre sin cuello", input: { ...male, waistCm: 90 } },
    { caso: "hombre sin cintura", input: { ...male, neckCm: 38 } },
    { caso: "hombre con cintura igual al cuello (logaritmo de 0)", input: { ...male, neckCm: 90, waistCm: 90 } },
    { caso: "hombre con cintura menor al cuello", input: { ...male, neckCm: 95, waistCm: 90 } },
    { caso: "mujer sin cadera", input: { ...female, neckCm: 32, waistCm: 75 } },
    { caso: "sin altura", input: { sex: "MALE" as const, heightCm: 0, neckCm: 38, waistCm: 90 } },
  ])("devuelve null con datos insuficientes o imposibles: $caso", ({ input }) => {
    expect(estimateBodyFatNavy(input)).toBeNull();
  });

  // Los valores numéricos de la estimación (y la regresión del defecto de unidades cm/pulgadas,
  // corregido en el PR #36) están en body-fat.test.ts. Aquí solo se prueban los casos límite.

  it("acota el resultado al rango 3 %–60 %", () => {
    // Cintura enorme → la fórmula daría un valor absurdo; se limita a 60.
    expect(estimateBodyFatNavy({ ...male, neckCm: 30, waistCm: 400 })).toBe(60);
    // Cintura apenas mayor al cuello → valor negativo; se limita a 3.
    expect(estimateBodyFatNavy({ ...male, neckCm: 40, waistCm: 41 })).toBe(3);
  });

  it("el % manual tiene prioridad sobre el estimado", () => {
    const result = resolveBodyFat({ ...baseInput, bodyFatPct: 15, neckCm: 38, waistCm: 90 });

    expect(result).toEqual({ pct: 15, source: "manual" });
  });

  it("un % manual de 0 se ignora y se usa el estimado", () => {
    const result = resolveBodyFat({ ...baseInput, bodyFatPct: 0, neckCm: 38, waistCm: 90 });

    expect(result.source).toBe("estimated");
  });
});

// ---------------------------------------------------------------------------------------------
describe("TDEE · modo simple vs. detallado", () => {
  it("en modo simple el mantenimiento es BMR × 1.2, sin importar el nivel de actividad", () => {
    // Regla de negocio confirmada: el ejercicio se suma el día que se marca en "Hoy",
    // no entra en la meta base.
    const sedentary = calc({ activityLevel: "SEDENTARY" });
    const active = calc({ activityLevel: "ACTIVE" });

    // 1748.75 × 1.2 = 2098.5 exacto; Math.round lo redondea hacia arriba.
    expect(sedentary.maintenanceCalories).toBe(2099);
    expect(active.maintenanceCalories).toBe(sedentary.maintenanceCalories);
  });

  // Técnica: tabla de decisión sobre el multiplicador por actividad laboral (BMR 1748.75).
  it.each([
    { job: "SEDENTARY", tdee: 2099 }, // × 1.2  = 2098.5
    { job: "LIGHT", tdee: 2273 }, //     × 1.3  = 2273.375
    { job: "MODERATE", tdee: 2448 }, //  × 1.4  = 2448.25
    { job: "HEAVY", tdee: 2711 }, //     × 1.55 = 2710.5625
  ] as const)("modo detallado, trabajo $job → TDEE $tdee", ({ job, tdee }) => {
    const result = calc({ activityMode: "DETAILED", jobActivity: job });

    expect(result.tdee).toBe(tdee);
  });

  it("modo detallado sin actividad laboral indicada asume sedentaria (× 1.2)", () => {
    const result = calc({ activityMode: "DETAILED" });

    expect(result.tdee).toBe(2099);
  });

  // Técnica: análisis de valores límite sobre los pasos diarios (línea base 3000, tope 30000).
  it.each([
    { pasos: 1000, stepsKcal: 0, nota: "por debajo de la línea base no resta" },
    { pasos: 3000, stepsKcal: 0, nota: "justo en la línea base" },
    { pasos: 3001, stepsKcal: 0, nota: "un paso sobre la base: 1·0.00057·80 = 0.05 → 0" },
    { pasos: 10000, stepsKcal: 319, nota: "(10000−3000)·0.00057·80 = 319.2" },
    { pasos: 30000, stepsKcal: 1231, nota: "en el tope: 27000·0.00057·80 = 1231.2" },
    { pasos: 50000, stepsKcal: 1231, nota: "sobre el tope se limita a 30000" },
  ])("pasos $pasos → $stepsKcal kcal ($nota)", ({ pasos, stepsKcal }) => {
    const result = calc({
      activityMode: "DETAILED",
      jobActivity: "LIGHT",
      dailySteps: pasos,
    });

    expect(result.stepsKcal).toBe(stepsKcal);
  });

  it("los pasos suman al TDEE sobre el multiplicador laboral", () => {
    // 1748.75 × 1.3 + 319.2 = 2592.575
    const result = calc({ activityMode: "DETAILED", jobActivity: "LIGHT", dailySteps: 10000 });

    expect(result.tdee).toBe(2593);
  });

  it("en modo simple los pasos se ignoran", () => {
    const result = calc({ activityMode: "SIMPLE", dailySteps: 20000 });

    expect(result.stepsKcal).toBe(0);
    expect(result.tdee).toBe(2099);
  });

  it("el entrenamiento regular NO entra en la meta base, pero se avisa en una nota", () => {
    // Regla de negocio confirmada: se suma el día que se marca en "Hoy".
    const sinEntreno = calc({ activityMode: "DETAILED" });
    const conEntreno = calc({
      activityMode: "DETAILED",
      workoutsPerWeek: 3,
      workoutMinutes: 60,
      workoutType: "STRENGTH",
    });

    expect(conEntreno.maintenanceCalories).toBe(sinEntreno.maintenanceCalories);
    expect(conEntreno.notes).toEqual(containing("no están incluidos"));
    expect(sinEntreno.notes).not.toEqual(containing("no están incluidos"));
  });
});

// ---------------------------------------------------------------------------------------------
describe("Ajustes fisiológicos", () => {
  it.each([
    { condition: "NONE", bmr: 1749 },
    { condition: "HYPOTHYROID", bmr: 1661 }, // 1748.75 × 0.95 = 1661.3125
    { condition: "HYPERTHYROID", bmr: 1836 }, // 1748.75 × 1.05 = 1836.1875
  ] as const)("tiroides $condition → BMR $bmr", ({ condition, bmr }) => {
    expect(calc({ thyroidCondition: condition }).bmr).toBe(bmr);
  });

  it("con tiroides agrega una nota de que es una aproximación; sin tiroides no", () => {
    expect(calc({ thyroidCondition: "HYPOTHYROID" }).notes).toEqual(containing("tiroides"));
    expect(calc({ thyroidCondition: "NONE" }).notes).not.toEqual(containing("tiroides"));
  });

  // Técnica: tabla de decisión estado fisiológico → kcal extra (mujer, mantenimiento base 1899.3).
  it.each([
    { state: "NONE", extra: 0, maintenance: 1899 },
    { state: "PREGNANT_T1", extra: 0, maintenance: 1899 },
    { state: "PREGNANT_T2", extra: 340, maintenance: 2239 }, // 1899.3 + 340 = 2239.3
    { state: "PREGNANT_T3", extra: 452, maintenance: 2351 }, // 1899.3 + 452 = 2351.3
    { state: "LACTATING", extra: 330, maintenance: 2229 }, //   1899.3 + 330 = 2229.3
  ] as const)("mujer $state → +$extra kcal", ({ state, extra, maintenance }) => {
    const result = calcFemale({ physiologicalState: state, goal: "MAINTENANCE" });

    expect(result.extraKcal).toBe(extra);
    expect(result.maintenanceCalories).toBe(maintenance);
  });

  it("el estado de embarazo/lactancia no aplica a un perfil masculino", () => {
    // Evita que un dato inconsistente (p. ej. un cambio de sexo en el perfil) altere la meta.
    const result = calc({ physiologicalState: "PREGNANT_T3" });

    expect(result.extraKcal).toBe(0);
    expect(result.maintenanceCalories).toBe(2099);
  });
});

// ---------------------------------------------------------------------------------------------
describe("Meta calórica · prioridad entre ritmo semanal, % de ajuste y valor por defecto", () => {
  /*
   * REGLA CONFIRMADA: ritmo semanal (kg) > % de ajuste > 20 % déficit / 10 % superávit por defecto.
   * Técnica: tabla de decisión. Mantenimiento base = 2098.5.
   */
  it.each([
    {
      caso: "sin ritmo ni %: usa 20 % de déficit y 10 % de superávit",
      input: {},
      deficit: 1679, // 2098.5 × 0.80 = 1678.8
      surplus: 2308, // 2098.5 × 1.10 = 2308.35
    },
    {
      caso: "solo % de ajuste (15 %)",
      input: { adjustmentPct: 15 },
      deficit: 1784, // 2098.5 × 0.85 = 1783.725
      surplus: 2413, // 2098.5 × 1.15 = 2413.275
    },
    {
      caso: "solo ritmo semanal (0.5 kg/semana = 550 kcal/día)",
      input: { weeklyRateKg: 0.5 },
      deficit: 1549, // 2098.5 − 550 = 1548.5 → redondea hacia arriba
      surplus: 2649, // 2098.5 + 550 = 2648.5
    },
    {
      caso: "ritmo y % a la vez: gana el ritmo",
      input: { weeklyRateKg: 0.5, adjustmentPct: 15 },
      deficit: 1549,
      surplus: 2649,
    },
  ])("$caso", ({ input, deficit, surplus }) => {
    const result = calc(input);

    expect(result.deficitCalories).toBe(deficit);
    expect(result.surplusCalories).toBe(surplus);
  });

  // Técnica: partición de valores inválidos. Un ajuste "no válido" se trata como no informado.
  it.each([
    { caso: "% = 0", input: { adjustmentPct: 0 } },
    { caso: "% negativo", input: { adjustmentPct: -10 } },
    { caso: "% null", input: { adjustmentPct: null } },
    { caso: "ritmo = 0", input: { weeklyRateKg: 0 } },
    { caso: "ritmo negativo", input: { weeklyRateKg: -0.5 } },
    { caso: "ritmo null", input: { weeklyRateKg: null } },
  ])("valor inválido ($caso) vuelve al 20 % por defecto", ({ input }) => {
    expect(calc(input).deficitCalories).toBe(1679);
  });

  it("un ritmo inválido no bloquea al % de ajuste válido", () => {
    const result = calc({ weeklyRateKg: 0, adjustmentPct: 15 });

    expect(result.deficitCalories).toBe(1784);
  });

  it.each([
    { goal: "DEFICIT", goalCalories: 1679 },
    { goal: "MAINTENANCE", goalCalories: 2099 }, // 2098.5
    { goal: "SURPLUS", goalCalories: 2308 },
  ] as const)("el objetivo $goal elige la meta $goalCalories", ({ goal, goalCalories }) => {
    const result = calc({ goal });

    expect(result.goalCalories).toBe(goalCalories);
  });

  it("sin objetivo informado asume mantenimiento", () => {
    const result = calc({ goal: undefined });

    expect(result.goalCalories).toBe(2099);
  });

  it("calcula el cambio de peso semanal estimado (7700 kcal ≈ 1 kg)", () => {
    // (1678.8 − 2098.5) · 7 / 7700 = −0.3815
    expect(calc().weeklyChangeKg).toBe(-0.38);
    // Ritmo pedido de 0.5 kg → el cambio resultante es exactamente −0.5
    expect(calc({ weeklyRateKg: 0.5 }).weeklyChangeKg).toBe(-0.5);
    // Superávit por defecto: (2308.35 − 2098.5) · 7 / 7700 = 0.1908
    expect(calc({ goal: "SURPLUS" }).weeklyChangeKg).toBe(0.19);
    expect(calc({ goal: "MAINTENANCE" }).weeklyChangeKg).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
describe("Meta calórica · piso mínimo de seguridad", () => {
  /*
   * Piso: 1500 kcal hombres / 1200 kcal mujeres.
   * Técnica: análisis de valores límite. Para tener un mantenimiento "redondo" se usa el TDEE
   * observado (adaptativo): con observedTdee = 2000 el mantenimiento es exactamente 2000, y
   * un % de ajuste de 25 da exactamente 1500 (justo el piso).
   */
  describe("hombre (piso 1500, mantenimiento 2000)", () => {
    const male2000 = { observedTdee: 2000 };

    it.each([
      { pct: 24, deficit: 1520, limitado: false, nota: "sobre el piso" },
      { pct: 25, deficit: 1500, limitado: false, nota: "justo en el piso: no se considera limitado" },
      { pct: 26, deficit: 1500, limitado: true, nota: "bajo el piso: 1480 → se sube a 1500" },
      { pct: 50, deficit: 1500, limitado: true, nota: "muy bajo el piso" },
    ])("ajuste $pct % → $deficit kcal, limitado=$limitado ($nota)", ({ pct, deficit, limitado }) => {
      const result = calc({ ...male2000, adjustmentPct: pct });

      expect(result.deficitCalories).toBe(deficit);
      expect(result.goalCalories).toBe(deficit);
      if (limitado) {
        expect(result.warnings).toEqual(containing("limitó a 1500 kcal"));
      } else {
        expect(result.warnings).not.toEqual(containing("limitó"));
      }
    });
  });

  describe("mujer (piso 1200, mantenimiento 1600)", () => {
    const female1600 = { observedTdee: 1600 };

    it.each([
      { pct: 24, deficit: 1216, limitado: false },
      { pct: 25, deficit: 1200, limitado: false },
      { pct: 26, deficit: 1200, limitado: true }, // 1184 → 1200
    ])("ajuste $pct % → $deficit kcal, limitado=$limitado", ({ pct, deficit, limitado }) => {
      const result = calcFemale({ ...female1600, adjustmentPct: pct });

      expect(result.deficitCalories).toBe(deficit);
      if (limitado) {
        expect(result.warnings).toEqual(containing("limitó a 1200 kcal"));
      } else {
        expect(result.warnings).not.toEqual(containing("limitó"));
      }
    });
  });

  it("el aviso de piso solo aparece si el objetivo es déficit", () => {
    const result = calc({ observedTdee: 2000, adjustmentPct: 30, goal: "MAINTENANCE" });

    expect(result.deficitCalories).toBe(1500); // el valor sí se acota…
    expect(result.warnings).not.toEqual(containing("limitó")); // …pero no se avisa
  });

  it("el piso nunca supera al mantenimiento (persona de gasto muy bajo)", () => {
    // Mujer 60 años, 150 cm, 50 kg: BMR = 500 + 937.5 − 300 − 161 = 976.5; mantenimiento = 1171.8 (< 1200).
    // Piso efectivo = min(1200, 1171.8) = 1171.8 → no se puede bajar de ahí: déficit = mantenimiento.
    const result = calcFemale({ age: 60, heightCm: 150, weightKg: 50 });

    expect(result.maintenanceCalories).toBe(1172);
    expect(result.deficitCalories).toBe(1172);
    expect(result.goalCalories).toBe(1172);
    expect(result.weeklyChangeKg).toBe(0);
    expect(result.warnings).toEqual(containing("limitó a 1172 kcal"));
  });
});

// ---------------------------------------------------------------------------------------------
describe("Avisos de seguridad · déficit bajo el metabolismo basal", () => {
  // REGLA CONFIRMADA: con el 20 % por defecto es habitual caer bajo el BMR, y es aceptable
  // siempre que el aviso se muestre.
  it("el déficit por defecto queda bajo el BMR y avisa (1679 < 1749)", () => {
    const result = calc();

    expect(result.goalCalories).toBeLessThan(result.bmr);
    expect(result.warnings).toEqual(containing("metabolismo basal"));
  });

  it("un déficit suave (10 %) queda sobre el BMR y no avisa (1889 > 1749)", () => {
    const result = calc({ adjustmentPct: 10 });

    expect(result.goalCalories).toBe(1889); // 2098.5 × 0.9 = 1888.65
    expect(result.warnings).not.toEqual(containing("metabolismo basal"));
  });

  it("con objetivo de mantenimiento o superávit no se evalúa", () => {
    expect(calc({ goal: "MAINTENANCE" }).warnings).not.toEqual(containing("metabolismo basal"));
    expect(calc({ goal: "SURPLUS" }).warnings).not.toEqual(containing("metabolismo basal"));
  });
});

// ---------------------------------------------------------------------------------------------
describe("Embarazo y lactancia · sin déficit", () => {
  it.each(["PREGNANT_T1", "PREGNANT_T2", "PREGNANT_T3", "LACTATING"] as const)(
    "%s con objetivo déficit: la meta es el mantenimiento y se avisa",
    (state) => {
      const result = calcFemale({ physiologicalState: state, goal: "DEFICIT" });

      expect(result.deficitCalories).toBe(result.maintenanceCalories);
      expect(result.goalCalories).toBe(result.maintenanceCalories);
      expect(result.warnings).toEqual(containing("embarazo o la lactancia"));
    }
  );

  it("sin déficit pedido no se muestra el aviso de embarazo", () => {
    const result = calcFemale({ physiologicalState: "PREGNANT_T2", goal: "MAINTENANCE" });

    expect(result.warnings).not.toEqual(containing("embarazo o la lactancia"));
  });

  it("embarazada: tampoco se emite el aviso de 'bajo el BMR'", () => {
    const result = calcFemale({ physiologicalState: "PREGNANT_T3", goal: "DEFICIT" });

    expect(result.warnings).not.toEqual(containing("metabolismo basal"));
  });

  it("el superávit sí se calcula sobre el mantenimiento con el extra incluido", () => {
    // 2239.3 × 1.10 = 2463.23
    const result = calcFemale({ physiologicalState: "PREGNANT_T2", goal: "SURPLUS" });

    expect(result.goalCalories).toBe(2463);
  });

  it("un perfil masculino con estado de embarazo cargado sí tiene déficit normal", () => {
    const result = calc({ physiologicalState: "PREGNANT_T3", goal: "DEFICIT" });

    expect(result.goalCalories).toBe(1679);
    expect(result.warnings).not.toEqual(containing("embarazo o la lactancia"));
  });
});

// ---------------------------------------------------------------------------------------------
describe("Mantenimiento adaptativo (TDEE observado)", () => {
  it("sin TDEE observado usa la fórmula", () => {
    const result = calc();

    expect(result.maintenanceSource).toBe("formula");
    expect(result.maintenanceCalories).toBe(2099);
  });

  it("un TDEE observado dentro del rango reemplaza a la fórmula", () => {
    const result = calc({ observedTdee: 2000 });

    expect(result.maintenanceSource).toBe("adaptive");
    expect(result.maintenanceCalories).toBe(2000);
  });

  // Técnica: valores límite del rango permitido (fórmula ±25 %: 1573.875 – 2623.125).
  it.each([
    { observed: 3500, esperado: 2623, nota: "sobre el máximo: 2098.5 × 1.25" },
    { observed: 1000, esperado: 1574, nota: "bajo el mínimo: 2098.5 × 0.75" },
  ])("TDEE observado $observed se limita a $esperado ($nota)", ({ observed, esperado }) => {
    const result = calc({ observedTdee: observed });

    expect(result.maintenanceSource).toBe("adaptive");
    expect(result.maintenanceCalories).toBe(esperado);
  });

  it.each([{ observedTdee: null }, { observedTdee: Number.NaN }, { observedTdee: Infinity }])(
    "un TDEE observado no usable ($observedTdee) se ignora",
    (input) => {
      const result = calc(input);

      expect(result.maintenanceSource).toBe("formula");
      expect(result.maintenanceCalories).toBe(2099);
    }
  );

  it("descuenta el entrenamiento promedio para no contarlo dos veces", () => {
    // Entrenamiento: 3 sesiones × 60 min, musculación (MET 5), 80 kg
    //   (3·60/7) · (5−1)·3.5·80/200 = 25.714 · 5.6 = 144 kcal/día
    // Base observada = 2000 − 144 = 1856
    const result = calc({
      activityMode: "DETAILED",
      workoutsPerWeek: 3,
      workoutMinutes: 60,
      workoutType: "STRENGTH",
      observedTdee: 2000,
    });

    expect(result.maintenanceCalories).toBe(1856);
  });

  it("el déficit se calcula sobre el mantenimiento adaptativo", () => {
    const result = calc({ observedTdee: 2000 });

    expect(result.deficitCalories).toBe(1600); // 2000 × 0.8
  });
});

// ---------------------------------------------------------------------------------------------
describe("Peso objetivo y semanas estimadas", () => {
  // Cambio semanal con déficit por defecto = −0.381545 kg/semana.
  it("déficit: calcula las semanas hasta el peso objetivo", () => {
    // 5 kg / 0.381545 = 13.10 semanas
    const result = calc({ targetWeightKg: 75 });

    expect(result.weeksToTarget).toBe(13.1);
    expect(result.warnings).not.toEqual(containing("peso objetivo"));
  });

  it("déficit con peso objetivo MAYOR al actual: aviso de incoherencia y sin semanas", () => {
    const result = calc({ targetWeightKg: 85 });

    expect(result.weeksToTarget).toBeNull();
    expect(result.warnings).toEqual(containing("peso objetivo no coincide"));
  });

  it("superávit con peso objetivo MENOR al actual: aviso de incoherencia", () => {
    const result = calc({ goal: "SURPLUS", targetWeightKg: 75 });

    expect(result.weeksToTarget).toBeNull();
    expect(result.warnings).toEqual(containing("peso objetivo no coincide"));
  });

  it("peso objetivo igual al actual: 0 semanas (ya alcanzado)", () => {
    expect(calc({ targetWeightKg: 80 }).weeksToTarget).toBe(0);
    expect(calc({ targetWeightKg: 80.04 }).weeksToTarget).toBe(0); // diferencia < 0.05 kg
  });

  // Técnica: valores límite de la banda de mantenimiento = máx(1 kg, 1.5 % del peso).
  // Se eligen pesos cuyos bordes son exactos en binario (100 → banda 1.5; 50 → banda 1).
  // Con 80 kg el borde sería 1.2, y 81.2 − 80 da 1.2000000000000028 en punto flotante:
  // un test de borde con decimales "feos" fallaría por la aritmética, no por la regla.
  it.each([
    { weightKg: 100, target: 101.5, weeks: 0, aviso: false, nota: "justo en el borde superior de la banda (1.5 kg)" },
    { weightKg: 100, target: 98.5, weeks: 0, aviso: false, nota: "borde inferior de la banda" },
    { weightKg: 100, target: 101.6, weeks: null, aviso: true, nota: "apenas fuera de la banda: incoherente" },
    { weightKg: 50, target: 51, weeks: 0, aviso: false, nota: "peso bajo: la banda mínima es 1 kg (no 1.5 % = 0.75)" },
    { weightKg: 50, target: 51.5, weeks: null, aviso: true, nota: "peso bajo: fuera de la banda mínima de 1 kg" },
    { weightKg: 80, target: 70, weeks: null, aviso: true, nota: "lejos de la banda: incoherente" },
  ])("mantenimiento, $weightKg kg → objetivo $target kg ($nota)", ({ weightKg, target, weeks, aviso }) => {
    const result = calc({ goal: "MAINTENANCE", weightKg, targetWeightKg: target });

    expect(result.weeksToTarget).toBe(weeks);
    if (aviso) {
      expect(result.warnings).toEqual(containing("peso objetivo no coincide"));
    } else {
      expect(result.warnings).not.toEqual(containing("peso objetivo"));
    }
  });

  it.each([{ targetWeightKg: null }, { targetWeightKg: 0 }, { targetWeightKg: -5 }])(
    "peso objetivo no informado o inválido ($targetWeightKg): sin semanas ni aviso",
    (input) => {
      const result = calc(input);

      expect(result.weeksToTarget).toBeNull();
      expect(result.warnings).not.toEqual(containing("peso objetivo"));
    }
  );
});

// ---------------------------------------------------------------------------------------------
describe("Macronutrientes", () => {
  // Meta usada: déficit por defecto = 1678.8 kcal; peso 80 kg.
  // Carbohidratos = lo que sobra después de proteína (4 kcal/g) y grasa (9 kcal/g), dividido en 4.
  it.each([
    { preset: "BALANCED", p: 128, f: 72, c: 130 }, //      (1678.8 − 512 − 648) / 4 = 129.7
    { preset: "HIGH_PROTEIN", p: 160, f: 64, c: 116 }, //  (1678.8 − 640 − 576) / 4 = 115.7
    { preset: "LOW_CARB", p: 144, f: 112, c: 24 }, //      (1678.8 − 576 − 1008) / 4 = 23.7
  ] as const)("preset $preset → P $p g · G $f g · C $c g", ({ preset, p, f, c }) => {
    const result = calc({ macroPreset: preset });

    expect(result.macros).toEqual({ proteinG: p, fatG: f, carbsG: c });
  });

  it("sin preset usa el equilibrado", () => {
    expect(calc().macros).toEqual({ proteinG: 128, fatG: 72, carbsG: 130 });
  });

  it("preset personalizado usa la proteína por kg indicada (2.2 g/kg)", () => {
    // P = 176 g (704 kcal), G = 72 g (648 kcal) → C = (1678.8 − 704 − 648) / 4 = 81.7
    const result = calc({ macroPreset: "CUSTOM", proteinPerKg: 2.2 });

    expect(result.macros).toEqual({ proteinG: 176, fatG: 72, carbsG: 82 });
  });

  it.each([{ proteinPerKg: null }, { proteinPerKg: 0 }, { proteinPerKg: -1 }])(
    "preset personalizado con proteína inválida ($proteinPerKg) usa 1.6 g/kg",
    (input) => {
      const result = calc({ macroPreset: "CUSTOM", ...input });

      expect(result.macros.proteinG).toBe(128);
    }
  );

  it("si proteína y grasa superan la meta, los carbohidratos se fijan en 0 y se avisa", () => {
    // 4 g/kg → 320 g de proteína = 1280 kcal; + 648 kcal de grasa = 1928 > 1678.8
    const result = calc({ macroPreset: "CUSTOM", proteinPerKg: 4 });

    expect(result.macros.carbsG).toBe(0);
    expect(result.warnings).toEqual(containing("reduce la proteína por kg"));
  });

  // Técnica: propiedad/invariante. Sea cual sea el perfil, la energía de los macros debe
  // sumar (casi) la meta calórica. La tolerancia de 9 kcal cubre los 3 redondeos a gramo.
  // Excepción (regla de negocio): si proteína + grasa ya superan la meta, los carbohidratos
  // quedan en 0, la energía total EXCEDE la meta y la app lo avisa. Esto ocurre en la
  // combinación mujer + déficit + LOW_CARB (144 g P + 112 g G = 1584 kcal > 1519 kcal de meta).
  it.each(
    (["MALE", "FEMALE"] as const).flatMap((sex) =>
      (["DEFICIT", "MAINTENANCE", "SURPLUS"] as const).flatMap((goal) =>
        (["BALANCED", "HIGH_PROTEIN", "LOW_CARB"] as const).map((preset) => ({ sex, goal, preset }))
      )
    )
  )("invariante energético: %j", ({ sex, goal, preset }) => {
    const result = calc({ sex, goal, macroPreset: preset });
    const kcal = result.macros.proteinG * 4 + result.macros.carbsG * 4 + result.macros.fatG * 9;

    if (result.macros.carbsG === 0) {
      expect(kcal).toBeGreaterThanOrEqual(result.goalCalories - 9);
      expect(result.warnings).toEqual(containing("reduce la proteína por kg"));
    } else {
      expect(Math.abs(kcal - result.goalCalories)).toBeLessThanOrEqual(9);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe("Hidratación", () => {
  // Base: 35 ml por kg → 2800 ml; el resultado se redondea a múltiplos de 50.
  it("base: 35 ml por kg", () => {
    expect(calc().waterMl).toBe(2800);
  });

  it("clima caluroso suma 500 ml", () => {
    expect(calc({ climate: "HOT" }).waterMl).toBe(3300);
  });

  it("el ejercicio suma 500 ml por hora diaria y redondea a 50", () => {
    // Nivel moderado = 3 sesiones/semana × 60 min → 0.4286 h/día · 500 = 214.3 → 3014.3 → 3000
    const result = calc({ activityLevel: "MODERATE", workoutMinutes: 60 });

    expect(result.waterMl).toBe(3000);
  });

  it("nivel sedentario no suma por ejercicio aunque haya minutos", () => {
    expect(calc({ activityLevel: "SEDENTARY", workoutMinutes: 60 }).waterMl).toBe(2800);
  });

  it.each([
    { state: "NONE", agua: 2800 },
    { state: "PREGNANT_T1", agua: 3100 }, // +300
    { state: "PREGNANT_T3", agua: 3100 },
    { state: "LACTATING", agua: 3500 }, //   +700
  ] as const)("mujer $state → $agua ml", ({ state, agua }) => {
    expect(calcFemale({ physiologicalState: state }).waterMl).toBe(agua);
  });

  it("el estado de lactancia no suma agua a un perfil masculino", () => {
    expect(calc({ physiologicalState: "LACTATING" }).waterMl).toBe(2800);
  });
});

// ---------------------------------------------------------------------------------------------
describe("targetForGoal", () => {
  // Elige, de un resultado ya calculado, la meta que corresponde a un objetivo.
  // Se usa para mostrar la meta de un día según el objetivo guardado.
  it.each([
    { goal: "DEFICIT", esperado: 1679 },
    { goal: "MAINTENANCE", esperado: 2099 },
    { goal: "SURPLUS", esperado: 2308 },
  ] as const)("objetivo $goal → $esperado kcal", ({ goal, esperado }) => {
    const targets = calc();

    expect(targetForGoal(targets, goal)).toBe(esperado);
  });
});

// ---------------------------------------------------------------------------------------------
describe("Notas de estilo de vida", () => {
  // Técnica: valores límite (umbral: dormir MENOS de 6 h).
  it.each([
    { sleepHours: 5.9, nota: true },
    { sleepHours: 5, nota: true },
    { sleepHours: 6, nota: false },
    { sleepHours: 8, nota: false },
    { sleepHours: 0, nota: false }, // 0 se interpreta como "no informado"
    { sleepHours: null, nota: false },
  ])("sueño $sleepHours h → nota=$nota", ({ sleepHours, nota }) => {
    const result = calc({ sleepHours });

    if (nota) {
      expect(result.notes).toEqual(containing("Dormir menos de 6 h"));
    } else {
      expect(result.notes).not.toEqual(containing("Dormir menos de 6 h"));
    }
  });

  it.each([
    { stressLevel: "HIGH" as const, nota: true },
    { stressLevel: "MODERATE" as const, nota: false },
    { stressLevel: "LOW" as const, nota: false },
    { stressLevel: null, nota: false },
  ])("estrés $stressLevel → nota=$nota", ({ stressLevel, nota }) => {
    const result = calc({ stressLevel });

    if (nota) {
      expect(result.notes).toEqual(containing("estrés alto"));
    } else {
      expect(result.notes).not.toEqual(containing("estrés alto"));
    }
  });
});
