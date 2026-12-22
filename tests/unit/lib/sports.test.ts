import { describe, expect, it } from "vitest";
import {
  MAX_SPORT_MINUTES,
  SPORTS,
  activityCreditKcal,
  activityLabel,
  averageDailySportKcal,
  decodeSportPlan,
  decodeSportsDone,
  formatSportPlan,
  isActivityId,
  isSport,
  parseSportPlan,
  parseSportsDoneInput,
  parseWorkoutActivityId,
  profileWorkoutPlan,
  sportBurnKcal,
  sportCreditKcal,
  sportsBonusKcal,
  workoutActivityId,
  type Sport,
} from "@/lib/sports";

// Kcal netas = minutos × (MET − 1) × 3,5 × peso / 200. Con 80 kg y 60 min, cada punto de (MET − 1) vale 84 kcal.
const KG = 80;
const MIN = 60;
const NET_60MIN_80KG: Record<Sport, number> = {
  FOOTBALL: 504, // MET 7   → 6 × 84
  BASKETBALL: 462, // MET 6,5 → 5,5 × 84
  PADEL: 420, // MET 6   → 5 × 84
  TENNIS: 529.2, // MET 7,3 → 6,3 × 84
  RUNNING: 739.2, // MET 9,8 → 8,8 × 84
  CYCLING: 546, // MET 7,5 → 6,5 × 84
  SWIMMING: 504, // MET 7   → 6 × 84
  VOLLEYBALL: 252, // MET 4   → 3 × 84
  RUGBY: 613.2, // MET 8,3 → 7,3 × 84
  OTHER: 420, // MET 6   → 5 × 84
};

describe("kcal de un deporte", () => {
  it.each(SPORTS.map((s) => [s, NET_60MIN_80KG[s]] as const))("%s: 60 min a 80 kg = %s kcal netas", (sport, kcal) => {
    expect(sportBurnKcal(sport, MIN, KG)).toBeCloseTo(kcal, 6);
  });

  it("es proporcional a los minutos y al peso", () => {
    expect(sportBurnKcal("FOOTBALL", 30, KG)).toBeCloseTo(252, 6);
    expect(sportBurnKcal("FOOTBALL", 60, 40)).toBeCloseTo(252, 6);
    expect(sportBurnKcal("FOOTBALL", 0, KG)).toBe(0);
  });

  it("el crédito depende del objetivo: déficit ×0,65, mantenimiento ×0,95, superávit ×1 (fútbol 504 kcal)", () => {
    expect(sportCreditKcal("FOOTBALL", MIN, KG, "DEFICIT")).toBe(328); // 327,6
    expect(sportCreditKcal("FOOTBALL", MIN, KG, "MAINTENANCE")).toBe(479); // 478,8
    expect(sportCreditKcal("FOOTBALL", MIN, KG, "SURPLUS")).toBe(504);
  });
});

describe("activityCreditKcal (deportes y entrenamientos)", () => {
  // Entrenamientos a 80 kg, 60 min, mantenimiento (×0,95).
  it.each([
    ["HIIT", 559], // MET 8 → 7 × 84 = 588 × 0,95 = 558,6
    ["RUNNING", 638], // MET 9 → 8 × 84 = 672 × 0,95 = 638,4
    ["FUNCTIONAL", 479], // MET 7 → 6 × 84 = 504 × 0,95 = 478,8
    ["STRENGTH", 319], // MET 5 → 4 × 84 = 336 × 0,95 = 319,2
    ["YOGA_PILATES", 160], // MET 3 → 2 × 84 = 168 × 0,95 = 159,6
  ] as const)("entrenamiento %s = %s kcal", (type, kcal) => {
    expect(activityCreditKcal(workoutActivityId(type), MIN, KG, "MAINTENANCE")).toBe(kcal);
  });

  it("un deporte da lo mismo por activityCreditKcal que por sportCreditKcal", () => {
    for (const sport of SPORTS) {
      expect(activityCreditKcal(sport, 45, 72, "DEFICIT")).toBe(sportCreditKcal(sport, 45, 72, "DEFICIT"));
    }
  });
});

