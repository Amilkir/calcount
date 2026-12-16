import { describe, expect, it } from "vitest";
import { daysInclusive } from "@/lib/date";

/*
 * daysInclusive(inicio, fin): cantidad de días de un rango, contando ambos extremos.
 *
 * Existe para rechazar rangos enormes SIN construirlos. Antes, la ruta de estadísticas armaba un
 * arreglo con todos los días y recién después comparaba con el máximo de 366: con
 * 2000-01-01 → 9999-12-31 eso eran 35.8 millones de elementos (~23 s). Aquí es una resta.
 *
 * Usa aritmética UTC, así que da lo mismo en cualquier zona horaria (se verifica ejecutando la
 * suite con distintas variables TZ).
 */

// Referencia independiente: milisegundos UTC entre medianoches.
const referencia = (a: string, b: string) => {
  const t = (k: string) => {
    const [y, m, d] = k.split("-").map(Number);
    const date = new Date(0);
    date.setUTCFullYear(y, m - 1, d);
    return date.getTime();
  };
  return Math.round((t(b) - t(a)) / 86_400_000) + 1;
};

describe("daysInclusive", () => {
  it.each([
    { desde: "2026-12-15", hasta: "2026-12-15", dias: 1, caso: "mismo día" },
    { desde: "2026-12-15", hasta: "2026-12-16", dias: 2, caso: "dos días consecutivos" },
    { desde: "2026-12-01", hasta: "2026-12-07", dias: 7, caso: "una semana" },
    { desde: "2026-03-01", hasta: "2026-03-31", dias: 31, caso: "marzo completo (con cambio de hora en EE. UU.)" },
    { desde: "2026-11-01", hasta: "2026-11-30", dias: 30, caso: "noviembre completo (con cambio de hora)" },
    { desde: "2026-01-31", hasta: "2026-02-01", dias: 2, caso: "cruza de mes" },
    { desde: "2026-12-31", hasta: "2027-01-01", dias: 2, caso: "cruza de año" },
    { desde: "2028-02-28", hasta: "2028-03-01", dias: 3, caso: "incluye el 29 de febrero" },
    { desde: "2027-02-28", hasta: "2027-03-01", dias: 2, caso: "febrero sin 29" },
  ])("$caso: $desde → $hasta = $dias", ({ desde, hasta, dias }) => {
    expect(daysInclusive(desde, hasta)).toBe(dias);
  });

  // Técnica: valores límite del máximo de la app (MAX_RANGE_DAYS = 366).
  it.each([
    { desde: "2026-01-01", hasta: "2026-12-31", dias: 365, caso: "año no bisiesto completo" },
    { desde: "2028-01-01", hasta: "2028-12-31", dias: 366, caso: "año bisiesto completo (justo en el máximo)" },
    { desde: "2026-01-01", hasta: "2027-01-01", dias: 366, caso: "365 días de diferencia: justo en el máximo" },
    { desde: "2026-01-01", hasta: "2027-01-02", dias: 367, caso: "un día sobre el máximo" },
  ])("$caso → $dias", ({ desde, hasta, dias }) => {
    expect(daysInclusive(desde, hasta)).toBe(dias);
  });

  it("si el fin es anterior al inicio, no es positivo (la ruta ya lo rechaza antes)", () => {
    expect(daysInclusive("2026-12-16", "2026-12-15")).toBe(0);
    expect(daysInclusive("2026-12-20", "2026-12-15")).toBeLessThan(0);
  });

  it("rangos enormes se calculan al instante sin construir los días (antes: 35.8 millones de pasos)", () => {
    const inicio = performance.now();
    const dias = daysInclusive("2000-01-01", "9999-12-31");
    const ms = performance.now() - inicio;

    expect(dias).toBe(referencia("2000-01-01", "9999-12-31"));
    expect(dias).toBeGreaterThan(2_900_000);
    expect(ms).toBeLessThan(100); // holgado a propósito: es una resta, no un ciclo
  });

  it("funciona con años anteriores al 100 (sin la rareza del constructor Date)", () => {
    expect(daysInclusive("0001-01-01", "0001-01-02")).toBe(2);
    expect(daysInclusive("0099-12-31", "0100-01-01")).toBe(2);
  });

  it("coincide con la referencia independiente en muchos rangos", () => {
    const inicios = ["2020-01-01", "2024-02-29", "2026-03-08", "2026-11-01", "2026-12-31"];
    const finales = ["2026-12-31", "2027-03-01", "2028-02-29", "2030-06-15"];
    const fallos = inicios.flatMap((a) =>
      finales
        .filter((b) => b >= a)
        .filter((b) => daysInclusive(a, b) !== referencia(a, b))
        .map((b) => `${a} → ${b}`)
    );

    expect(fallos).toEqual([]);
  });
});
