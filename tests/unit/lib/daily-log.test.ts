import { describe, expect, it } from "vitest";
import { dayHabitStatus, dayPlan, type CurrentHabits, type DailyLogData } from "@/lib/daily-log";

const TODAY = "2026-03-10";
const current: CurrentHabits = { supplements: ["CREATINE", "OMEGA_3"], waterGoalMl: 3000, todayKey: TODAY };

const log = (over: Partial<DailyLogData> = {}): DailyLogData => ({
  date: "2026-03-09",
  waterMl: 0,
  waterGoalMl: 2000,
  supplementsPlanned: ["CREATINE"],
  supplementsTaken: [],
  sportsDone: [],
  ...over,
});

describe("dayPlan (qué aplica a cada día)", () => {
  it("un día pasado con registro conserva lo que regía al registrarlo", () => {
    expect(dayPlan("2026-03-09", log(), current)).toEqual({ supplements: ["CREATINE"], waterGoalMl: 2000 });
  });

  it("hoy usa el perfil actual aunque tenga registro", () => {
    expect(dayPlan(TODAY, log({ date: TODAY }), current)).toEqual({
      supplements: ["CREATINE", "OMEGA_3"],
      waterGoalMl: 3000,
    });
  });

  it("un día pasado sin registro usa el perfil actual", () => {
    expect(dayPlan("2026-03-09", undefined, current)).toEqual({
      supplements: ["CREATINE", "OMEGA_3"],
      waterGoalMl: 3000,
    });
  });

  it("un día futuro usa el perfil actual", () => {
    expect(dayPlan("2026-03-11", log({ date: "2026-03-11" }), current).waterGoalMl).toBe(3000);
  });

  it("el día anterior a hoy ya es pasado; el mismo día no", () => {
    expect(dayPlan("2026-03-09", log(), current).waterGoalMl).toBe(2000);
    expect(dayPlan("2026-03-10", log(), current).waterGoalMl).toBe(3000);
  });
});

describe("dayHabitStatus", () => {
  it("sin suplementos que tomar, supplementsDone es null (no cuenta ni a favor ni en contra)", () => {
    const noSupplements = { ...current, supplements: [] };
    expect(dayHabitStatus(TODAY, undefined, noSupplements).supplementsDone).toBeNull();
    expect(dayHabitStatus("2026-03-09", log({ supplementsPlanned: [] }), current).supplementsDone).toBeNull();
  });

  it("todas las dosis tomadas = true; falta alguna = false", () => {
    const all = log({ date: TODAY, supplementsTaken: ["OMEGA_3", "CREATINE"] });
    const some = log({ date: TODAY, supplementsTaken: ["CREATINE"] });
    expect(dayHabitStatus(TODAY, all, current).supplementsDone).toBe(true);
    expect(dayHabitStatus(TODAY, some, current).supplementsDone).toBe(false);
  });

  it("sin registro, con suplementos pendientes, no está completo", () => {
    expect(dayHabitStatus(TODAY, undefined, current).supplementsDone).toBe(false);
  });

  it("tomar de más (una dosis que no está en el plan) no completa el día", () => {
    const extra = log({ date: TODAY, supplementsTaken: ["CREATINE", "BCAA"] });
    expect(dayHabitStatus(TODAY, extra, current).supplementsDone).toBe(false);
  });

  it("un día pasado se evalúa contra el plan guardado: una toma de creatina alcanza", () => {
    const past = log({ supplementsTaken: ["CREATINE"] });
    expect(dayHabitStatus("2026-03-09", past, current).supplementsDone).toBe(true);
  });

  it("agua: 0 sin registro; alcanzada al llegar a la meta (≥), no antes", () => {
    expect(dayHabitStatus(TODAY, undefined, current)).toMatchObject({ waterMl: 0, waterGoalMl: 3000, waterReached: false });
    expect(dayHabitStatus(TODAY, log({ waterMl: 2999 }), current).waterReached).toBe(false);
    expect(dayHabitStatus(TODAY, log({ waterMl: 3000 }), current).waterReached).toBe(true);
    expect(dayHabitStatus(TODAY, log({ waterMl: 3500 }), current).waterReached).toBe(true);
  });

  it("agua de un día pasado se compara con la meta que tenía ese día (2000), no con la actual (3000)", () => {
    const status = dayHabitStatus("2026-03-09", log({ waterMl: 2000 }), current);
    expect(status).toMatchObject({ waterMl: 2000, waterGoalMl: 2000, waterReached: true });
  });

  it("con meta de agua 0 nunca se considera alcanzada", () => {
    const noGoal = { ...current, waterGoalMl: 0 };
    expect(dayHabitStatus(TODAY, log({ waterMl: 500 }), noGoal).waterReached).toBe(false);
    expect(dayHabitStatus(TODAY, undefined, noGoal).waterReached).toBe(false);
  });
});
