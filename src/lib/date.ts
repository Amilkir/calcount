export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDateDisplay(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export function addDays(dateKey: string, delta: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + delta);
  return toDateKey(date);
}

function utcDayNumber(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  // setUTCFullYear (y no Date.UTC) para que los años 0-99 no se reinterpreten como 1900-1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return Math.round(date.getTime() / 86_400_000);
}

/**
 * Cantidad de días de un rango contando ambos extremos. Es una resta (aritmética UTC, independiente
 * de la zona horaria), así que sirve para rechazar rangos enormes sin construir cada día.
 * Las fechas deben estar ya validadas.
 */
export function daysInclusive(startKey: string, endKey: string): number {
  return utcDayNumber(endKey) - utcDayNumber(startKey) + 1;
}

export function getWeekDates(dateKey: string): string[] {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const dayOfWeek = date.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = addDays(dateKey, mondayOffset);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}
