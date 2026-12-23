# Tests de Calcount

Pirámide de pruebas del proyecto. Existen las capas **unit**, **API** y **E2E** (las tres completas).

```
        /\        E2E (Playwright)      → HECHO: alta, acceso, alimentos, comidas, hábitos, peso, contraseña y estadísticas
       /  \       API (Vitest + fetch)  → HECHO: todas las rutas (contenido, validación, autorización)
      /____\      Unit (Vitest)         → HECHO: lógica pura de src/lib
```

**Por qué esta forma:** las pruebas de abajo son rápidas, baratas y precisas (señalan la función que falla);
las de arriba son lentas y frágiles pero prueban el sistema integrado. Se invierte más abajo.

## Cómo correrlas

```powershell
npm test               # unit: una pasada
npm run test:watch     # unit: re-ejecuta al guardar
npm run test:coverage  # unit: cobertura de src/lib
npm run test:api       # API: levanta su propio servidor y base de datos (~2 min)
npm run test:e2e       # E2E: Playwright, escritorio y móvil (~2 min)
```

Requisito: `npx prisma generate` al menos una vez (`sports.ts` importa `WorkoutType` del cliente generado,
que está en `.gitignore`).

> **Usar PowerShell o la terminal de VS Code, no Git Bash.** En esta máquina Vitest falla en Git Bash con
> `Cannot read properties of undefined (reading 'config')` (causa: forma de la ruta con la letra de unidad).
> Git Bash sirve para git; los tests se corren desde PowerShell.

## Estructura

```
tests/
  unit/lib/        un archivo por módulo de src/lib (espejo de la carpeta fuente)
  unit/helpers/    tests de los propios helpers de prueba
  helpers/         factories.ts (datos de prueba), pairwise.ts (generador all-pairs)
  api/             pruebas de API contra un servidor real (ver más abajo)
  e2e/             specs de Playwright y su soporte (support/)
  KNOWN-LIMITATIONS.md   hallazgos y limitaciones (LIM-xx confirmadas, HIP-xx hallazgos de la capa API)
vitest.config.mts       unit: alias @ → src, include tests/unit/**, TZ fijada
vitest.api.config.mts   API: include tests/api/**, arranque global, un archivo a la vez
playwright.config.ts    E2E: proyectos desktop y mobile, servidor propio en el puerto 3200
```

- **Espejo de `src/lib`:** dado un módulo, se sabe dónde está su test.
- **Helpers separados de los tests:** reutilizables por las capas API/E2E.
- **`vitest.config.mts` fija `TZ=America/New_York`:** las pruebas de fechas dependen de la zona y del
  horario de verano; sin fijarla, pasarían o fallarían según la máquina (y el CI corre en UTC).

## Capa API

Las pruebas hacen peticiones HTTP reales a `next dev` con una base D1 **local y aislada**. Nunca tocan
producción ni la base de desarrollo.

**Aislamiento (por qué existe `tests/api/wrangler.test.jsonc`):**
- Config de wrangler propio: otra base (`calcount-db-test`) en `node_modules/.cache/wrangler-test/`, que el
  arranque global **borra y recrea** en cada corrida. No comparte datos con `npm run dev`.
- **Sin `RESEND_API_KEY`:** el servidor de pruebas no puede enviar correos (la app solo avisa en consola).
- `next.config.ts` lee `CALCOUNT_WRANGLER_CONFIG` y `CALCOUNT_STATE_DIR`; sin ellas todo funciona como antes.
- Puerto 3100 (el de desarrollo es el 3000).

**Arranque global (`tests/api/global-setup.ts`):** borra la base de pruebas → aplica las migraciones →
siembra el catálogo (`prisma/seed.sql`) → levanta `next dev` (TZ=UTC) → crea y verifica seis usuarios → inicia sesión UNA vez por usuario → al terminar apaga el servidor.

| Usuario | Para qué |
|---|---|
| A | "la víctima": dueño de los datos que otros intentan leer o modificar |
| B | "el intruso": prueba que no puede acceder a datos de A ni de C |
| C | perfiles, pesos y registros por fecha (pruebas destructivas) |
| D | alimentos y comidas guardadas; copia de metas del registro diario |
| E | registros de comida, registro diario y contenido de estadísticas |
| F | creación y validación de perfiles |

