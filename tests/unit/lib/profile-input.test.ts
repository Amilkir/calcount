import { describe, expect, it } from "vitest";
import { parseProfileInput } from "@/lib/profile-input";

const VALID_CREATE = {
  name: "Ana",
  sex: "FEMALE",
  age: 30,
  heightCm: 165,
  weightKg: 60,
  activityLevel: "MODERATE",
  goal: "MAINTENANCE",
};

const create = (body: unknown) => parseProfileInput(body, "create");
const update = (body: unknown) => parseProfileInput(body, "update");
const error = (result: ReturnType<typeof parseProfileInput>) => (result.ok ? null : result.error);
const data = (result: ReturnType<typeof parseProfileInput>) => {
  if (!result.ok) throw new Error(result.error);
  return result.data;
};

describe("crear: campos obligatorios", () => {
  it("con los siete campos básicos es válido y devuelve exactamente esos datos", () => {
    expect(data(create(VALID_CREATE))).toEqual(VALID_CREATE);
  });

  it.each(Object.keys(VALID_CREATE))("sin %s (ausente o null) es incompleto", (field) => {
    const without = { ...VALID_CREATE } as Record<string, unknown>;
    delete without[field];
    expect(error(create(without))).toBe("Datos de perfil inválidos o incompletos.");
    expect(error(create({ ...VALID_CREATE, [field]: null }))).toBe("Datos de perfil inválidos o incompletos.");
  });

  it("un cuerpo vacío, null o indefinido es incompleto", () => {
    for (const body of [{}, null, undefined]) {
      expect(error(create(body))).toBe("Datos de perfil inválidos o incompletos.");
    }
  });
});

describe("actualizar: solo valida lo que llega", () => {
  it("un cuerpo vacío es válido y no cambia nada", () => {
    for (const body of [{}, null, undefined]) expect(data(update(body))).toEqual({});
  });

  it("devuelve solo los campos enviados", () => {
    expect(data(update({ weightKg: 71.5 }))).toEqual({ weightKg: 71.5 });
  });

  it("ignora campos desconocidos o que no se pueden editar (id, userId, createdAt)", () => {
    expect(data(update({ id: "x", userId: "y", createdAt: "2020", sorpresa: 1, age: 31 }))).toEqual({ age: 31 });
  });

  it("un campo undefined se trata como ausente", () => {
    expect(data(update({ age: undefined, weightKg: 70 }))).toEqual({ weightKg: 70 });
  });
});

describe("nombre", () => {
  it("se recorta y admite hasta 50 caracteres", () => {
    expect(data(update({ name: "  Ana  " })).name).toBe("Ana");
    expect(data(update({ name: "a".repeat(50) })).name).toHaveLength(50);
  });

  it.each(["", "   ", "a".repeat(51), 5, null, true, {}])("rechaza %j", (name) => {
    expect(error(update({ name }))).toBe("Nombre inválido.");
  });
});

describe("campos de texto fijo (enums)", () => {
  const ENUMS: [string, string, string[], boolean][] = [
    ["sex", "Sexo", ["MALE", "FEMALE"], false],
    ["activityLevel", "Nivel de actividad", ["SEDENTARY", "LIGHT", "MODERATE", "ACTIVE"], false],
    ["goal", "Meta", ["MAINTENANCE", "DEFICIT", "SURPLUS"], false],
    ["bmrFormula", "Fórmula de BMR", ["AUTO", "MIFFLIN", "HARRIS_BENEDICT", "KATCH_MCARDLE"], false],
    ["activityMode", "Modo de actividad", ["SIMPLE", "DETAILED"], false],
    ["jobActivity", "Actividad diaria", ["SEDENTARY", "LIGHT", "MODERATE", "HEAVY"], false],
    ["workoutType", "Tipo de entrenamiento", ["HIIT", "RUNNING", "FUNCTIONAL", "STRENGTH", "YOGA_PILATES"], false],
    ["physiologicalState", "Estado fisiológico", ["NONE", "PREGNANT_T1", "PREGNANT_T2", "PREGNANT_T3", "LACTATING"], false],
    ["thyroidCondition", "Condición de tiroides", ["NONE", "HYPOTHYROID", "HYPERTHYROID"], false],
    ["macroPreset", "Distribución de macros", ["BALANCED", "HIGH_PROTEIN", "LOW_CARB", "CUSTOM"], false],
    ["climate", "Clima", ["TEMPERATE", "HOT", "COLD"], false],
    ["stressLevel", "Nivel de estrés", ["LOW", "MODERATE", "HIGH"], true],
  ];

  for (const [field, label, values, nullable] of ENUMS) {
    describe(field, () => {
      it.each(values)("acepta %s", (value) => {
        expect(data(update({ [field]: value }))).toEqual({ [field]: value });
      });

      it("rechaza minúsculas, vacío, números, otros tipos y valores de otro campo", () => {
        for (const bad of [values[0].toLowerCase(), "", 1, true, {}, [], "NOPE"]) {
          expect(error(update({ [field]: bad }))).toBe(`${label} inválido.`);
        }
      });

      it(nullable ? "acepta null (sin dato)" : "rechaza null", () => {
        if (nullable) expect(data(update({ [field]: null }))).toEqual({ [field]: null });
        else expect(error(update({ [field]: null }))).toBe(`${label} inválido.`);
      });
    });
  }
});

