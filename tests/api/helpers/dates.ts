/**
 * Fecha "YYYY-MM-DD" en UTC desplazada `offsetDays` respecto a hoy. El servidor valida con el día UTC.
 *
 * Limitación: si se calcula justo antes de las 00:00 UTC y la petición llega después, los bordes
 * "hoy + 1" y "hoy + 2" se corren un día (ventana de segundos).
 */
export function utcDateKey(offsetDays = 0): string {
  const now = new Date();
  const shifted = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays)
  );
  return shifted.toISOString().slice(0, 10);
}
