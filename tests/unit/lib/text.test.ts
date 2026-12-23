import { describe, expect, it } from "vitest";
import { compareEs, normalizeText, sortByNameEs } from "@/lib/text";

describe("normalizeText", () => {
  it.each([
    ["Atún", "atun"],
    ["ÁÉÍÓÚ", "aeiou"],
    ["ñandú", "nandu"],
    ["ÑANDÚ", "nandu"],
    ["Crème Brûlée", "creme brulee"],
    ["pingüino", "pinguino"],
    ["arroz", "arroz"],
    ["  Pollo  ", "  pollo  "],
    ["", ""],
  ])("%s → %s", (input, expected) => {
    expect(normalizeText(input)).toBe(expected);
  });

  it("dos escrituras del mismo alimento quedan iguales para buscar", () => {
    expect(normalizeText("Atún")).toBe(normalizeText("atun"));
    expect(normalizeText("ATÚN")).toBe(normalizeText("atún"));
  });
});

describe("compareEs", () => {
  it("ordena alfabéticamente", () => {
    expect(compareEs("a", "b")).toBeLessThan(0);
    expect(compareEs("b", "a")).toBeGreaterThan(0);
    expect(compareEs("arroz", "arroz")).toBe(0);
  });

  it("no distingue mayúsculas ni tildes", () => {
    expect(compareEs("atún", "ATUN")).toBe(0);
    expect(compareEs("Árbol", "arbol")).toBe(0);
  });

  it("una tilde no cambia el lugar: 'árbol' va antes que 'banana' y 'azúcar' después de 'arroz'", () => {
    expect(compareEs("árbol", "banana")).toBeLessThan(0);
    expect(compareEs("arroz", "azúcar")).toBeLessThan(0);
  });

  it("la ñ es una letra propia: va después de la n y antes de la o", () => {
    expect(compareEs("ñu", "nz")).toBeGreaterThan(0);
    expect(compareEs("ñu", "o")).toBeLessThan(0);
  });
});

describe("sortByNameEs", () => {
  it("ordena por nombre sin importar tildes ni mayúsculas", () => {
    const items = ["Zanahoria", "árbol", "Banana", "atún", "Ñandú", "Naranja"].map((name) => ({ name }));
    expect(sortByNameEs(items).map((i) => i.name)).toEqual(["árbol", "atún", "Banana", "Naranja", "Ñandú", "Zanahoria"]);
  });

  it("devuelve una lista nueva y no modifica la original", () => {
    const items = [{ name: "b" }, { name: "a" }];
    const sorted = sortByNameEs(items);
    expect(sorted).not.toBe(items);
    expect(items.map((i) => i.name)).toEqual(["b", "a"]);
  });

  it("conserva las demás propiedades y el orden original entre nombres equivalentes", () => {
    const items = [
      { name: "Atún", id: 1 },
      { name: "atun", id: 2 },
      { name: "Arroz", id: 3 },
    ];
    expect(sortByNameEs(items).map((i) => i.id)).toEqual([3, 1, 2]);
  });

  it("una lista vacía queda vacía", () => {
    expect(sortByNameEs([])).toEqual([]);
  });
});