Cada dominio tiene su usuario para que ningún archivo dependa de los datos de otro.

**Decisiones que conviene conocer:**
- **Verificación de correo:** la app exige correo verificado para iniciar sesión. El arranque global marca
  `emailVerified = 1` directamente en la base de PRUEBAS tras el signup real. El flujo del correo se probará en E2E.
- **Un solo login por usuario:** better-auth limita el login (429). Los tests usan `clientFor("A" … "F")`,
  que reutiliza la cookie creada en el arranque, en lugar de iniciar sesión otra vez.
- **Rate limit por IP:** los flujos de autenticación (`auth.flows.test.ts`) mandan una `cf-connecting-ip` propia por cliente (`anonymousWithOwnIp`), la única cabecera de IP que la app considera confiable; así cada test tiene su contador de intentos.
- **El servidor corre en UTC** y el catálogo global de alimentos viene sembrado, igual que en producción.
- **Los archivos corren uno tras otro** (`fileParallelism: false`): comparten base y límite de peticiones.
- **Independencia entre tests:** cada test crea o limpia lo que necesita (`ensureProfile`, `afterEach`). Ninguno
  supone el estado que dejó otro. Un `ensureProfile` es idempotente porque la API permite un solo perfil por cuenta.
- **Se verifica el EFECTO, no solo la respuesta:** un 404 dice lo que la API respondió, no lo que hizo. Tras un
  intento de intrusión se vuelve a leer el dato; tras un 400 se comprueba que no se guardó nada.
- **"Hoy" es el día UTC del servidor.** Si un test calcula una fecha justo antes de las 00:00 UTC y la petición
  llega después, los bordes "hoy+1 / hoy+2" se corren un día (ventana de segundos; ver `helpers/dates.ts`).

**Qué cubre hoy:**

| Archivo | Cubre |
|---|---|
| `auth.protection.test.ts` | AUTH-01–02: las 24 rutas protegidas responden 401 `No autenticado.` sin sesión y con una cookie falsa |
| `auth.flows.test.ts` | AUTH-03–24: registro, login, verificación por enlace, sesión, cierre de sesión, recuperación de contraseña y rate limit |
| `foods.test.ts` | FOOD-01–38: CRUD de alimentos, validación, propiedad, regla de duplicado idéntico (409) y borrado en cascada (LIM-05) |
| `meals.test.ts` | MEAL-01–24: CRUD de comidas guardadas, ítems, porciones y peso cocido, propiedad |
| `entries.crud.test.ts` | ENTRY-01–43: registros por alimento, libre, lista y comida guardada; PATCH/DELETE; propiedad |
| `daily-logs.test.ts` | LOG-01–22: agua, suplementos, deporte (kcal), actualización parcial, rango, copia de metas del día |
| `stats.content.test.ts` | STATS-01–10: totales, macros, `bySlot`, calorías sin macro, meta + deporte |
| `weights.test.ts` | WEIGHT-01–16: upsert, orden, sincronización del peso del perfil, borrado, intrusión |
| `profiles.test.ts` | PROFILE-01–33: creación y metas, límites de cada campo, PATCH, borrado en cascada, mass-assignment, LIM-06 |
| `profiles.authorization.test.ts` | PROFILE-34–37: B lee el perfil de A → 404, respuesta indistinguible de un perfil inexistente, sin filtrar datos |
| `profiles.write.test.ts` | PROFILE-38–44: B no puede modificar ni borrar el perfil de A; el dueño modifica y borra; segundo `DELETE` → 404 (no 500) |
| `weights.dates.test.ts` | WEIGHT-17–19: HIP-02: bordes de fecha (2020-01-01, hoy, hoy+1, hoy+2) y de peso (20, 400); nada se guarda al rechazar |
| `entries.dates.test.ts` | ENTRY-44–54: HIP-01: escritura vs. lectura de fechas, sin `DailyLog` basura, B no accede a comidas de C |
| `entries.failed-writes.test.ts` | ENTRY-55: HIP-05: una petición rechazada (400/404) no deja `DailyLog` guardado; 12 caminos de rechazo |
| `stats.range.test.ts` | STATS-11–17: HIP-03: rango enorme rechazado rápido; 366 sí, 367 no |
| `smoke.test.ts` | SMOKE-01–02: comprueba que la infraestructura funciona (si falla, el problema es el entorno) |

