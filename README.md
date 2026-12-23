# Calcount

Aplicación web para llevar el registro diario de **calorías, macros, hidratación, suplementos, deporte y peso**.
En producción: **https://calcount.ck-vs.com**

Este repositorio tiene dos propósitos: es una app real y completa, y es un **portafolio de QA Automation**: una suite
de pruebas en tres capas, con mutation testing, que ya encontró y permitió corregir errores de la aplicación.
Si vienes por lo segundo, salta a [Calidad y pruebas](#calidad-y-pruebas).

## Qué hace

- **Cuenta:** registro con correo (verificación por enlace), inicio de sesión con correo o Google, recuperación de contraseña.
- **Perfil guiado:** un asistente calcula el gasto estimado con Mifflin-St Jeor, Harris-Benedict revisada o Katch-McArdle
  (si hay % de grasa) y propone calorías, macros y agua según el objetivo (déficit, mantenimiento, superávit).
- **Alimentos:** catálogo de 72 alimentos y alimentos propios (por 100 g o por unidad), con una regla para evitar duplicados
  idénticos y distinguir los de nombre repetido.
- **Registro diario:** cinco momentos del día, calorías restantes, comidas guardadas y autocompletado que sugiere cantidades
  para cerrar los macros del día.
- **Hábitos:** agua, suplementos con varias tomas y deportes que suman calorías a la meta del día.
- **Peso y estadísticas:** evolución del peso y resumen por rango de fechas (días en meta, promedios, balance, hábitos cumplidos).
- Una sección «Cómo calculamos» (`/faq`) que explica las fórmulas.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Cloudflare Workers (OpenNext) · Cloudflare D1 ·
Prisma 7 (adaptador D1) · Better Auth · Resend (correo).
Pruebas: Vitest 5 y Playwright. CI/CD: GitHub Actions.

## Calidad y pruebas

Pirámide de pruebas completa, ordenada de la más rápida y precisa a la más lenta e integrada:

| Capa | Herramienta | Cantidad | Qué responde |
|---|---|---|---|
| **Unit** | Vitest | 949 tests en 19 archivos | ¿La lógica pura es correcta? (cálculo de calorías y macros, fechas, validación del perfil, autocompletado, estadísticas…) |
| **API** | Vitest + `fetch` contra un servidor real | 576 tests en 16 archivos | ¿Cada ruta valida, autoriza y guarda lo correcto? Un usuario no puede ver ni tocar datos de otro. |
| **E2E** | Playwright (escritorio y móvil) | 78 tests × 2 proyectos | ¿Un usuario logra completar su objetivo en la pantalla? Incluye un recorrido completo, del registro al cierre de sesión. |

Todo corre contra un servidor y una base D1 **locales y aislados**; nunca contra producción.

**Lo que distingue este trabajo:**

- **Mutation testing manual** (más de 300 mutantes en las tres capas): se rompe una línea del código a propósito y se comprueba
  que algún test falle. Los mutantes que sobrevivieron se cerraron con tests nuevos o se documentaron como equivalentes
  (el cambio no altera el comportamiento observable). Resultados detallados en [tests/README.md](tests/README.md#un-test-que-nunca-falla-no-prueba-nada).
- **Técnicas de diseño:** tablas de decisión, valores límite, *pairwise* (39 casos cubren 1816 pares de 19 factores), invariantes y
  relaciones metamórficas, pruebas de autorización (IDOR), pruebas de caracterización y relojes simulados.
- **Valores esperados calculados a mano**, nunca copiados de lo que devuelve el código.
- **Nomenclatura trazable:** cada test de API y E2E se llama `FLUJO-NN [Concepto] detalle` (por ejemplo
  `ENTRY-55 [Efecto lateral] …` o `AUTH-E2E-09 [Flujo completo] …`), así que se filtra por flujo o por tipo de prueba.
- **CI** en cada pull request: typecheck + unit, API y E2E en paralelo, sin secretos y sin tocar producción.

### Errores que encontraron las pruebas

Registrados con su estado en [tests/KNOWN-LIMITATIONS.md](tests/KNOWN-LIMITATIONS.md):

| ID | Hallazgo | Estado |
|---|---|---|
| HIP-01 | `POST /api/entries` aceptaba cualquier texto como fecha y creaba un `DailyLog` con ella | Corregido y verificado por API |
| HIP-02 | Las rutas de peso, registro diario y estadísticas aceptaban fechas imposibles o futuras | Corregido y verificado por API |
| HIP-03 | Un rango de estadísticas enorme tardaba ~23 s en rechazarse (se construía antes de validar) | Corregido: 400 en menos de 5 s |
| HIP-05 | Un `POST /api/entries` rechazado (400/404) dejaba guardadas las metas del día | Corregido y verificado por API |
| LIM-01…06 | Limitaciones confirmadas y fijadas con tests de caracterización (p. ej. borrar un alimento borra sus registros) | Documentadas |

## Cómo correr el proyecto

Requisitos: Node 22.

```bash
npm install
npx prisma generate          # el cliente generado está en .gitignore
npm run db:migrate:local     # crea la base D1 local con el esquema
npm run db:seed:local        # carga el catálogo de alimentos
npm run dev                  # http://localhost:3000
```

Sin `RESEND_API_KEY` la app funciona, pero los correos (verificación, recuperación) no se envían: se avisa en la consola.
Los secretos de producción viven en el Worker de Cloudflare y no están en el repositorio.

### Pruebas

```powershell
npm test               # unit
npm run test:api       # API: levanta su propio servidor y base (~2 min)
npm run test:e2e       # E2E: Playwright, escritorio y móvil
```

En Windows, ejecútalas desde PowerShell. Guía completa, estructura, cómo filtrar por ID y cómo depurar un fallo:
[tests/README.md](tests/README.md).

## Despliegue

Cada push a `main` despliega a Cloudflare (`.github/workflows/deploy.yml`). Los pull requests corren
`.github/workflows/tests.yml`; qué checks bloquean el merge se configura en la regla de la rama.

## Estructura

```
src/app/          páginas y rutas de la API (App Router)
src/components/   interfaz
src/lib/          lógica pura: calorías, macros, fechas, validación, estadísticas
prisma/           esquema y catálogo de alimentos
migrations/       migraciones de D1
tests/            unit, API y E2E (ver tests/README.md)
```
