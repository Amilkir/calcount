import { describe, expect, it } from "vitest";
import { DEFAULT_PROFILE_VALUES, profileToFormValues } from "@/lib/profile-form";

type StoredProfile = Parameters<typeof profileToFormValues>[0];

/** Un perfil como lo devuelve la base: todos los campos, con suplementos y deportes en JSON. */
const stored = (over: Record<string, unknown> = {}): StoredProfile =>
  ({
    id: "p1",
    userId: "u1",
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-02"),
    name: "Ana",
    sex: "FEMALE",
    age: 34,
    heightCm: 165,
    weightKg: 62.5,
    activityLevel: "LIGHT",
    goal: "SURPLUS",
    bodyFatPct: 24.5,
    neckCm: 32,
    waistCm: 70,
    hipCm: 95,
    bmrFormula: "KATCH_MCARDLE",
    adjustmentPct: 15,
    weeklyRateKg: 0.25,
    targetWeightKg: 65,
    activityMode: "DETAILED",
    jobActivity: "HEAVY",
    dailySteps: 9000,
    workoutsPerWeek: 4,
    workoutMinutes: 50,
    workoutType: "HIIT",
    physiologicalState: "LACTATING",
    thyroidCondition: "HYPOTHYROID",
    macroPreset: "LOW_CARB",
    proteinPerKg: 2.2,
    sleepHours: 7.5,
    stressLevel: "HIGH",
    climate: "HOT",
    adaptiveTdee: true,
    supplements: JSON.stringify([{ id: "CREATINE", times: 2 }]),
    sports: JSON.stringify([{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }]),
    ...over,
  }) as unknown as StoredProfile;

describe("DEFAULT_PROFILE_VALUES", () => {
  it("un perfil nuevo arranca con valores sensatos", () => {
    expect(DEFAULT_PROFILE_VALUES).toMatchObject({
      name: "",
      sex: "MALE",
      age: 30,
      heightCm: 170,
      weightKg: 70,
      activityLevel: "MODERATE",
      goal: "DEFICIT",
      bmrFormula: "AUTO",
      activityMode: "SIMPLE",
      jobActivity: "SEDENTARY",
      workoutType: "STRENGTH",
      physiologicalState: "NONE",
      thyroidCondition: "NONE",
      macroPreset: "BALANCED",
      climate: "TEMPERATE",
      adaptiveTdee: false,
      stressLevel: null,
      supplements: [],
      sports: [],
    });
  });

  it("los datos opcionales arrancan vacíos (null)", () => {
    for (const key of [
      "bodyFatPct", "neckCm", "waistCm", "hipCm", "adjustmentPct", "weeklyRateKg", "targetWeightKg",
      "dailySteps", "workoutsPerWeek", "workoutMinutes", "proteinPerKg", "sleepHours",
    ] as const) {
      expect(DEFAULT_PROFILE_VALUES[key]).toBeNull();
    }
  });
});

describe("profileToFormValues", () => {
  it("copia cada campo del perfil guardado", () => {
    const values = profileToFormValues(stored());

    expect(values).toMatchObject({
      name: "Ana",
      sex: "FEMALE",
      age: 34,
      heightCm: 165,
      weightKg: 62.5,
      activityLevel: "LIGHT",
      goal: "SURPLUS",
      bodyFatPct: 24.5,
      neckCm: 32,
      waistCm: 70,
      hipCm: 95,
      bmrFormula: "KATCH_MCARDLE",
      adjustmentPct: 15,
      weeklyRateKg: 0.25,
      targetWeightKg: 65,
      activityMode: "DETAILED",
      jobActivity: "HEAVY",
      dailySteps: 9000,
      workoutsPerWeek: 4,
      workoutMinutes: 50,
      workoutType: "HIIT",
      physiologicalState: "LACTATING",
      thyroidCondition: "HYPOTHYROID",
      macroPreset: "LOW_CARB",
      proteinPerKg: 2.2,
      sleepHours: 7.5,
      stressLevel: "HIGH",
      climate: "HOT",
      adaptiveTdee: true,
    });
  });

  it("lee los suplementos y los deportes que están guardados como JSON", () => {
    const values = profileToFormValues(stored());
    expect(values.supplements).toEqual([{ id: "CREATINE", times: 2 }]);
    expect(values.sports).toEqual([{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }]);
  });

  it("JSON corrupto o vacío da listas vacías en vez de romper el formulario", () => {
    for (const bad of ["{no es json", "", null]) {
      const values = profileToFormValues(stored({ supplements: bad, sports: bad }));
      expect(values.supplements).toEqual([]);
      expect(values.sports).toEqual([]);
    }
  });

  it("los nulos del perfil se conservan (no se reemplazan por los valores por defecto)", () => {
    const values = profileToFormValues(stored({ bodyFatPct: null, stressLevel: null, dailySteps: null }));
    expect(values.bodyFatPct).toBeNull();
    expect(values.stressLevel).toBeNull();
    expect(values.dailySteps).toBeNull();
  });

  it("no arrastra campos que no son del formulario (id, usuario, fechas)", () => {
    const values = profileToFormValues(stored()) as unknown as Record<string, unknown>;
    for (const extra of ["id", "userId", "createdAt", "updatedAt"]) expect(extra in values).toBe(false);
    expect(Object.keys(values).sort()).toEqual(Object.keys(DEFAULT_PROFILE_VALUES).sort());
  });

  it("devuelve un objeto nuevo y no modifica los valores por defecto", () => {
    const before = JSON.stringify(DEFAULT_PROFILE_VALUES);
    const values = profileToFormValues(stored());

    expect(values).not.toBe(DEFAULT_PROFILE_VALUES);
    expect(JSON.stringify(DEFAULT_PROFILE_VALUES)).toBe(before);
  });
});