## Capa E2E (Playwright)

Un navegador real recorre la app. Responde si un usuario logra completar su objetivo a través de las pantallas;
las reglas de negocio ya las cubre la capa API, por eso son **pocos tests sobre flujos críticos**.

- **Entorno:** `playwright.config.ts` lanza `tests/e2e/support/start-server.ts`, que crea una base D1 local vacía
  (migraciones + catálogo) y levanta `next dev` en el puerto **3200**, con la salida en
  `node_modules/.cache/wrangler-e2e/state/server.log`. Sin `RESEND_API_KEY` y en UTC, igual que la capa API.
  Nunca toca producción.
- **Proyectos:** `desktop` (Chrome de escritorio) y `mobile` (Pixel 7): la app tiene vistas distintas en móvil.
  Cada test corre en los dos.
- **Datos:** cada test crea su propia cuenta (`support/accounts.ts`) y no depende de otros. Los enlaces de
  verificación se leen del log del servidor.
- **Sesión sin pasar por el login de la pantalla** (`support/session.ts`, `signIn`): cuenta verificada, perfil y
  alimentos se crean por API y la cookie se carga en el navegador. La UI solo se usa para lo que se prueba; el login
  visual ya lo cubre `access.spec.ts`. Los alimentos de prueba son propios de cada test, no del catálogo sembrado.
- **Zona horaria:** el navegador corre en UTC, igual que el servidor, para que "hoy" sea el mismo día.
- **Rate limit:** el navegador no manda `cf-connecting-ip`; el fixture de `support/fixtures.ts` le da una IP propia a
  cada test para que no compartan el límite de 3 intentos de login/registro.
- **Selectores:** por rol y texto visible (`getByRole`, `getByLabel`), no por clases ni testids.
- **Si falla:** Playwright guarda captura, video y *trace* en `test-results/`. Se abre con
  `npx playwright show-trace <archivo>.zip`. `npx playwright test --ui` permite depurar paso a paso.
- **Correr uno solo:** `npx playwright test access.spec.ts --project=desktop`. Desde PowerShell.
- Cada capa usa su propio puerto, base D1 y carpeta de build (`.next-api`, `.next-e2e`), para poder convivir con `npm run dev`. Correr API y E2E a la vez no está verificado.

| Archivo | Cubre |
|---|---|
| `onboarding.spec.ts` | PROFILE-E2E-01–02: alta completa (registro, correo sin verificar, enlace, wizard) y que la meta del wizard coincida con el día; wizard con datos incompletos |
| `register-food.spec.ts` | ENTRY-E2E-01–08: agregar un alimento por gramos (200 g × 130 kcal/100 g = 260), varios a la vez (gramos y unidades), registro libre, cantidad vacía, búsqueda sin resultados; editar, cancelar y eliminar; el resumen del día y la persistencia tras recargar |
| `foods.spec.ts` | FOOD-E2E-01–09: alimentos propios: crear y persistir, guardar deshabilitado sin nombre/calorías, alimento idéntico rechazado, mismo nombre con otras calorías permitido, editar (y editar a un duplicado), eliminar con confirmación, el catálogo global no tiene Editar/Eliminar |
| `same-name-foods.spec.ts` | FOOD-E2E-10–11: nombres repetidos al registrar: se distinguen por porción, calorías y macros, se suma el alimento elegido |
| `meals.spec.ts` | MEAL-E2E-01–12: comidas guardadas: crear, validaciones, por porciones, editar, eliminar sin alterar días ya registrados, cargar al día (con alimentos excluidos y cantidades cambiadas), registrar por porciones |
| `habits.spec.ts` | LOG-E2E-01–08: hidratación (sumar/restar, segmentos, meta alcanzada), suplementos con varias tomas, entrenamiento y deportes (kcal a mano: fútbol 60 min = +479, musculación = +319, ajuste de minutos, minutos inválidos), todo persistido tras recargar |
| `weight.spec.ts` | WEIGHT-E2E-01–05: registrar peso, reemplazo el mismo día, el peso nuevo mueve la meta de calorías (2219) y de agua, rango 20–400 |
| `password-reset.spec.ts` | AUTH-E2E-09–16: recuperar contraseña por la interfaz: pedir enlace (leído del log del servidor), cambiar y entrar con la nueva (la vieja deja de servir), correo inexistente con el mismo aviso, enlace de un solo uso, contraseña corta, token ausente o inventado |
| `stats.spec.ts` | STATS-E2E-01–12: estadísticas con tres días sembrados por API (2000/1000/4000 kcal): los cuatro indicadores, rangos de 7/28 días y personalizado (incluido el inválido), detalle por día con su estado, enlace Editar, calorías por comida, hábitos y evolución del peso (activar, recordar, eliminar registros) |
| `journey.spec.ts` | JOURNEY-E2E-01: recorrido completo de un usuario nuevo: registro y correo, datos básicos, perfil con suplemento y deporte, primera comida, tomas y deporte del día, estadísticas y cierre de sesión |
| `access.spec.ts` | AUTH-E2E-01–08: páginas protegidas redirigen al login; errores de login; cuenta sin verificar; sesión activa en /login; cerrar sesión |