describe("averageDailySportKcal", () => {
  it("sin deportes es 0", () => {
    expect(averageDailySportKcal([], KG)).toBe(0);
  });

  it("fútbol 60 min 2 veces por semana a 80 kg = 504 × 2 / 7 = 144 kcal por día", () => {
    expect(averageDailySportKcal([{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }], KG)).toBeCloseTo(144, 6);
  });

  it("suma los deportes: 144 + vóley 30 min todos los días (126) = 270", () => {
    const plan = [
      { sport: "FOOTBALL" as const, minutes: 60, perWeek: 2 },
      { sport: "VOLLEYBALL" as const, minutes: 30, perWeek: 7 },
    ];
    expect(averageDailySportKcal(plan, KG)).toBeCloseTo(270, 6);
  });
});

describe("identificadores de actividad", () => {
  it("workoutActivityId y parseWorkoutActivityId son inversos", () => {
    expect(workoutActivityId("HIIT")).toBe("WORKOUT:HIIT");
    expect(parseWorkoutActivityId("WORKOUT:HIIT")).toBe("HIIT");
    expect(parseWorkoutActivityId("WORKOUT:YOGA_PILATES")).toBe("YOGA_PILATES");
  });

  it.each(["WORKOUT:BOXEO", "WORKOUT:", "HIIT", "FOOTBALL", "workout:HIIT", 5, null, undefined])(
    "parseWorkoutActivityId rechaza %s",
    (v) => expect(parseWorkoutActivityId(v)).toBeNull()
  );

  it("isSport e isActivityId", () => {
    expect(isSport("FOOTBALL")).toBe(true);
    expect(isSport("football")).toBe(false);
    expect(isSport("WORKOUT:HIIT")).toBe(false);
    expect(isSport(null)).toBe(false);
    expect(isActivityId("FOOTBALL")).toBe(true);
    expect(isActivityId("WORKOUT:STRENGTH")).toBe(true);
    expect(isActivityId("WORKOUT:BOXEO")).toBe(false);
    expect(isActivityId("football")).toBe(false);
    expect(isActivityId(undefined)).toBe(false);
  });

  it("activityLabel", () => {
    expect(activityLabel("FOOTBALL")).toBe("Fútbol");
    expect(activityLabel("OTHER")).toBe("Otro deporte");
    expect(activityLabel("WORKOUT:STRENGTH")).toBe("Musculación");
    expect(activityLabel("WORKOUT:RUNNING")).toBe("Running / Spinning");
  });
});

describe("profileWorkoutPlan (entrenamiento por defecto del perfil)", () => {
  it("modo simple con actividad distinta de sedentaria: musculación de 60 min", () => {
    expect(profileWorkoutPlan({ activityLevel: "MODERATE" })).toEqual({ sport: "WORKOUT:STRENGTH", minutes: 60 });
    expect(profileWorkoutPlan({ activityMode: "SIMPLE", activityLevel: "LIGHT" })).toEqual({
      sport: "WORKOUT:STRENGTH",
      minutes: 60,
    });
  });

  it("sedentario y sin duración: no hay entrenamiento", () => {
    expect(profileWorkoutPlan({ activityLevel: "SEDENTARY" })).toBeNull();
    expect(profileWorkoutPlan({ activityLevel: "SEDENTARY", workoutMinutes: 0 })).toBeNull();
  });

  it("sedentario pero con duración propia: se usa esa duración", () => {
    expect(profileWorkoutPlan({ activityLevel: "SEDENTARY", workoutMinutes: 45 })).toEqual({
      sport: "WORKOUT:STRENGTH",
      minutes: 45,
    });
  });

  it("usa el tipo y los minutos del perfil", () => {
    expect(
      profileWorkoutPlan({ activityLevel: "ACTIVE", workoutType: "RUNNING", workoutMinutes: 30 })
    ).toEqual({ sport: "WORKOUT:RUNNING", minutes: 30 });
  });

  it("una duración 0 con frecuencia cae a 60 minutos", () => {
    expect(profileWorkoutPlan({ activityLevel: "MODERATE", workoutMinutes: 0 })).toEqual({
      sport: "WORKOUT:STRENGTH",
      minutes: 60,
    });
  });

  it("modo detallado: manda workoutsPerWeek, no el nivel de actividad", () => {
    expect(profileWorkoutPlan({ activityMode: "DETAILED", activityLevel: "SEDENTARY", workoutsPerWeek: 3 })).toEqual({
      sport: "WORKOUT:STRENGTH",
      minutes: 60,
    });
    expect(profileWorkoutPlan({ activityMode: "DETAILED", activityLevel: "ACTIVE", workoutsPerWeek: 0 })).toBeNull();
    expect(profileWorkoutPlan({ activityMode: "DETAILED", activityLevel: "ACTIVE", workoutsPerWeek: null })).toBeNull();
  });

  it("modo detallado sin frecuencia pero con duración también genera el entrenamiento", () => {
    expect(
      profileWorkoutPlan({ activityMode: "DETAILED", activityLevel: "ACTIVE", workoutsPerWeek: 0, workoutMinutes: 30 })
    ).toEqual({ sport: "WORKOUT:STRENGTH", minutes: 30 });
  });
});

