export function isEnumValue<T extends Record<string, string>>(
  enumObj: T,
  value: unknown
): value is T[keyof T] {
  return typeof value === "string" && Object.values(enumObj).includes(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Primer día que se acepta al registrar algo (peso, comida, actividad). Es un valor fijo y no la
 * fecha de alta de cada usuario: así la validación es una función pura (sin consultar la base de
 * datos) y no impide cargar un historial anterior al registro.
 */
export const MIN_DATE_KEY = "2020-01-01";

const DATE_KEY_SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * ¿Es una fecha REAL del calendario con formato YYYY-MM-DD? (el 30 de febrero no existe).
 * Se usa al leer y al borrar, para que un dato viejo mal guardado aún pueda consultarse y eliminarse.
 */
export function isCalendarDateKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE_KEY_SHAPE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // setUTCFullYear (y no Date.UTC) para que los años 0-99 no se reinterpreten como 1900-1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Último día que se acepta al registrar algo: el día UTC de hoy más uno. El servidor corre en UTC
 * y no conoce la zona del usuario; con +1 nadie queda rechazado en su propio "hoy" (el día local
 * más adelantado, UTC+14, va un día por delante de UTC). Se calcula en cada llamada, no al cargar
 * el módulo: en Cloudflare Workers el proceso puede vivir días.
 */
export function latestAllowedDateKey(now: Date = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return next.toISOString().slice(0, 10);
}

/** ¿Se puede registrar algo en ese día? Fecha real, desde MIN_DATE_KEY y sin días futuros. */
export function isAllowedLogDate(value: unknown, now: Date = new Date()): value is string {
  // Con ambas fechas en formato fijo de 4 dígitos de año, comparar como texto equivale a comparar fechas.
  return isCalendarDateKey(value) && value >= MIN_DATE_KEY && value <= latestAllowedDateKey(now);
}

const MACRO_FIELDS = ["protein", "carbs", "fat"] as const;

/** Valida los macros opcionales de un alimento (gramos por porción; null los borra). */
export function parseMacros(
  body: unknown
):
  | { ok: true; data: Partial<Record<(typeof MACRO_FIELDS)[number], number | null>> }
  | { ok: false; error: string } {
  const input = (body ?? {}) as Record<string, unknown>;
  const data: Partial<Record<(typeof MACRO_FIELDS)[number], number | null>> = {};
  for (const field of MACRO_FIELDS) {
    const value = input[field];
    if (value === undefined) continue;
    if (value === null) {
      data[field] = null;
    } else if (isFiniteNumber(value) && value >= 0) {
      data[field] = value;
    } else {
      return { ok: false, error: "Macronutrientes inválidos." };
    }
  }
  return { ok: true, data };
}