describe("campos numéricos", () => {
  // [campo, etiqueta, mínimo, máximo, entero, múltiplo, admite null]
  const NUMBERS: [string, string, number, number, boolean, number | null, boolean][] = [
    ["age", "Edad", 1, 120, true, null, false],
    ["heightCm", "Altura", 50, 250, false, null, false],
    ["weightKg", "Peso", 20, 400, false, null, false],
    ["bodyFatPct", "Porcentaje de grasa corporal", 0, 100, false, null, true],
    ["neckCm", "Cuello", 10, 100, false, null, true],
    ["waistCm", "Cintura", 30, 200, false, null, true],
    ["hipCm", "Cadera", 30, 200, false, null, true],
    ["adjustmentPct", "Porcentaje de ajuste", 1, 50, false, null, true],
    ["weeklyRateKg", "Ritmo semanal", 0.05, 1.5, false, null, true],
    ["targetWeightKg", "Peso objetivo", 20, 400, false, null, true],
    ["dailySteps", "Pasos diarios", 0, 60000, true, null, true],
    ["workoutsPerWeek", "Entrenamientos por semana", 0, 14, true, null, true],
    ["workoutMinutes", "Duración del entrenamiento", 0, 300, true, null, true],
    ["proteinPerKg", "Proteína por kg", 0.8, 3.5, false, null, true],
    ["sleepHours", "Horas de sueño", 1, 12, false, 0.5, true],
  ];

  for (const [field, label, min, max, integer, step, nullable] of NUMBERS) {
    describe(`${field} (${min} a ${max})`, () => {
      const msg = `${label} inválido.`;
      // Fuera del rango por la mínima distancia posible (con múltiplos, el siguiente válido)
      const below = step != null ? min - step : integer ? min - 1 : Math.round((min - 0.01) * 100) / 100;
      const above = step != null ? max + step : integer ? max + 1 : Math.round((max + 0.01) * 100) / 100;

      it("acepta el mínimo y el máximo", () => {
        expect(data(update({ [field]: min }))).toEqual({ [field]: min });
        expect(data(update({ [field]: max }))).toEqual({ [field]: max });
      });

      it("rechaza lo que queda por debajo del mínimo o por encima del máximo", () => {
        expect(error(update({ [field]: below }))).toBe(msg);
        expect(error(update({ [field]: above }))).toBe(msg);
      });

      it("rechaza texto, NaN, infinitos, booleanos y listas", () => {
        for (const bad of [String(min), NaN, Infinity, -Infinity, true, [], {}]) {
          expect(error(update({ [field]: bad }))).toBe(msg);
        }
      });

      it(integer ? "rechaza decimales" : "acepta decimales", () => {
        const decimal = min + 0.25;
        if (integer) expect(error(update({ [field]: min + 0.5 }))).toBe(msg);
        else if (step == null) expect(data(update({ [field]: decimal }))).toEqual({ [field]: decimal });
      });

      if (step != null) {
        it(`solo admite múltiplos de ${step}`, () => {
          expect(data(update({ [field]: 7.5 }))).toEqual({ [field]: 7.5 });
          expect(data(update({ [field]: 8 }))).toEqual({ [field]: 8 });
          expect(error(update({ [field]: 7.25 }))).toBe(msg);
          expect(error(update({ [field]: 7.7 }))).toBe(msg);
        });
      }

      it(nullable ? "acepta null (sin dato)" : "rechaza null", () => {
        if (nullable) expect(data(update({ [field]: null }))).toEqual({ [field]: null });
        else expect(error(update({ [field]: null }))).toBe(msg);
      });
    });
  }
});