describe("parseSportPlan (deportes del perfil)", () => {
  const football = { sport: "FOOTBALL", minutes: 60, perWeek: 2 };

  it("acepta una lista válida, vacía o con hasta 5 deportes", () => {
    expect(parseSportPlan([])).toEqual([]);
    expect(parseSportPlan([football])).toEqual([football]);
    const five = SPORTS.slice(0, 5).map((sport) => ({ sport, minutes: 30, perWeek: 1 }));
    expect(parseSportPlan(five)).toEqual(five);
    expect(parseSportPlan([...five, { sport: SPORTS[5], minutes: 30, perWeek: 1 }])).toBeNull();
  });

  it("no es una lista: null", () => {
    for (const v of [null, undefined, "x", 5, {}]) expect(parseSportPlan(v)).toBeNull();
  });

  it("rechaza deportes repetidos, desconocidos o entradas vacías", () => {
    expect(parseSportPlan([football, football])).toBeNull();
    expect(parseSportPlan([{ ...football, sport: "BOXEO" }])).toBeNull();
    expect(parseSportPlan([{ ...football, sport: "WORKOUT:HIIT" }])).toBeNull();
    expect(parseSportPlan([null])).toBeNull();
  });

  it("los minutos son enteros de 1 a 300", () => {
    for (const minutes of [1, 300]) expect(parseSportPlan([{ ...football, minutes }])).toHaveLength(1);
    for (const minutes of [0, 301, 1.5, -5, "60", null, NaN]) {
      expect(parseSportPlan([{ ...football, minutes }])).toBeNull();
    }
    expect(MAX_SPORT_MINUTES).toBe(300);
  });

  it("las veces por semana son enteras de 1 a 14", () => {
    for (const perWeek of [1, 14]) expect(parseSportPlan([{ ...football, perWeek }])).toHaveLength(1);
    for (const perWeek of [0, 15, 2.5, "2", undefined]) {
      expect(parseSportPlan([{ ...football, perWeek }])).toBeNull();
    }
  });

  it("solo conserva sport, minutes y perWeek", () => {
    expect(parseSportPlan([{ ...football, extra: 1 }])).toEqual([football]);
  });
});

describe("parseSportsDoneInput (lo marcado en un día)", () => {
  it("acepta deportes y entrenamientos, y descarta campos de más (como kcal)", () => {
    expect(
      parseSportsDoneInput([
        { sport: "FOOTBALL", minutes: 60, kcal: 99999 },
        { sport: "WORKOUT:STRENGTH", minutes: 45 },
      ])
    ).toEqual([
      { sport: "FOOTBALL", minutes: 60 },
      { sport: "WORKOUT:STRENGTH", minutes: 45 },
    ]);
    expect(parseSportsDoneInput([])).toEqual([]);
  });

  it("rechaza repetidos, desconocidos, minutos inválidos y lo que no es lista", () => {
    expect(parseSportsDoneInput([{ sport: "FOOTBALL", minutes: 60 }, { sport: "FOOTBALL", minutes: 30 }])).toBeNull();
    expect(parseSportsDoneInput([{ sport: "BOXEO", minutes: 60 }])).toBeNull();
    expect(parseSportsDoneInput([{ sport: "WORKOUT:BOXEO", minutes: 60 }])).toBeNull();
    for (const minutes of [0, 301, 1.5, "60", undefined]) {
      expect(parseSportsDoneInput([{ sport: "FOOTBALL", minutes }])).toBeNull();
    }
    expect(parseSportsDoneInput([null])).toBeNull();
    for (const v of [null, undefined, "x", {}]) expect(parseSportsDoneInput(v)).toBeNull();
  });

  it("admite como máximo un registro por actividad posible (10 deportes + 5 entrenamientos = 15)", () => {
    const all = [
      ...SPORTS.map((sport) => ({ sport, minutes: 30 })),
      ...(["HIIT", "RUNNING", "FUNCTIONAL", "STRENGTH", "YOGA_PILATES"] as const).map((t) => ({
        sport: workoutActivityId(t),
        minutes: 30,
      })),
    ];
    expect(all).toHaveLength(15);
    expect(parseSportsDoneInput(all)).toHaveLength(15);
    expect(parseSportsDoneInput([...all, { sport: "FOOTBALL", minutes: 30 }])).toBeNull();
  });
});