**Pendiente:** nada previsto; los gráficos SVG se verifican por su texto, no por su forma.

Único cambio en `src/` para esta capa: `aria-label` en los botones Editar/Eliminar de `FoodsManager` y `MealsManager` (sin `data-testid`).

## Técnicas usadas (y dónde verlas)

| Técnica | Para qué | Ejemplo |
|---|---|---|
| Tablas de decisión | reglas con varias condiciones (déficit, piso, embarazo) | `calories.test.ts`, `macros.test.ts` |
| Valores límite / particiones | umbrales (≥4 pesos, 14 días, 70 %, 2020-01-01, 366 días) | `adaptive.test.ts`, `weights.dates.test.ts` |
| Pairwise (all-pairs) | 19 factores: 39 casos cubren 1816 pares en vez de 3.6 mil millones de combinaciones | `calories.pairwise.test.ts` |
| Invariantes / propiedades | verdades que valen para cualquier entrada | `calories.pairwise.test.ts`, `date.test.ts` |
| Relaciones metamórficas | si cambio X de forma conocida, la salida cambia de forma conocida | `adaptive.test.ts` |
| Caracterización (`LIM-xx`) | fijar el comportamiento actual de un borde sin decidir si es correcto | `date.test.ts`, `macros.test.ts` |
| Relojes simulados | "hoy" y medianoche sin depender de la hora real | `date.test.ts` |
| TDD rojo → verde | el test se escribe y se ve fallar antes del arreglo | `body-fat.test.ts` |
| Pruebas de autorización (IDOR) | un usuario no accede a datos de otro, ni siquiera sabe si existen | `profiles.*.test.ts` |
| Efecto, no solo respuesta | comprobar el estado real tras la petición | `profiles.write.test.ts`, `weights.dates.test.ts` |

## Nomenclatura y datos de prueba (API y E2E)

**1. Cada test lleva ID de flujo, etiqueta de concepto y detalle:** `FLUJO-NN [Concepto] detalle`.
En E2E el ID lleva `-E2E-` (`AUTH-E2E-01`) para que un ID no se repita entre capas. El `describe` nombra el flujo
(`describe("ENTRY · registros de comida")`) y el número es correlativo dentro del flujo. Unit no usa IDs.

| Flujo | Qué cubre |
|---|---|
| `AUTH` | registro, verificación, login, recuperación de contraseña, protección de rutas, cierre de sesión |
| `PROFILE` | creación y edición del perfil, metas calculadas, autorización sobre perfiles |
| `FOOD` | alimentos propios y del catálogo, duplicados, nombres repetidos |
| `MEAL` | comidas guardadas |
| `ENTRY` | registros de comida del día |
| `LOG` | agua, suplementos y deportes del día |
| `WEIGHT` | registros de peso |
| `STATS` | estadísticas y rangos |
| `SMOKE` | comprobación de la infraestructura |
| `JOURNEY` | recorridos completos de punta a punta (solo E2E) |

