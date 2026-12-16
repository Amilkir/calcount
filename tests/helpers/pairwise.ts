/*
 * Generador de casos de prueba "pairwise" (all-pairs).
 *
 * IDEA: la mayoría de los defectos de interacción dependen de 1 o 2 factores a la vez.
 * Si cada PAR de valores (de dos factores cualesquiera) aparece al menos en un caso, se
 * cubren todas las interacciones de a dos con una fracción de los casos del producto completo.
 *
 * ALGORITMO (voraz y DETERMINISTA, sin azar):
 *   1. Se listan todos los pares de valores posibles entre factores distintos.
 *   2. Mientras queden pares sin cubrir:
 *        a. Se toma el primer par sin cubrir como semilla del caso nuevo.
 *        b. Para cada factor restante, se elige el valor que cubre más pares nuevos
 *           respecto de lo ya asignado (empate → el primero de la lista).
 *        c. Se marcan como cubiertos todos los pares del caso.
 *   Como la semilla siempre queda cubierta, el ciclo termina.
 *
 * Es determinista a propósito: un test que cambia de casos entre corridas no es reproducible.
 */

export interface Factor<T = unknown> {
  name: string;
  values: readonly T[];
}

/** Un caso: para cada factor, el ÍNDICE del valor elegido. */
export type CaseIndices = number[];

const pairKey = (i: number, a: number, j: number, b: number) => `${i}:${a}|${j}:${b}`;

export function generatePairwise(factors: readonly Factor[]): CaseIndices[] {
  const n = factors.length;
  const uncovered = new Set<string>();
  const order: string[] = []; // orden estable de los pares, para elegir la semilla

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let a = 0; a < factors[i].values.length; a++) {
        for (let b = 0; b < factors[j].values.length; b++) {
          const key = pairKey(i, a, j, b);
          uncovered.add(key);
          order.push(key);
        }
      }
    }
  }

  const cases: CaseIndices[] = [];
  let cursor = 0;

  while (uncovered.size > 0) {
    while (!uncovered.has(order[cursor])) cursor++;
    const [left, right] = order[cursor].split("|");
    const [i, a] = left.split(":").map(Number);
    const [j, b] = right.split(":").map(Number);

    const current: (number | null)[] = Array(n).fill(null);
    current[i] = a;
    current[j] = b;

    for (let f = 0; f < n; f++) {
      if (current[f] !== null) continue;
      let best = 0;
      let bestGain = -1;
      for (let v = 0; v < factors[f].values.length; v++) {
        let gain = 0;
        for (let g = 0; g < n; g++) {
          const other = current[g];
          if (g === f || other === null) continue;
          const key = g < f ? pairKey(g, other, f, v) : pairKey(f, v, g, other);
          if (uncovered.has(key)) gain++;
        }
        if (gain > bestGain) {
          bestGain = gain;
          best = v;
        }
      }
      current[f] = best;
    }

    const done = current as number[];
    for (let x = 0; x < n; x++) {
      for (let y = x + 1; y < n; y++) {
        uncovered.delete(pairKey(x, done[x], y, done[y]));
      }
    }
    cases.push(done);
  }

  return cases;
}

/** Convierte un caso (índices) en un objeto { nombreFactor: valor }. */
export function materialize<T extends Record<string, unknown>>(
  factors: readonly Factor[],
  indices: CaseIndices
): T {
  return Object.fromEntries(factors.map((f, i) => [f.name, f.values[indices[i]]])) as T;
}

/** Cuántos pares distintos deben cubrirse (para verificar el generador). */
export function countPairs(factors: readonly Factor[]): number {
  let total = 0;
  for (let i = 0; i < factors.length; i++) {
    for (let j = i + 1; j < factors.length; j++) {
      total += factors[i].values.length * factors[j].values.length;
    }
  }
  return total;
}

/** Tamaño del producto cartesiano completo (para comparar). */
export function cartesianSize(factors: readonly Factor[]): number {
  return factors.reduce((acc, f) => acc * f.values.length, 1);
}
