# Tests de Calcount

Pirámide de pruebas del proyecto. Hoy existe la capa **unit**; API, E2E y CI completo vienen después.

```
        /\        E2E (Playwright)      → pendiente: pocos, flujos críticos
       /  \       API                   → pendiente: contratos y reglas del servidor
      /____\      Unit (Vitest)         → HECHO: lógica pura de src/lib
```

**Por qué esta forma:** las pruebas de abajo son rápidas, baratas y precisas (señalan la función que falla);
las de arriba son lentas y frágiles pero prueban el sistema integrado. Se invierte más abajo.

## Cómo correrlas

```powershell
npm test               # una pasada
npm run test:watch     # re-ejecuta al guardar
npm run test:coverage  # cobertura de src/lib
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
  KNOWN-LIMITATIONS.md   hallazgos y limitaciones (LIM-xx confirmadas, HIP-xx por verificar)
vitest.config.mts  alias @ → src, include tests/unit/**, TZ fijada
```

- **Espejo de `src/lib`:** dado un módulo, se sabe dónde está su test.
- **Helpers separados de los tests:** reutilizables por las capas API/E2E.
- **`vitest.config.mts` fija `TZ=America/New_York`:** las pruebas de fechas dependen de la zona y del
  horario de verano; sin fijarla, pasarían o fallarían según la máquina (y el CI corre en UTC).

## Técnicas usadas (y dónde verlas)

| Técnica | Para qué | Ejemplo |
|---|---|---|
| Tablas de decisión | reglas con varias condiciones (déficit, piso, embarazo) | `calories.test.ts`, `macros.test.ts` |
| Valores límite / particiones | umbrales (≥4 pesos, 14 días, 70 %) | `adaptive.test.ts` |
| Pairwise (all-pairs) | 19 factores: 39 casos cubren 1816 pares en vez de 3.6 mil millones de combinaciones | `calories.pairwise.test.ts` |
| Invariantes / propiedades | verdades que valen para cualquier entrada | `calories.pairwise.test.ts`, `date.test.ts` |
| Relaciones metamórficas | si cambio X de forma conocida, la salida cambia de forma conocida | `adaptive.test.ts` |
| Caracterización (`LIM-xx`) | fijar el comportamiento actual de un borde sin decidir si es correcto | `date.test.ts`, `macros.test.ts` |
| Relojes simulados | "hoy" y medianoche sin depender de la hora real | `date.test.ts` |
| TDD rojo → verde | el test se escribe y se ve fallar antes del arreglo | `body-fat.test.ts` |

## Convenciones

1. **El valor esperado sale de un cálculo independiente hecho a mano**, nunca de copiar lo que devuelve el
   código (si no, el test solo confirma lo que ya hace). Se anota el cálculo en un comentario.
2. **Un test, una razón para fallar**; el nombre dice la regla de negocio, no la función.
3. **Sin aleatoriedad ni reloj real:** el generador pairwise es determinista; las fechas usan fake timers.
4. **Evitar floats ambiguos en bordes:** usar valores exactos en binario (p. ej. 100 kg, no 81.2).
5. Un hallazgo que no se corrige se registra en `KNOWN-LIMITATIONS.md` con un test que lo fija.

## Un test que nunca falla no prueba nada

Para comprobar que los tests detectan errores se hizo **mutation testing manual**: se altera una línea
del código (`<` por `<=`, quitar un `*1.2`…) y se verifica que algún test falle. Resultado: calorías,
pairwise, adaptativo, macros y fechas (24 mutantes) detectados; un mutante `<`/`<=` sobrevivió al principio
y obligó a añadir el borde exacto de 14/20 días = 70 %. Pendiente: mutar `validate.ts`/`date-range`
(ver rama `fix/date-validation`).

## Pendiente en la capa unit (módulos puros sin test)

`stats-calc.ts`, `sports.ts`, `profile-input.ts`, `supplements.ts`, `daily-log.ts`, `text.ts`,
`autofill.ts`, `meals.ts`, `profile-form.ts`. Los tests de `validate.ts` y del rango de fechas llegan con
la rama `fix/date-validation`.

## CI

`.github/workflows/tests.yml` corre tipos (`tsc`) y `npm test` en cada pull request. **No** bloquea el
despliegue a producción (`deploy.yml` no se tocó): conectar ambos es una decisión pendiente.