| Concepto | Qué se está probando |
|---|---|
| `[Contrato]` | forma y contenido de la respuesta o de la pantalla en el caso normal |
| `[Validación]` | entradas inválidas rechazadas con su mensaje |
| `[Autorización]` | quién puede o no puede acceder a qué (incluye sesión ausente) |
| `[Regla de negocio]` | cálculos y reglas del dominio (metas, kcal, duplicados) |
| `[Borde]` | valores límite y particiones |
| `[Efecto lateral]` | lo que queda (o no) guardado tras la petición, p. ej. HIP-05 |
| `[Seguridad]` | filtración de datos, mass-assignment, enumeración de cuentas |
| `[Interfaz]` | comportamiento de la pantalla (solo E2E) |
| `[Flujo completo]` | recorrido de varios pasos de un usuario (solo E2E) |

Se filtra con `-t`: `vitest run --config vitest.api.config.mts -t "ENTRY-"` (un flujo), `-t "\[Autorización\]"` (un concepto; `-t` es una expresión regular, por eso se escapan los corchetes),
`npx playwright test -g "E2E-"` (todo E2E).

**2. Valores esperados en un objeto al inicio del archivo.** Los cuerpos de petición, los mensajes de error y las cifras
esperadas se definen una vez en una constante (`const EXPECTED = { ... }`, o por bloque `describe`) y los tests la
referencian, sin literales sueltos repetidos. Si cambia un mensaje o un valor, se cambia en un solo lugar.

**3. Parametrizar cuando haya el mismo comportamiento con distintos datos** (`it.each` / tablas en API y unit, bucle sobre
una tabla en E2E). Cada fila lleva su propio nombre con el caso. No se parametriza lo que tiene pasos o aserciones distintas.

## Convenciones

1. **El valor esperado sale de un cálculo independiente hecho a mano**, nunca de copiar lo que devuelve el
   código (si no, el test solo confirma lo que ya hace). Se anota el cálculo en un comentario.
2. **Un test, una razón para fallar**; el nombre dice la regla de negocio, no la función.
3. **Sin aleatoriedad ni reloj real en unit:** el generador pairwise es determinista; las fechas usan fake timers.
   (En API el reloj es el real del servidor: por eso los bordes se calculan justo antes de enviar.)
4. **Evitar floats ambiguos en bordes:** usar valores exactos en binario (p. ej. 100 kg, no 81.2).
5. Un hallazgo que no se corrige se registra en `KNOWN-LIMITATIONS.md` con un test que lo fija.
6. **Un test pasa en verde no demuestra nada hasta verlo fallar** (ver siguiente sección).

## Un test que nunca falla no prueba nada

Para comprobar que los tests detectan errores se hizo **mutation testing manual**: se altera una línea
del código (`<` por `<=`, quitar un `*1.2`…), se verifica que algún test falle y se restaura con `git checkout`.

- **Unit:** calorías, pairwise, adaptativo, macros y fechas (24 mutantes) detectados; un mutante `<`/`<=`
  sobrevivió al principio y obligó a añadir el borde exacto de 14/20 días = 70 %.
- **API, autorización:** se quitó el filtro `userId` de `authorizeProfile` (`src/lib/session.ts`): fallaron 7 de
  14 tests de intrusión. Con el bug activo, B leyó, modificó y borró el perfil de A.
- **API, fechas y rangos** (`validate.ts` y `date.ts`), 6 mutantes:

| Mutante | Resultado |
|---|---|
| `>=` por `>` en el mínimo 2020-01-01 | detectado (2 tests) |
| `<=` por `<` en el límite hoy+1 | detectado (2 tests) |
| margen de +1 a +2 días | detectado (3 tests) |
| quitar el `+ 1` de `daysInclusive` (error de uno) | detectado (1 test) |
| `isAllowedLogDate` sin comprobar que la fecha sea real | detectado (11 tests) |
| quitar la comprobación del **día** del mes en `isCalendarDateKey` | **sobrevivió: mutante equivalente** |

