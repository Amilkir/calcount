/**
 * Fecha "YYYY-MM-DD" en UTC, desplazada `offsetDays` respecto a hoy (UTC).
 * El servidor valida con el día UTC, así que el test calcula igual.
 *
 * LIMITACIÓN CONOCIDA: si la fecha se calcula justo antes de las 00:00 UTC y la petición llega
 * justo después, el servidor ya está en el día siguiente y los bordes "hoy + 1 / hoy + 2" se
 * corren un día. Es una ventana de segundos; se calcula siempre inmediatamente antes de enviar.
 */
export function utcDateKey(offsetDays = 0): string {
  const now = new Date();
  const shifted = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays)
  );
  return shifted.toISOString().slice(0, 10);
}
