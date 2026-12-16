import { describe, expect, it } from "vitest";
import {
  cartesianSize,
  countPairs,
  generatePairwise,
  materialize,
  type Factor,
} from "../../helpers/pairwise";

/*
 * "¿Quién prueba al probador?" Si el generador omite pares, el resto de las pruebas pairwise
 * daría una falsa sensación de cobertura. Por eso se verifica con un test independiente.
 */

const factors: Factor[] = [
  { name: "navegador", values: ["chrome", "firefox", "safari"] },
  { name: "so", values: ["windows", "mac"] },
  { name: "idioma", values: ["es", "en", "pt", "fr"] },
  { name: "rol", values: ["admin", "usuario"] },
];

/** Cobertura calculada de forma independiente: recorre los casos y junta los pares vistos. */
function coveredPairs(cases: number[][]): Set<string> {
  const seen = new Set<string>();
  for (const c of cases) {
    for (let i = 0; i < c.length; i++) {
      for (let j = i + 1; j < c.length; j++) seen.add(`${i}:${c[i]}|${j}:${c[j]}`);
    }
  }
  return seen;
}

describe("generatePairwise", () => {
  it("cubre todos los pares de valores entre cualquier par de factores", () => {
    const cases = generatePairwise(factors);

    expect(coveredPairs(cases).size).toBe(countPairs(factors));
  });

  it("usa muchos menos casos que el producto cartesiano", () => {
    const cases = generatePairwise(factors);

    expect(cartesianSize(factors)).toBe(48); // 3 · 2 · 4 · 2
    expect(cases.length).toBeLessThan(48);
    // Cota inferior teórica: al menos (los dos factores más grandes multiplicados) = 4 · 3
    expect(cases.length).toBeGreaterThanOrEqual(12);
  });

  it("es determinista: dos corridas dan exactamente los mismos casos", () => {
    expect(generatePairwise(factors)).toEqual(generatePairwise(factors));
  });

  it("cada caso trae un índice válido para cada factor", () => {
    for (const c of generatePairwise(factors)) {
      expect(c).toHaveLength(factors.length);
      c.forEach((valueIndex, i) => {
        expect(valueIndex).toBeGreaterThanOrEqual(0);
        expect(valueIndex).toBeLessThan(factors[i].values.length);
      });
    }
  });

  it("con un solo factor no hay pares que cubrir y devuelve una lista vacía", () => {
    expect(generatePairwise([{ name: "solo", values: [1, 2, 3] }])).toEqual([]);
  });

  it("con dos factores equivale al producto cartesiano (cada par es un caso)", () => {
    const two: Factor[] = [
      { name: "a", values: [1, 2, 3] },
      { name: "b", values: ["x", "y"] },
    ];

    expect(generatePairwise(two)).toHaveLength(6);
  });
});

describe("materialize", () => {
  it("convierte índices en un objeto nombre → valor", () => {
    expect(materialize(factors, [2, 1, 3, 0])).toEqual({
      navegador: "safari",
      so: "mac",
      idioma: "fr",
      rol: "admin",
    });
  });
});