El que sobrevivió no es un hueco de los tests: si el día no existe en el mes (30 de febrero, día 0),
`setUTCFullYear` desborda al mes siguiente o anterior y la comprobación del **mes** ya lo rechaza. La del día
es redundante y ninguna entrada puede distinguirla.

- **API, rutas nuevas**, 11 mutantes (todos detectados):

| Mutante | Tests que fallan |
|---|---|
| renombrar alimento sin chequeo de nombre repetido | 2 |
| calorías `<= 0` por `< 0` al crear alimento | 1 |
| quitar el filtro `userId` al editar un alimento | 2 |
| quitar el filtro `userId` al borrar una comida | 1 |
| quitar el filtro de dueño en `entries/[id]` | 1 |
| calorías por 100 g sin dividir entre 100 | 7 |
| agua máxima `>` por `>=` | 1 |
| quitar el redondeo del agua | 1 |
| peso del perfil tomado del registro más antiguo | 2 |
| edad máxima 120 → 121 | 1 |
| nombre de perfil máximo 50 → 51 | 1 |

- **E2E, interfaz** (el flujo de registrar comida, 10 mutantes, todos detectados): cálculo por 100 g sin dividir, botón
  Agregar habilitado sin cantidad, búsqueda que acepta todo, eliminar y editar que no hacen nada, total del momento +1,
  consumido del día duplicado, restantes = meta + consumido, registro libre +1 kcal y rótulo del botón de varios alimentos.
  En una ronda anterior (alta y acceso) sobrevivió 1 de 11: el gasto estimado del wizard, porque el objetivo muestra el
  mismo número y un `getByText(...).first()` aceptaba cualquiera de los dos. Se arregló comprobando cada dato en su bloque.
- **E2E, alimentos propios y comidas** (12 mutantes): 8 detectados a la primera. Sobrevivieron 4, todos corregidos con un test
  nuevo y re-detectados: botón Guardar cambios al editar un alimento sin validar calorías, calorías por porción de la
  tarjeta guardada (`*` en vez de `/`; el test solo miraba el formulario), cargar una comida al día con cantidad vacía o 0,
  y la aclaración de nombres repetidos en la tarjeta de la comida.
- **E2E, hábitos y peso** (22 mutantes): 18 detectados a la primera. Sobrevivieron 4: el botón de quitar toma de suplementos
  habilitado en 0 (se cerró con un test) y tres que no cambian el resultado final porque el servidor manda: las kcal de un
  deporte (marcar con 0 o no recalcular al cambiar minutos) y minutos 0 en el campo, que el servidor recalcula o rechaza antes
  de que se vea. Se dejan documentados como equivalentes; la regla está cubierta en los tests de API.
- **E2E, recuperar contraseña** (11 mutantes): 8 detectados a la primera. Sobrevivieron 3, todos cerrados con tests nuevos: correo
  no obligatorio al pedir el enlace, mínimo de 8 caracteres solo validado por el servidor (ahora se exige que lo frene el
  navegador antes) y un enlace con `error` que igual mostraba el formulario si traía token.
- **E2E, estadísticas** (19 mutantes): 12 detectados a la primera. Sobrevivieron 7, todos cerrados con tests nuevos o más
  estrictos: máximo de 366 días (no había test sobre el límite), cifras de las tarjetas (un `toContainText("1")` coincidía con
  "(±10 %)" y "2333" con "2333,33"; ahora se compara la cifra exacta), orden de las filas y de los registros de peso,
  el valor "esperado" del peso (solo se miraba la balanza) y el borrado sin confirmar (ahora se comprueba contra la API).
- **Unit, meals / sports / autofill** (62 mutantes): 55 detectados a la primera. Sobrevivieron 7, todos en `autofill.ts`: macros
  superados tratados como pendientes, grasa a 8 kcal/g, solo 3 barridos del solver, ítems con cantidad 0, ancla de unidades,
  y las dos variantes del ajuste final de calorías. Cinco se cerraron con tests nuevos de precisión (macros ±2 g, calorías a ±1
  kcal, proporción de macros, combinación entera con unidades). Los otros dos (`floor` en vez de `round` y quitar el ajuste final)
  quedan documentados como equivalentes: la búsqueda local de ±1 paso que corre antes llega al mismo resultado en los casos probados.
