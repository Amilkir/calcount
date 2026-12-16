import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, formatDateDisplay, getWeekDates, toDateKey } from "@/lib/date";

/*
 * Pruebas de src/lib/date.ts · fechas como texto "YYYY-MM-DD"
 *
 * REGLA CONFIRMADA: "hoy" es el día en la zona horaria LOCAL del usuario (no el de UTC).
 * toDateKey usa la hora local de donde corre, así que los tests fijan la zona (ver vitest.config.mts).
 *
 * Los valores de referencia de calendario (día de la semana, días entre fechas) se calculan con
 * aritmética UTC dentro del test: es independiente de la zona horaria y del código que se prueba.
 */

// Independiente del código bajo prueba: días transcurridos desde 1970 en UTC (sin zonas ni DST).
const dayIndex = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};
// 0 = domingo … 6 = sábado, calculado en UTC.
const weekday = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
const allDaysOf = (year: number) => {
  const days: string[] = [];
  for (let t = Date.UTC(year, 0, 1); new Date(t).getUTCFullYear() === year; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
};

afterEach(() => {
  vi.useRealTimers();
});

describe("entorno de pruebas", () => {
  it("la zona horaria está fijada en America/New_York (si falla, revisa vitest.config.mts)", () => {
    // Guarda de seguridad: sin esta zona, los tests de DST y de 'día local' no significarían nada.
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("America/New_York");
  });
});

// ---------------------------------------------------------------------------------------------
describe("toDateKey", () => {
  it.each([
    { fecha: new Date(2026, 0, 5), esperado: "2026-01-05", caso: "rellena mes y día con cero" },
    { fecha: new Date(2026, 11, 14), esperado: "2026-12-14", caso: "mes y día de dos dígitos" },
    { fecha: new Date(2026, 11, 31), esperado: "2026-12-31", caso: "último día del año" },
    { fecha: new Date(2027, 0, 1), esperado: "2027-01-01", caso: "primer día del año" },
    { fecha: new Date(2028, 1, 29), esperado: "2028-02-29", caso: "29 de febrero bisiesto" },
  ])("$caso → $esperado", ({ fecha, esperado }) => {
    expect(toDateKey(fecha)).toBe(esperado);
  });

  describe("el día es el LOCAL del usuario, no el de UTC (regla confirmada)", () => {
    it.each([
      // Nueva York: invierno UTC−5, verano UTC−4
      { utc: "2026-12-15T02:30:00Z", local: "2026-12-14", caso: "21:30 locales del 14, ya es 15 en UTC" },
      { utc: "2026-07-15T03:00:00Z", local: "2026-07-14", caso: "23:00 locales (horario de verano, UTC−4)" },
      { utc: "2026-12-15T12:00:00Z", local: "2026-12-15", caso: "07:00 locales: ambos días coinciden" },
    ])("$caso", ({ utc, local }) => {
      expect(toDateKey(new Date(utc))).toBe(local);
    });

    it("difiere del día UTC cuando hay desfase (la diferencia que causa el riesgo en el servidor)", () => {
      const instante = new Date("2026-12-15T02:30:00Z");

      expect(instante.toISOString().slice(0, 10)).toBe("2026-12-15"); // lo que vería un servidor en UTC
      expect(toDateKey(instante)).toBe("2026-12-14"); //                 lo que ve el usuario
    });

    it("el cambio de día ocurre exactamente a la medianoche local", () => {
      // Medianoche en Nueva York (invierno) = 05:00 UTC. Se usa un reloj simulado.
      vi.useFakeTimers();

      vi.setSystemTime(new Date("2026-12-15T04:59:59.999Z")); // 23:59:59.999 del 14
      expect(toDateKey(new Date())).toBe("2026-12-14");

      vi.setSystemTime(new Date("2026-12-15T05:00:00.000Z")); // 00:00:00.000 del 15
      expect(toDateKey(new Date())).toBe("2026-12-15");
    });

    it("con el constructor local, 23:59:59.999 y 00:00:00.000 caen en días distintos", () => {
      expect(toDateKey(new Date(2026, 11, 14, 23, 59, 59, 999))).toBe("2026-12-14");
      expect(toDateKey(new Date(2026, 11, 15, 0, 0, 0, 0))).toBe("2026-12-15");
    });
  });
});

// ---------------------------------------------------------------------------------------------
describe("addDays", () => {
  // Técnica: tabla de casos con valores límite de calendario.
  it.each([
    { caso: "suma 1 día", desde: "2026-12-14", delta: 1, esperado: "2026-12-15" },
    { caso: "resta 1 día", desde: "2026-12-14", delta: -1, esperado: "2026-12-13" },
    { caso: "delta 0 devuelve la misma fecha", desde: "2026-12-14", delta: 0, esperado: "2026-12-14" },
    { caso: "fin de mes → mes siguiente", desde: "2026-01-31", delta: 1, esperado: "2026-02-01" },
    { caso: "inicio de mes hacia atrás (febrero tiene 28)", desde: "2026-03-01", delta: -1, esperado: "2026-02-28" },
    { caso: "fin de año → año siguiente", desde: "2026-12-31", delta: 1, esperado: "2027-01-01" },
    { caso: "inicio de año hacia atrás", desde: "2026-01-01", delta: -1, esperado: "2025-12-31" },
    { caso: "28 feb → 29 feb en año bisiesto (2028)", desde: "2028-02-28", delta: 1, esperado: "2028-02-29" },
    { caso: "29 feb → 1 mar", desde: "2028-02-29", delta: 1, esperado: "2028-03-01" },
    { caso: "28 feb → 1 mar en año no bisiesto (2027)", desde: "2027-02-28", delta: 1, esperado: "2027-03-01" },
    { caso: "2100 NO es bisiesto (múltiplo de 100)", desde: "2100-02-28", delta: 1, esperado: "2100-03-01" },
    { caso: "2000 SÍ es bisiesto (múltiplo de 400)", desde: "2000-02-28", delta: 1, esperado: "2000-02-29" },
    { caso: "ventana adaptativa de 28 días hacia atrás", desde: "2026-12-15", delta: -28, esperado: "2026-11-17" },
    { caso: "salto largo de 30 días", desde: "2026-02-20", delta: 30, esperado: "2026-03-22" },
    { caso: "365 días en un año no bisiesto", desde: "2026-01-01", delta: 365, esperado: "2027-01-01" },
    { caso: "366 días desde un año bisiesto", desde: "2028-01-01", delta: 366, esperado: "2029-01-01" },
  ])("$caso: $desde $delta → $esperado", ({ desde, delta, esperado }) => {
    expect(addDays(desde, delta)).toBe(esperado);
  });

  describe("cambios de horario (DST) en America/New_York", () => {
    // Una implementación que sumara 24 h en milisegundos fallaría: el 8-mar el día dura 23 h
    // y el 1-nov dura 25 h. addDays usa aritmética de calendario y debe salir indemne.
    it.each([
      { caso: "primavera: 8-mar (día de 23 h) +1", desde: "2026-03-08", delta: 1, esperado: "2026-03-09" },
      { caso: "primavera: hacia atrás desde el 9-mar", desde: "2026-03-09", delta: -1, esperado: "2026-03-08" },
      { caso: "primavera: 7 días cruzando el cambio", desde: "2026-03-05", delta: 7, esperado: "2026-03-12" },
      { caso: "otoño: 1-nov (día de 25 h) +1", desde: "2026-11-01", delta: 1, esperado: "2026-11-02" },
      { caso: "otoño: 7 días cruzando el cambio", desde: "2026-10-29", delta: 7, esperado: "2026-11-05" },
    ])("$caso", ({ desde, delta, esperado }) => {
      expect(addDays(desde, delta)).toBe(esperado);
    });
  });

  // Técnica: propiedades. Se prueban TODOS los días de 2026 y 2028 (bisiesto), con DST incluido.
  describe.each([2026, 2028])("propiedades sobre todos los días de %i", (year) => {
    const days = allDaysOf(year);

    it("avanzar un día siempre suma exactamente 1 día de calendario (sin saltos ni repetidos)", () => {
      const fallos = days.filter((k) => dayIndex(addDays(k, 1)) - dayIndex(k) !== 1);

      expect(fallos).toEqual([]);
    });

    it.each([1, 7, 30, 365])("es reversible: addDays(addDays(k, %i), −%i) = k", (n) => {
      const fallos = days.filter((k) => addDays(addDays(k, n), -n) !== k);

      expect(fallos).toEqual([]);
    });

    it("el resultado siempre tiene formato YYYY-MM-DD", () => {
      const fallos = days.filter((k) => !/^\d{4}-\d{2}-\d{2}$/.test(addDays(k, 17)));

      expect(fallos).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
describe("getWeekDates (semana de lunes a domingo)", () => {
  const SEMANA_14_DIC = [
    "2026-12-14", // lunes
    "2026-12-15",
    "2026-12-16",
    "2026-12-17",
    "2026-12-18",
    "2026-12-19",
    "2026-12-20", // domingo
  ];

  // Técnica: partición por día de la semana. Los 7 días de una misma semana devuelven la misma lista.
  it.each(SEMANA_14_DIC.map((dia) => ({ dia })))("desde $dia devuelve la semana del 14 al 20 de diciembre", ({ dia }) => {
    expect(getWeekDates(dia)).toEqual(SEMANA_14_DIC);
  });

  it("el domingo pertenece a la semana que empezó el lunes anterior (no a la siguiente)", () => {
    expect(weekday("2026-12-20")).toBe(0); // confirma que es domingo
    expect(getWeekDates("2026-12-20")[0]).toBe("2026-12-14");
    expect(getWeekDates("2026-12-20")[6]).toBe("2026-12-20");
  });

  it("el lunes siguiente abre una semana nueva", () => {
    expect(getWeekDates("2026-12-21")).toEqual([
      "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27",
    ]);
  });

  it.each([
    {
      caso: "cruza de año",
      dia: "2026-12-31",
      semana: ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"],
    },
    {
      caso: "cruza de mes (domingo 1-mar)",
      dia: "2026-03-01",
      semana: ["2026-02-23", "2026-02-24", "2026-02-25", "2026-02-26", "2026-02-27", "2026-02-28", "2026-03-01"],
    },
    {
      caso: "incluye el 29 de febrero bisiesto",
      dia: "2028-02-29",
      semana: ["2028-02-28", "2028-02-29", "2028-03-01", "2028-03-02", "2028-03-03", "2028-03-04", "2028-03-05"],
    },
    {
      caso: "semana con el cambio de horario de primavera (domingo 8-mar)",
      dia: "2026-03-04",
      semana: ["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05", "2026-03-06", "2026-03-07", "2026-03-08"],
    },
    {
      caso: "semana con el cambio de horario de otoño (domingo 1-nov)",
      dia: "2026-10-28",
      semana: ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"],
    },
  ])("$caso", ({ dia, semana }) => {
    expect(getWeekDates(dia)).toEqual(semana);
  });

  describe("propiedades sobre todos los días de 2026", () => {
    const days = allDaysOf(2026);

    it("siempre devuelve 7 días consecutivos que empiezan en lunes y contienen la fecha pedida", () => {
      const fallos = days.filter((k) => {
        const week = getWeekDates(k);
        const consecutivos = week.every((d, i) => i === 0 || dayIndex(d) - dayIndex(week[i - 1]) === 1);
        return !(week.length === 7 && weekday(week[0]) === 1 && week.includes(k) && consecutivos);
      });

      expect(fallos).toEqual([]);
    });

    it("todos los días de una misma semana devuelven exactamente la misma lista", () => {
      const fallos = days.filter((k) => {
        const week = getWeekDates(k);
        return week.some((member) => JSON.stringify(getWeekDates(member)) !== JSON.stringify(week));
      });

      expect(fallos).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
describe("formatDateDisplay", () => {
  // El texto exacto depende de los datos de idioma (ICU) de Node, así que se verifican las
  // partes que importan (día de la semana, número y mes) y no la cadena completa.
  it.each([
    { fecha: "2026-12-14", partes: ["lunes", "14", "diciembre"] }, // el ejemplo de la captura: "lunes, 14 de diciembre"
    { fecha: "2026-01-01", partes: ["jueves", "1", "enero"] },
    { fecha: "2028-02-29", partes: ["martes", "29", "febrero"] },
    { fecha: "2026-12-31", partes: ["jueves", "31", "diciembre"] },
  ])("$fecha → contiene $partes", ({ fecha, partes }) => {
    const texto = formatDateDisplay(fecha).toLowerCase();

    for (const parte of partes) expect(texto).toContain(parte);
  });

  it("no incluye el año", () => {
    expect(formatDateDisplay("2026-12-14")).not.toContain("2026");
  });

  it("el día de la semana coincide con el calendario para todos los días de 2026 (sin desfase de zona)", () => {
    const nombres = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    const fallos = allDaysOf(2026).filter(
      (k) => !formatDateDisplay(k).toLowerCase().startsWith(nombres[weekday(k)])
    );

    expect(fallos).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe("LIMITACIONES CONOCIDAS · comportamiento actual con fechas inválidas", () => {
  /*
   * date.ts no valida el formato: confía en que la API lo haga. Estos tests DOCUMENTAN lo que
   * pasa hoy (pruebas de caracterización); si algún día se agrega validación, fallarán y habrá
   * que actualizarlos a propósito. Ver tests/KNOWN-LIMITATIONS.md (LIM-03 y LIM-04).
   */
  it("LIM-03: los años 0–99 se interpretan como 1900–1999 (rareza del constructor Date de JavaScript)", () => {
    expect(addDays("0001-01-01", 0)).toBe("1901-01-01");
    expect(addDays("0099-06-15", 0)).toBe("1999-06-15");
    // Desde el año 100 ya no se reinterpreta, pero el año no se rellena con ceros (queda de 3 dígitos).
    expect(addDays("0100-01-01", 0)).toBe("100-01-01");
  });

  it("LIM-04: una fecha imposible se 'normaliza' en silencio a otra fecha distinta", () => {
    expect(addDays("2026-13-45", 0)).toBe("2027-02-14"); // mes 13 día 45
    expect(addDays("2026-02-30", 0)).toBe("2026-03-02");
  });

  it("LIM-04: un texto que no es fecha produce 'NaN-NaN-NaN' en lugar de fallar", () => {
    expect(addDays("hola", 1)).toBe("NaN-NaN-NaN");
  });
});