describe("campos de sí o no", () => {
  for (const [field, label] of [
    ["adaptiveTdee", "Ajuste dinámico"],
    ["showWeightChart", "Gráfico de peso"],
  ] as const) {
    it(`${field}: acepta true y false, rechaza lo demás (incluido null)`, () => {
      expect(data(update({ [field]: true }))).toEqual({ [field]: true });
      expect(data(update({ [field]: false }))).toEqual({ [field]: false });
      for (const bad of ["true", 1, 0, null, [], {}]) {
        expect(error(update({ [field]: bad }))).toBe(`${label} inválido.`);
      }
    });
  }
});

describe("suplementos y deportes", () => {
  it("los suplementos válidos se guardan normalizados como JSON (el formato antiguo se convierte)", () => {
    expect(data(update({ supplements: ["BCAA"] })).supplements).toBe('[{"id":"BCAA","times":1}]');
    expect(data(update({ supplements: [{ id: "CREATINE", times: 2 }] })).supplements).toBe('[{"id":"CREATINE","times":2}]');
    expect(data(update({ supplements: [] })).supplements).toBe("[]");
  });

  it("suplementos inválidos (o null) dan error", () => {
    for (const bad of [null, "BCAA", [{ id: "XYZ", times: 1 }], [{ id: "BCAA", times: 9 }], ["BCAA", "BCAA"]]) {
      expect(error(update({ supplements: bad }))).toBe("Suplementos inválidos.");
    }
  });

  it("los deportes válidos se guardan como JSON; inválidos (o null) dan error", () => {
    const plan = [{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }];
    expect(data(update({ sports: plan })).sports).toBe(JSON.stringify(plan));
    expect(data(update({ sports: [] })).sports).toBe("[]");
    for (const bad of [null, "FOOTBALL", [{ sport: "BOXEO", minutes: 60, perWeek: 2 }], [{ sport: "FOOTBALL", minutes: 0, perWeek: 2 }]]) {
      expect(error(update({ sports: bad }))).toBe("Deportes inválidos.");
    }
  });
});

describe("orden de validación y datos devueltos", () => {
  it("con varios errores, informa el primero: nombre, suplementos, deportes y luego los campos en su orden", () => {
    const all = { name: "", supplements: "x", sports: "x", sex: "X", age: 0, weightKg: 1 };
    expect(error(update(all))).toBe("Nombre inválido.");
    expect(error(update({ ...all, name: "Ana" }))).toBe("Suplementos inválidos.");
    expect(error(update({ ...all, name: "Ana", supplements: [] }))).toBe("Deportes inválidos.");
    expect(error(update({ ...all, name: "Ana", supplements: [], sports: [] }))).toBe("Sexo inválido.");
    expect(error(update({ sex: "MALE", age: 0, weightKg: 1 }))).toBe("Edad inválido.");
    expect(error(update({ weightKg: 1, goal: "X" }))).toBe("Meta inválido.");
  });

  it("un error en un campo descarta todo el cuerpo (no devuelve datos parciales)", () => {
    const result = update({ age: 31, weightKg: 1 });
    expect(result.ok).toBe(false);
    expect("data" in result).toBe(false);
  });

  it("un perfil completo con todos los campos opcionales es válido y se devuelve tal cual", () => {
    const full = {
      ...VALID_CREATE,
      bodyFatPct: 24.5,
      neckCm: 32,
      waistCm: 70,
      hipCm: 95,
      bmrFormula: "KATCH_MCARDLE",
      adjustmentPct: 15,
      weeklyRateKg: 0.25,
      targetWeightKg: 55,
      activityMode: "DETAILED",
      jobActivity: "LIGHT",
      dailySteps: 9000,
      workoutsPerWeek: 4,
      workoutMinutes: 50,
      workoutType: "RUNNING",
      physiologicalState: "NONE",
      thyroidCondition: "NONE",
      macroPreset: "HIGH_PROTEIN",
      proteinPerKg: 2.2,
      sleepHours: 7.5,
      stressLevel: "LOW",
      climate: "HOT",
      adaptiveTdee: true,
      showWeightChart: false,
    };
    expect(data(create(full))).toEqual(full);
  });
});