- **Unit, stats-calc / daily-log / supplements** (70 mutantes): 62 detectados a la primera. Sobrevivieron 8: 4 cerrados con tests
  (calorías en meta con un día por encima, ventana de 7 días de la tendencia de peso con un registro a 6 días, esperado vs. real
  usando el mantenimiento y no la meta, y el máximo de 30 caracteres en suplementos personalizados, que el test tomaba de la
  misma constante) y 4 equivalentes: `>`/`>=` y `<`/`<=` en el ±10 % (el desvío nunca vale exactamente 0,1 en coma flotante)
  y la guarda `meta > 0` de `allMacrosOn` (con meta 0 la división da Infinity o NaN y la comparación ya es falsa).
- **Unit, profile-input / profile-form / text** (59 mutantes): 55 detectados a la primera. Sobrevivieron 4: 1 real, 1 mal planteado
  y 2 equivalentes. El real: en `sleepHours` (múltiplos de 0,5) los casos "debajo/encima" usaban mín−1 y máx+1, así que mover el
  mínimo a 0 o el máximo a 13 no se notaba; ahora se prueba 0,5 y 12,5. Mal planteado: mi mutante `items.slice()` en vez de
  `[...items]` es equivalente por construcción; el mutante real (ordenar la lista original) sí se detecta. Equivalente: quitar la guarda
  `rule.kind !== "boolean"` antes de `nullable` (solo sirve para el tipado, las reglas booleanas no tienen `nullable`).

## Capa unit: sin pendientes

Todos los módulos puros de `src/lib` tienen test: `stats-calc.ts` (resumen, estados, exceso, tendencia de peso, formatos), `daily-log.ts`, `supplements.ts`, `meals.ts` (porciones, gramos cocidos, totales, validación), `sports.ts` (kcal por MET y objetivo, planes, lectura de datos guardados), `autofill.ts` (por propiedades: cantidades enteras, topes, calorías exactas; es un optimizador numérico), `profile-input.ts` (tabla de reglas por campo: rangos, enteros, múltiplos, null, orden de validación), `profile-form.ts` y `text.ts` (normalización y orden alfabético en español).

## Pendiente en la capa API

- HIP-04 (zona horaria): prioridad baja, requiere simular el reloj del servidor.
- `ECONNRESET` aislado visto una vez en el arranque global (no se repitió): vigilar si reaparece.

## CI

`.github/workflows/tests.yml` corre en cada pull request tres jobs en paralelo:
- **Typecheck and unit tests:** `tsc` y `npm test`.
- **API tests:** `npm run test:api` (servidor y base D1 locales, sin secretos; ~2 min). Si falla sube `server.log`
  como artefacto `api-server-log`.
- **E2E tests:** `npm run test:e2e` (Chromium, escritorio y móvil, servidor y base locales). Si falla sube
  `playwright-report`, `test-results` (captura, video y *trace*) y `server.log` como artefacto `e2e-report`.

**Qué bloquea el merge:** hoy son obligatorios *Typecheck and unit tests* y *API tests*. *E2E tests* corre en cada PR pero
**no es obligatorio** (decisión por ahora; se puede activar cuando se quiera).
Para cambiarlo: Settings → Rules (o Branches) → regla de `main` → "Require status checks to pass" → elegir el check
(solo aparece después de haber corrido una vez). Para quitarlo en una emergencia basta desmarcarlo ahí; no hace falta tocar código.

**Si un job falla:** abrir el job en la pestaña Actions, leer el paso que falló, bajar el artefacto y reproducir en local
desde PowerShell (`npm run test:api` o `npm run test:e2e`). Un test E2E que falla una vez y pasa al repetirlo es
probablemente una intermitencia del servidor de desarrollo compilando en frío; repetirlo aislado con `npx playwright test -g "ID"`.

El despliegue a producción (`deploy.yml`) no depende de estos tests: corre en cada push a `main` y no se tocó.
