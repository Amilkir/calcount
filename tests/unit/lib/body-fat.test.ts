import { describe, expect, it } from "vitest";
import { calculateCalorieTargets, estimateBodyFatNavy } from "@/lib/calories";

/*
 * Regresión del defecto "Navy con unidades equivocadas".
 *
 * La fórmula Navy de logaritmos usa coeficientes pensados para PULGADAS, pero la app recibe
 * las medidas en CENTÍMETROS (la UI dice "Cuello (cm)", "Cintura (cm)", "Cadera (cm)").
 * Antes del arreglo, una mujer de 165 cm con cuello 32, cintura 75 y cadera 100 obtenía
 * 56.8 % de grasa y un hombre de 175 cm con cuello 38 y cintura 90 obtenía 27.2 %.
 *
 * Valores esperados, calculados de forma independiente al código:
 *   A) misma fórmula con las medidas convertidas a pulgadas (cm / 2.54):
 *        hombre → 20.784 %   mujer → 30.237 %
 *   B) fórmula Navy métrica canónica (densidad corporal), como contraste:
 *        %BF = 495 / (a − b·log10(medidas) + c·log10(altura)) − 450
 *        hombre → 20.657 %   mujer → 29.930 %
 */

const male = { sex: "MALE" as const, heightCm: 175, neckCm: 38, waistCm: 90 };
const female = { sex: "FEMALE" as const, heightCm: 165, neckCm: 32, waistCm: 75, hipCm: 100 };

describe("estimateBodyFatNavy · unidades (medidas en cm)", () => {
  it("hombre 175 cm, cuello 38, cintura 90 → 20.8 %", () => {
    expect(estimateBodyFatNavy(male)).toBe(20.8);
  });

  it("mujer 165 cm, cuello 32, cintura 75, cadera 100 → 30.2 %", () => {
    expect(estimateBodyFatNavy(female)).toBe(30.2);
  });

  it("coincide con la fórmula Navy métrica canónica (tolerancia de 0.5 puntos)", () => {
    // Dos variantes publicadas de la misma fórmula difieren unas décimas; si el resultado se
    // alejara más, volvería a haber un error de unidades.
    expect(estimateBodyFatNavy(male)).toBeCloseTo(20.657, 0);
    expect(estimateBodyFatNavy(female)).toBeCloseTo(29.93, 0);
  });

  it("con medidas razonables en cm el % queda en un rango plausible (5–45 %)", () => {
    // Sanidad general. Ojo: este test pasa también con el defecto (los valores inflados siguen
    // dentro del rango); quien detecta el error de unidades son los tests de valor exacto.
    // Cuello fijo en 36 cm; cintura de 75 (≈10 %) a 115 (≈36 %), combinaciones realistas.
    for (const waistCm of [75, 85, 95, 105, 115]) {
      const pct = estimateBodyFatNavy({ ...male, neckCm: 36, waistCm })!;
      expect(pct).toBeGreaterThan(5);
      expect(pct).toBeLessThan(45);
    }
  });

  it("más cintura implica más grasa estimada (monotonía)", () => {
    const delgado = estimateBodyFatNavy({ ...male, waistCm: 80 })!;
    const ancho = estimateBodyFatNavy({ ...male, waistCm: 100 })!;

    expect(ancho).toBeGreaterThan(delgado);
  });
});

describe("Impacto en el cálculo de calorías (fórmula AUTO con medidas)", () => {
  it("con medidas, el BMR usa Katch-McArdle con el % de grasa corregido", () => {
    // Hombre 30 años, 80 kg, % grasa estimado = 20.8 → masa magra = 80 · 0.792
    // Katch-McArdle: 370 + 21.6 · 80 · 0.792 = 1738.576 → 1739
    // (antes del arreglo: 27.2 % → 1628 kcal, unas 111 kcal por debajo)
    const result = calculateCalorieTargets({
      ...male,
      age: 30,
      weightKg: 80,
      activityLevel: "SEDENTARY",
      activityMode: "SIMPLE",
      goal: "MAINTENANCE",
      bmrFormula: "AUTO",
    });

    expect(result.bodyFatSource).toBe("estimated");
    expect(result.bodyFatPct).toBe(20.8);
    expect(result.bmrFormulaUsed).toBe("KATCH_MCARDLE");
    expect(result.bmr).toBe(1739);
  });
});
