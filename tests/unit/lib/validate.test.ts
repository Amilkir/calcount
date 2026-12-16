import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MIN_DATE_KEY,
  isAllowedLogDate,
  isCalendarDateKey,
  latestAllowedDateKey,
} from "@/lib/validate";

/*
 * Validación de fechas (YYYY-MM-DD) que llegan a la API.
 *
 * Dos niveles, porque leer y escribir no necesitan lo mismo:
 *  - isCalendarDateKey: ¿es una fecha REAL del calendario? Se usa al LEER y al BORRAR, para que un
 *    dato viejo mal guardado todavía pueda consultarse y eliminarse.
 *  - isAllowedLogDate: además debe estar entre MIN_DATE_KEY y "hoy + 1 día". Se usa al ESCRIBIR
 *    (registrar peso, comida o actividad del día).
 *
 * REGLAS DE NEGOCIO CONFIRMADAS:
 *  - No se pueden registrar pesos ni comidas en días futuros.
 *  - Piso fijo en 2020-01-01 (la app tiene dos meses en producción; un piso fijo es una función
 *    pura y no depende de la fecha de alta de cada usuario).
 *
 * Por qué "hoy + 1 día" y no "hoy": el servidor no conoce la zona del usuario y corre en UTC. Quien
 * está en UTC+14 ya vive en el día siguiente al del servidor; con +1 nunca se le rechaza su propio
 * "hoy". La contrapartida: el servidor tolera hasta un día de adelanto.
 */

afterEach(() => {
  vi.useRealTimers();
});

describe("MIN_DATE_KEY", () => {
  it("es el 1 de enero de 2020", () => {
    expect(MIN_DATE_KEY).toBe("2020-01-01");
  });
});

