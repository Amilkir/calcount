# Limitaciones conocidas y hallazgos

Registro vivo de comportamientos que los tests encontraron o documentan y que **no son un error
corregido**. Cada entrada indica dónde está la prueba que la fija.

- **LIM-xx** — limitación confirmada por un test de caracterización (documenta el comportamiento de hoy).
  Si el comportamiento cambia, ese test falla a propósito y hay que actualizarlo junto con esta entrada.
- **HIP-xx** — hallazgo de la capa API: sale de leer el código o de una medición aislada y se resuelve con un test
  que lo reproduce contra la API real. Cada entrada indica si se corrigió y qué test lo verifica.

## Limitaciones confirmadas

### LIM-01 · Un día con registro parcial cuenta como día completo (ajuste adaptativo)
`estimateObservedTdee` promedia la ingesta de los días con calorías > 0. Si un día solo se registró
el desayuno (300 kcal), entra al promedio como si fuera la ingesta del día y sesga el gasto estimado
hacia abajo (ejemplo del test: 1887 kcal en lugar de 2000). El tope de ±25 % de `calories.ts` lo
acota, pero no lo corrige.
**Estado:** aceptado por ahora; la solución de negocio está por definir.
**Prueba:** `tests/unit/lib/adaptive.test.ts` → "LIM-01".

### LIM-02 · Bordes del formato de etiqueta en la descripción libre
- Una descripción vacía con etiqueta no vuelve idéntica de `format` a `parse` (la etiqueta queda dentro
  del texto). No es alcanzable desde la UI: el botón «Agregar» se deshabilita sin descripción.
- Espacios *después* de la etiqueta hacen que no se reconozca. Los datos que crea la app no los tienen.

**Estado:** sin impacto desde la UI; documentado.
**Prueba:** `tests/unit/lib/macros.test.ts` → "LIM-02".

### LIM-03 · Años 0–99 se interpretan como 1900–1999; el año no se rellena con ceros
`addDays("0001-01-01", 0)` devuelve `"1901-01-01"` (rareza del constructor `Date`), y para el año 100
devuelve `"100-01-01"`. Es alcanzable escribiendo el año `0001` en el campo «Desde» de las estadísticas,
que no tiene `min`. Efecto práctico: el rango resultante supera los 366 días y la API responde 400.
**Estado:** impacto bajo; documentado.
**Prueba:** `tests/unit/lib/date.test.ts` → "LIM-03".

### LIM-04 · `date.ts` no valida el formato; confía en que la API lo haga
`addDays("2026-13-45", 0)` devuelve `"2027-02-14"` y `addDays("hola", 1)` devuelve `"NaN-NaN-NaN"`.
Esto solo es seguro si **todas** las entradas se validan antes. Ver HIP-01 y HIP-02: al momento de escribir esto no todas lo hacían; `fix/date-validation` agregó esa validación en la API (ya en `main`) y `tests/api/` la verifica por HTTP.
**Prueba:** `tests/unit/lib/date.test.ts` → "LIM-04".

### LIM-05 · Borrar un alimento propio borra también sus registros y su lugar en las comidas
`Food` → `FoodEntry` y `MealTemplateItem` tienen `onDelete: Cascade`: al eliminar un alimento personalizado desaparecen
los registros de consumo que lo usaban (cambia el historial de calorías) y se quita de las comidas guardadas.
No se considera deseable.
**Estado:** registrado, sin cambio de código ni de esquema.
**Prueba:** `tests/api/foods.test.ts` → "LIM-05".

### LIM-06 · `PATCH /api/profiles/[id]` con JSON mal formado responde 200
A diferencia de `POST`, el cuerpo ilegible se trata como vacío: no cambia nada y responde 200 en lugar de 400.
**Estado:** sin corregir (no hay datos en riesgo).
**Prueba:** `tests/api/profiles.test.ts` → "LIM-06".

### Resuelto · Nombres de alimento repetidos
Antes, `@@unique([userId, name])` impedía dos alimentos con el mismo nombre. Ahora (migración `0012`) se permiten, y solo es
error (409) un alimento **idéntico** a otro propio o del catálogo: mismo nombre, unidad de porción, calorías y macros
(categoría, tipo e ícono no cuentan; un macro ausente equivale a null). Aplica al crear y al editar.
**Interfaz:** las listas distinguen los nombres repetidos por porción, calorías y macros.
**Pruebas:** `tests/api/foods.test.ts` → "nombres repetidos"; `tests/e2e/same-name-foods.spec.ts` (FOOD-E2E-10 y 11).

### Observación · Orden de validación y autorización en `POST /api/entries`
Se valida primero el cuerpo y después la propiedad del perfil: una fecha inválida da 400 incluso con el perfil de otro usuario.
No filtra datos, pero el orden queda fijado por `tests/api/entries.dates.test.ts`.