describe("decodeSportPlan (lee lo guardado sin romperse)", () => {
  const football = { sport: "FOOTBALL", minutes: 60, perWeek: 2 };

  it("lee un JSON o una lista", () => {
    expect(decodeSportPlan(JSON.stringify([football]))).toEqual([football]);
    expect(decodeSportPlan([football] as never)).toEqual([football]);
  });

  it("JSON corrupto, vacío o que no es lista da []", () => {
    for (const v of ["{no es json", "", null, undefined, "{}", '"texto"', "5"]) {
      expect(decodeSportPlan(v as never)).toEqual([]);
    }
  });

  it("ignora entradas inválidas y repetidas, y conserva las demás", () => {
    const stored = JSON.stringify([
      football,
      football,
      { sport: "BOXEO", minutes: 60, perWeek: 2 },
      { sport: "TENNIS", minutes: 0, perWeek: 2 },
      null,
      { sport: "TENNIS", minutes: 90, perWeek: 1 },
    ]);
    expect(decodeSportPlan(stored)).toEqual([football, { sport: "TENNIS", minutes: 90, perWeek: 1 }]);
  });
});

describe("decodeSportsDone", () => {
  it("lee deportes y entrenamientos con sus kcal", () => {
    const stored = JSON.stringify([
      { sport: "FOOTBALL", minutes: 60, kcal: 479 },
      { sport: "WORKOUT:STRENGTH", minutes: 60, kcal: 319 },
    ]);
    expect(decodeSportsDone(stored)).toEqual([
      { sport: "FOOTBALL", minutes: 60, kcal: 479 },
      { sport: "WORKOUT:STRENGTH", minutes: 60, kcal: 319 },
    ]);
  });

  it("kcal 0 es válido; negativas, texto o ausentes se descartan", () => {
    const stored = JSON.stringify([
      { sport: "FOOTBALL", minutes: 60, kcal: 0 },
      { sport: "TENNIS", minutes: 60, kcal: -1 },
      { sport: "PADEL", minutes: 60, kcal: "100" },
      { sport: "RUGBY", minutes: 60 },
    ]);
    expect(decodeSportsDone(stored)).toEqual([{ sport: "FOOTBALL", minutes: 60, kcal: 0 }]);
  });

  it("descarta actividades desconocidas o con minutos inválidos", () => {
    const stored = JSON.stringify([
      { sport: "BOXEO", minutes: 60, kcal: 100 },
      { sport: "FOOTBALL", minutes: 0, kcal: 100 },
      { sport: "FOOTBALL", minutes: 301, kcal: 100 },
      null,
    ]);
    expect(decodeSportsDone(stored)).toEqual([]);
  });

  it("JSON corrupto, vacío o que no es lista da []", () => {
    for (const v of ["{no es json", "", null, undefined, "{}"]) expect(decodeSportsDone(v)).toEqual([]);
  });
});

describe("sportsBonusKcal y formatSportPlan", () => {
  it("suma las kcal de lo hecho; sin datos es 0", () => {
    expect(sportsBonusKcal(undefined)).toBe(0);
    expect(sportsBonusKcal([])).toBe(0);
    expect(
      sportsBonusKcal([
        { sport: "FOOTBALL", minutes: 60, kcal: 479 },
        { sport: "WORKOUT:STRENGTH", minutes: 60, kcal: 319 },
      ])
    ).toBe(798);
  });

  it("formatSportPlan", () => {
    expect(formatSportPlan([])).toBe("Ninguno");
    expect(formatSportPlan([{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }])).toBe("Fútbol (60 min, 2×/sem)");
    expect(
      formatSportPlan([
        { sport: "FOOTBALL", minutes: 60, perWeek: 2 },
        { sport: "TENNIS", minutes: 90, perWeek: 1 },
      ])
    ).toBe("Fútbol (60 min, 2×/sem), Tenis (90 min, 1×/sem)");
  });
});
