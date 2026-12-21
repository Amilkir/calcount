import { describe, expect, it } from "vitest";
import { foodDisambiguators } from "@/lib/food-label";

const food = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  servingUnit: "GRAMS_100" as const,
  calories: 130,
  protein: null,
  carbs: null,
  fat: null,
  ...over,
});

describe("foodDisambiguators", () => {
  it("no devuelve nada para alimentos con nombre único", () => {
    expect(foodDisambiguators([food("a", "Arroz"), food("b", "Pollo")]).size).toBe(0);
  });

  it("sin alimentos devuelve un mapa vacío", () => {
    expect(foodDisambiguators([]).size).toBe(0);
  });

  it("distingue por calorías y unidad cuando difieren", () => {
    const result = foodDisambiguators([
      food("a", "Arroz", { calories: 130 }),
      food("b", "Arroz", { calories: 360, servingUnit: "UNIT" }),
    ]);

    expect(result.get("a")).toBe("130 kcal por 100 g");
    expect(result.get("b")).toBe("360 kcal por unidad");
  });

  it("agrega los macros solo al grupo que empata en calorías y unidad", () => {
    const result = foodDisambiguators([
      food("a", "Arroz", { protein: 2.7, carbs: 28, fat: 0.3 }),
      food("b", "Arroz", { protein: 3, carbs: 25, fat: null }),
      food("c", "Arroz", { calories: 360 }),
    ]);

    expect(result.get("a")).toBe("130 kcal por 100 g · P 2.7 C 28 G 0.3");
    expect(result.get("b")).toBe("130 kcal por 100 g · P 3 C 25 G –");
    expect(result.get("c")).toBe("360 kcal por 100 g");
  });

  it("agrupa ignorando mayúsculas, tildes y espacios alrededor", () => {
    const result = foodDisambiguators([food("a", "Atún", { calories: 100 }), food("b", "  atun ", { calories: 200 })]);

    expect([...result.keys()].sort()).toEqual(["a", "b"]);
  });

  it("redondea los macros a un decimal", () => {
    const result = foodDisambiguators([
      food("a", "X", { protein: 1.26, carbs: 2, fat: 3 }),
      food("b", "X", { protein: 9, carbs: 2, fat: 3 }),
    ]);

    expect(result.get("a")).toContain("P 1.3");
  });
});