## Hallazgos de la capa API (HIP-xx)

> **Estado general:** HIP-01, HIP-02 y HIP-03 se arreglaron en `fix/date-validation` (ya en `main`)
> (`isCalendarDateKey` / `isAllowedLogDate` / `daysInclusive`) y **ahora están verificados por HTTP contra un servidor local**
> (`tests/api/`, nunca producción) y con mutation testing. HIP-05 (ver abajo) se corrigió después. HIP-04 sigue pendiente (prioridad baja).

### HIP-01 · Rutas de registros aceptan cualquier texto como fecha
`GET/POST /api/entries` y `GET /api/entries/summary` solo comprueban que la fecha sea un texto no vacío
(`isNonEmptyString`). Al crear un registro con `date: "hola"`, `snapshotDay` lo considera "reciente"
(`"hola" >= "2026-12-14"` es verdadero al comparar texto) y crearía un registro `DailyLog` con esa fecha.
La interfaz no permite enviarlo; una llamada directa a la API, sí.
**Estado:** arreglado (400 ante fechas que no son un día real). **Verificado por API:** `tests/api/entries.dates.test.ts` (escritura 400 sin guardar la comida ni el `DailyLog`; lectura de un día real futuro o antiguo = 200 con lista vacía, decisión confirmada).
**Cómo verificar:** test de API que envíe `date: "hola"` y revise la respuesta y la base local.

### HIP-02 · Rutas con regex aceptan fechas imposibles o futuras
`weights`, `daily-logs` y `stats` validan con `/^\d{4}-\d{2}-\d{2}$/`, que solo comprueba la **forma**:
`2026-13-45` y `9999-99-99` pasan. Además, el servidor no rechaza fechas futuras (`2099-01-01`);
solo la interfaz lo impide con `max=hoy`.
**Estado:** arreglado (día real, desde 2020-01-01, hasta hoy UTC + 1 día de margen). **Verificado por API:** `tests/api/weights.dates.test.ts` (bordes de fecha y de peso; un peso futuro rechazado no mueve el peso del perfil).
**Cómo verificar:** test de API sobre `POST /api/profiles/:id/weights`; incluir que un peso futuro ya no cambia el peso del perfil.

### HIP-03 · El rango de estadísticas se construye completo antes de comprobar el límite de 366 días
En `stats/route.ts`, `dateRange(start, end).length > MAX_RANGE_DAYS` genera todos los días antes de
rechazar. Como `dateRange` compara fechas como texto, `"10000-01-01" < "9999-12-31"` y el ciclo no se
detiene en el año 9999. Medición aislada en Node (misma lógica): `2000-01-01 → 9999-12-31` genera
35.8 millones de elementos en ~23 s. Requiere sesión iniciada.
**Estado:** arreglado (el tamaño se calcula por resta, sin construir la lista). **Verificado por API:** `tests/api/stats.range.test.ts` (2000-01-01 → 9999-12-31 da 400 en menos de 5 s frente a ~23 s antes; 366 días sí, 367 no).
**Cómo verificar:** test de API local con un rango enorme y medir tiempo de respuesta. **No** probar contra producción.

### HIP-04 · "Hoy" en el servidor puede diferir del día local del usuario
Regla confirmada: "hoy" es el día en la zona **local del usuario**. `toDateKey(new Date())` se ejecuta
también en el servidor (`targets.ts`: ventana adaptativa y `isSnapshotDate`), y allí la zona es UTC en
Cloudflare Workers. Entre las 19:00 y la medianoche (hora de Nueva York, por ejemplo) el servidor ya
está en "mañana". `isSnapshotDate` lo mitiga con un día de margen; la ventana adaptativa no.
**Estado:** prioridad baja: `page.tsx` usa una ventana de ±1 día y el Dashboard usa la fecha del navegador.
**Cómo verificar:** test de API/integración con el reloj simulado en distintas zonas.

### HIP-05 · `POST /api/entries` rechazado dejaba guardado el registro de metas del día
`snapshotDay` (que hace un `upsert` de `DailyLog` con las metas vigentes de hoy o ayer) se ejecutaba **antes** de validar la lista
`foods`, la comida guardada, el alimento libre o el alimento suelto. Una petición que terminaba en 400/404 no registraba nada, pero
dejaba el `DailyLog` del día y, con él, las metas congeladas en ese momento (afecta las estadísticas de un día sin comidas si el perfil
cambia después). Sin pérdida ni corrupción de datos: severidad baja.
**Estado:** arreglado (el snapshot se guarda justo antes de cada escritura exitosa). **Verificado por API:** `tests/api/entries.failed-writes.test.ts`
(12 caminos de rechazo, con perfil nuevo antes de cada caso; los 12 fallaban antes del arreglo). El camino exitoso sigue cubierto por
`entries.dates.test.ts` ("al registrar una comida de hoy se guardan las metas del día").