// ---------------------------------------------------------------------------------------------
describe("isCalendarDateKey · ¿es una fecha real?", () => {
  // Técnica: particiones de equivalencia + valores límite del calendario.
  it.each([
    { valor: "2026-12-15", caso: "fecha común" },
    { valor: "2026-01-01", caso: "primer día del año" },
    { valor: "2026-12-31", caso: "último día del año" },
    { valor: "2028-02-29", caso: "29 de febrero, año bisiesto" },
    { valor: "2000-02-29", caso: "2000 es bisiesto (múltiplo de 400)" },
    { valor: "2026-04-30", caso: "abril tiene 30 días" },
    { valor: "2026-02-28", caso: "28 de febrero, año no bisiesto" },
    { valor: "0001-01-01", caso: "año 1: es una fecha real (el piso se exige al escribir)" },
    { valor: "9999-12-31", caso: "año 9999: es una fecha real (el tope se exige al escribir)" },
  ])("válida: $valor ($caso)", ({ valor }) => {
    expect(isCalendarDateKey(valor)).toBe(true);
  });

  it.each([
    { valor: "2026-13-01", caso: "mes 13" },
    { valor: "2026-00-10", caso: "mes 0" },
    { valor: "2026-12-32", caso: "día 32" },
    { valor: "2026-12-00", caso: "día 0" },
    { valor: "2026-02-29", caso: "2026 no es bisiesto" },
    { valor: "2100-02-29", caso: "2100 no es bisiesto (múltiplo de 100)" },
    { valor: "1900-02-29", caso: "1900 no es bisiesto" },
    { valor: "2026-04-31", caso: "abril no tiene 31 días" },
    { valor: "2026-06-31", caso: "junio no tiene 31 días" },
    { valor: "2026-13-45", caso: "el ejemplo que antes pasaba el regex" },
    { valor: "9999-99-99", caso: "el ejemplo que antes pasaba el regex" },
  ])("inválida: $valor ($caso)", ({ valor }) => {
    expect(isCalendarDateKey(valor)).toBe(false);
  });

  it.each([
    { valor: "2026-4-5", caso: "sin ceros a la izquierda" },
    { valor: "26-12-15", caso: "año de 2 dígitos" },
    { valor: "10000-01-01", caso: "año de 5 dígitos" },
    { valor: "2026/12/15", caso: "separador distinto" },
    { valor: "15-12-2026", caso: "orden día-mes-año" },
    { valor: " 2026-12-15", caso: "espacio al inicio" },
    { valor: "2026-12-15 ", caso: "espacio al final" },
    { valor: "2026-12-15\n", caso: "salto de línea al final" },
    { valor: "2026-12-15T00:00:00Z", caso: "fecha-hora ISO" },
    { valor: "٢٠٢٦-١٢-١٥", caso: "dígitos arábigos (no ASCII)" },
    { valor: "hola", caso: "texto cualquiera" },
    { valor: "", caso: "vacío" },
  ])("formato incorrecto: «$valor» ($caso)", ({ valor }) => {
    expect(isCalendarDateKey(valor)).toBe(false);
  });

  it.each([null, undefined, 20261215, 2026, true, {}, [], ["2026-12-15"]])(
    "un valor que no es texto (%j) es inválido",
    (valor) => {
      expect(isCalendarDateKey(valor)).toBe(false);
    }
  );

  // Técnica: exhaustivo. Todos los días de un año bisiesto y uno común son válidos, y el día
  // siguiente al último de cada mes no lo es. Calculado con aritmética UTC independiente.
  it.each([2026, 2028])("acepta cada día real de %i y rechaza el día 'fantasma' de cada mes", (year) => {
    const reales: string[] = [];
    const fantasmas: string[] = [];
    for (let m = 0; m < 12; m++) {
      const diasDelMes = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
      for (let d = 1; d <= diasDelMes; d++) {
        reales.push(`${year}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
      }
      fantasmas.push(`${year}-${String(m + 1).padStart(2, "0")}-${String(diasDelMes + 1).padStart(2, "0")}`);
    }

    expect(reales.filter((k) => !isCalendarDateKey(k))).toEqual([]);
    expect(fantasmas.filter((k) => isCalendarDateKey(k))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("latestAllowedDateKey · tope = día UTC de hoy + 1", () => {
  it.each([
    { ahora: "2026-12-15T12:00:00Z", tope: "2026-12-16", caso: "mediodía UTC" },
    { ahora: "2026-12-15T00:00:00Z", tope: "2026-12-16", caso: "medianoche UTC exacta" },
    { ahora: "2026-12-15T23:59:59.999Z", tope: "2026-12-16", caso: "último instante del día UTC" },
    { ahora: "2026-12-16T00:00:00Z", tope: "2026-12-17", caso: "primer instante del día siguiente" },
    { ahora: "2026-12-31T10:00:00Z", tope: "2027-01-01", caso: "cruza de año" },
    { ahora: "2026-02-28T10:00:00Z", tope: "2026-03-01", caso: "cruza de mes (año no bisiesto)" },
    { ahora: "2028-02-28T10:00:00Z", tope: "2028-02-29", caso: "29 de febrero bisiesto" },
    { ahora: "2028-02-29T10:00:00Z", tope: "2028-03-01", caso: "después del 29 de febrero" },
  ])("$ahora → $tope ($caso)", ({ ahora, tope }) => {
    expect(latestAllowedDateKey(new Date(ahora))).toBe(tope);
  });

  it("usa el reloj actual si no se le pasa fecha, y se recalcula en cada llamada", () => {
    // Importa en Cloudflare Workers: el proceso puede vivir días. Un tope calculado una sola vez
    // al cargar el módulo quedaría desactualizado.
    vi.useFakeTimers();

    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
    expect(latestAllowedDateKey()).toBe("2026-12-16");

    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
    expect(latestAllowedDateKey()).toBe("2026-12-21");
  });
});

// ---------------------------------------------------------------------------------------------
describe("isAllowedLogDate · ¿se puede registrar algo en este día?", () => {
  const AHORA = new Date("2026-12-15T12:00:00Z"); // hoy UTC = 2026-12-15 → tope 2026-12-16

  it.each([
    { fecha: "2026-12-15", caso: "hoy" },
    { fecha: "2026-12-16", caso: "tope: hoy + 1 (tolerancia de zona horaria)" },
    { fecha: "2026-12-14", caso: "ayer" },
    { fecha: "2026-01-01", caso: "principio de este año" },
    { fecha: "2020-01-01", caso: "justo en el piso" },
    { fecha: "2020-01-02", caso: "un día sobre el piso" },
  ])("permitida: $fecha ($caso)", ({ fecha }) => {
    expect(isAllowedLogDate(fecha, AHORA)).toBe(true);
  });

  it.each([
    { fecha: "2026-12-17", caso: "un día sobre el tope" },
    { fecha: "2027-01-01", caso: "año que viene" },
    { fecha: "2099-01-01", caso: "futuro lejano" },
    { fecha: "9999-12-31", caso: "año 9999" },
    { fecha: "2019-12-31", caso: "un día bajo el piso" },
    { fecha: "2000-01-01", caso: "año 2000 (el de la captura de pantalla)" },
    { fecha: "0001-01-01", caso: "año 1" },
    { fecha: "2026-13-45", caso: "fecha imposible" },
    { fecha: "2026-02-30", caso: "30 de febrero" },
    { fecha: "hola", caso: "texto" },
    { fecha: "", caso: "vacío" },
  ])("rechazada: «$fecha» ($caso)", ({ fecha }) => {
    expect(isAllowedLogDate(fecha, AHORA)).toBe(false);
  });

  it.each([null, undefined, 20261215, {}])("rechaza lo que no es texto (%j)", (valor) => {
    expect(isAllowedLogDate(valor, AHORA)).toBe(false);
  });

  it("el tope se mueve con el reloj: la misma fecha pasa de rechazada a permitida", () => {
    vi.useFakeTimers();

    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
    expect(isAllowedLogDate("2026-12-17")).toBe(false);

    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    expect(isAllowedLogDate("2026-12-17")).toBe(true);
  });

  describe("tolerancia de zona horaria: nadie queda rechazado en su propio 'hoy'", () => {
    // El día local más adelantado del mundo es UTC+14; el más atrasado, UTC−12.
    // Se calcula el "hoy" local de cada uno con aritmética UTC y debe ser siempre permitido.
    const hoyLocal = (instanteUtc: Date, offsetHoras: number) =>
      new Date(instanteUtc.getTime() + offsetHoras * 3_600_000).toISOString().slice(0, 10);

    it.each([-12, -5, 0, 5.5, 9, 13, 14])("zona UTC%+d", (offset) => {
      // Se recorre un día entero cada hora, para cubrir todos los instantes posibles.
      const fallos: string[] = [];
      for (let h = 0; h < 24; h++) {
        const instante = new Date(Date.UTC(2026, 11, 15, h, 0, 0));
        const hoy = hoyLocal(instante, offset);
        if (!isAllowedLogDate(hoy, instante)) fallos.push(`${instante.toISOString()} → hoy local ${hoy}`);
      }

      expect(fallos).toEqual([]);
    });
  });
});
