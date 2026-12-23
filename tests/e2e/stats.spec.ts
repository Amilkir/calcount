import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { createFood, signIn, type SignedIn } from "./support/session";

// Perfil de signIn: meta 2099 kcal. Alimento de 1000 kcal por 100 g; tres días con registro en la semana:
//   ayer (−1)   200 g → 2000 kcal, desayuno   (−99 de la meta: dentro del ±10 %, "En meta")
//   −2          100 g → 1000 kcal, almuerzo   (−1099: "Por debajo")
//   −3          400 g → 4000 kcal, cena       (+1901: "Por encima")
// Promedio: 7000 / 3 = 2333 kcal; balance promedio: 2333,33 − 2099 = +234.
const EXPECTED = {
  foodCalories: 1000,
  mealDays: [
    { ago: 1, grams: 200, slot: "BREAKFAST", kcal: 2000 },
    { ago: 2, grams: 100, slot: "LUNCH", kcal: 1000 },
    { ago: 3, grams: 400, slot: "DINNER", kcal: 4000 },
  ],
  noRecordsMessage: "No hay comidas registradas en este rango.",
  invalidRangeMessage: "Elige un rango válido de hasta 366 días.",
  indicators: {
    registered: { value: "3", detail: "de 7 en el rango" },
    onGoal: { value: "1", detail: "de 3 registrados (±10 %)" },
    average: { value: "2333", detail: "meta promedio 2099" },
    balance: { value: "+234", detail: "por encima de tu meta" },
  },
  empty: { registered: "0", average: "—", onGoal: "sin registros" },
  ranges: {
    last28: "de 28 en el rango",
    pastFrom: 20, pastTo: 15, pastDetail: "de 6 en el rango",
    twoDaysFrom: 3, twoDaysTo: 2, twoDaysDetail: "de 2 en el rango", twoDaysCount: "2",
    // 4000 y 1000 kcal: promedio 2500.
    twoDaysAverage: "2500",
    reversedFrom: 1, reversedTo: 5,
    maxFrom: 365, maxTo: 0, maxDetail: "de 366 en el rango", overMaxFrom: 366,
  },
  // Detalle por día (la meta es 2099).
  detail: {
    yesterday: ["2000", "2099", "−99 (En meta)"],
    twoAgo: "−1099 (Por debajo)",
    threeAgo: "+1901 (Por encima)",
    fourAgo: "Sin registro",
    rowCount: 7,
    editedConsumed: /Consumido:\s*1000\s*kcal/,
    todayConsumed: /Consumido:\s*0\s*kcal/,
  },
  // Promedio por día registrado (3 días): desayuno 2000/3 = 667, almuerzo 1000/3 = 333, cena 4000/3 = 1333.
  // Participación sobre 7000: 29 %, 14 % y 57 %.
  byMeal: [
    /Desayuno\s*667 kcal\s*· 29 %/,
    /Almuerzo\s*333 kcal\s*· 14 %/,
    /Cena\s*1333 kcal\s*· 57 %/,
    /Merienda\s*0 kcal\s*· 0 %/,
  ],
  habits: {
    profile: { supplements: [{ id: "CREATINE", times: 1 }], sports: [{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }] },
    // Agua: 2800 ml es la meta de ese perfil. Ayer la cumple, anteayer no.
    yesterdayLog: { waterMl: 2800, supplementsTaken: ["CREATINE"] },
    twoAgoLog: { waterMl: 1000, sportsDone: [{ sport: "FOOTBALL", minutes: 60 }] },
    water: "Agua cumplida: 1 de 7 días",
    supplements: "Suplementos completos: 1 de 7 días",
    sportDay: "día con deporte",
    // 60 min de fútbol, 80 kg, mantenimiento: 504 kcal × 0,95 = 479.
    sportCredit: /\+479 kcal sumadas a tus metas · Fútbol 1/,
  },
  weight: {
    // El peso vigente del perfil es el del registro más reciente (80 kg, como el perfil).
    logs: [[3, 82], [1, 80]] as [number, number][],
    scale: /Balanza:\s*−2,0 kg/,
    // Esperado: (4000 − 2099) + (1000 − 2099) = 802 kcal ÷ 7700 ≈ +0,1 kg; distinto de lo que marca la balanza.
    registered: /Según lo registrado:\s*\+0,1 kg/,
    hint: "Actívalo para ver tu peso",
    none: "Todavía no registraste tu peso.",
    list: { summary: "Ver registros (2)", afterDelete: "Ver registros (1)", first: "80,0 kg", last: "82,0 kg", storedBefore: 2, storedAfter: 1 },
  },
};

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function seedMeals(user: SignedIn) {
  const food = await createFood(user.api, { calories: EXPECTED.foodCalories });
  for (const d of EXPECTED.mealDays) {
    const res = await user.api("POST", "/api/entries", {
      profileId: user.profileId,
      date: daysAgo(d.ago),
      mealSlot: d.slot,
      foodId: food.id,
      quantity: d.grams,
    });
    expect(res.status).toBe(201);
  }
}

const tile = (page: Page, label: string): Locator =>
  page.getByText(label, { exact: true }).locator("xpath=..");

/** Solo la cifra grande de la tarjeta (sin la etiqueta ni el detalle). */
const value = (page: Page, label: string): Locator => tile(page, label).locator("span").nth(1);

const row = (page: Page, date: string): Locator =>
  page.locator("tr", { has: page.locator(`a[href$="?date=${date}"]`) });

async function openStats(page: Page) {
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "Estadísticas" })).toBeVisible();
  // Los datos cargados indican que la página ya está lista para recibir clics.
  await expect(tile(page, "Días registrados")).toContainText("en el rango");
}

test.describe("STATS · resumen y rangos", () => {
  test("STATS-E2E-01 [Contrato] los cuatro indicadores salen de los días registrados", async ({ page, context }) => {
    const e = EXPECTED.indicators;
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);

    await expect(value(page, "Días registrados")).toHaveText(e.registered.value);
    await expect(tile(page, "Días registrados")).toContainText(e.registered.detail);
    await expect(value(page, "Días en meta")).toHaveText(e.onGoal.value);
    await expect(tile(page, "Días en meta")).toContainText(e.onGoal.detail);
    await expect(value(page, "Promedio diario")).toHaveText(e.average.value);
    await expect(tile(page, "Promedio diario")).toContainText(e.average.detail);
    await expect(value(page, "Balance promedio")).toHaveText(e.balance.value);
    await expect(tile(page, "Balance promedio")).toContainText(e.balance.detail);
  });

  test("STATS-E2E-02 [Borde] sin registros muestra el aviso y guiones en los promedios", async ({ page, context }) => {
    const e = EXPECTED.empty;
    await signIn(context);
    await openStats(page);

    await expect(page.getByText(EXPECTED.noRecordsMessage)).toBeVisible();
    await expect(tile(page, "Días registrados")).toContainText(e.registered);
    await expect(tile(page, "Promedio diario")).toContainText(e.average);
    await expect(tile(page, "Días en meta")).toContainText(e.onGoal);
  });

  test("STATS-E2E-03 [Regla de negocio] cambiar el rango recalcula: 28 días suma los mismos tres, 7 días del pasado queda vacío", async ({ page, context }) => {
    const e = EXPECTED.ranges;
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);

    await page.getByRole("button", { name: "28 días" }).click();
    await expect(tile(page, "Días registrados")).toContainText(e.last28);
    await expect(tile(page, "Días registrados")).toContainText(EXPECTED.indicators.registered.value);

    await page.getByRole("button", { name: "Personalizado" }).click();
    await page.getByLabel("Desde").fill(daysAgo(e.pastFrom));
    await page.getByLabel("Hasta").fill(daysAgo(e.pastTo));
    await expect(tile(page, "Días registrados")).toContainText(e.pastDetail);
    await expect(page.getByText(EXPECTED.noRecordsMessage)).toBeVisible();

    await page.getByLabel("Desde").fill(daysAgo(e.twoDaysFrom));
    await page.getByLabel("Hasta").fill(daysAgo(e.twoDaysTo));
    await expect(tile(page, "Días registrados")).toContainText(e.twoDaysDetail);
    await expect(tile(page, "Días registrados")).toContainText(e.twoDaysCount);
    // 4000 y 1000 kcal: promedio 2500.
    await expect(tile(page, "Promedio diario")).toContainText(e.twoDaysAverage);
  });

  test("STATS-E2E-04 [Validación] un rango al revés se marca como inválido", async ({ page, context }) => {
    const e = EXPECTED.ranges;
    await signIn(context);
    await openStats(page);

    await page.getByRole("button", { name: "Personalizado" }).click();
    await page.getByLabel("Desde").fill(daysAgo(e.reversedFrom));
    await page.getByLabel("Hasta").fill(daysAgo(e.reversedTo));
    await expect(page.getByText(EXPECTED.invalidRangeMessage)).toBeVisible();
  });

  test("STATS-E2E-05 [Borde] el rango admite hasta 366 días y rechaza más", async ({ page, context }) => {
    const e = EXPECTED.ranges;
    await signIn(context);
    await openStats(page);
    await page.getByRole("button", { name: "Personalizado" }).click();

    await page.getByLabel("Desde").fill(daysAgo(e.maxFrom));
    await page.getByLabel("Hasta").fill(daysAgo(e.maxTo));
    await expect(tile(page, "Días registrados")).toContainText(e.maxDetail, { timeout: 45_000 }); // 366 días tarda más en calcularse en dev
    await expect(page.getByText("Elige un rango válido")).toHaveCount(0);

    await page.getByLabel("Desde").fill(daysAgo(e.overMaxFrom));
    await expect(page.getByText(EXPECTED.invalidRangeMessage)).toBeVisible();
  });
});

test.describe("STATS · detalle por día", () => {
  test("STATS-E2E-06 [Contrato] cada día muestra consumido, meta y diferencia con su estado", async ({ page, context }) => {
    const e = EXPECTED.detail;
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);
    await page.getByText("Detalle por día").click();

    for (const text of e.yesterday) await expect(row(page, daysAgo(1))).toContainText(text);
    await expect(row(page, daysAgo(2))).toContainText(e.twoAgo);
    await expect(row(page, daysAgo(3))).toContainText(e.threeAgo);
    await expect(row(page, daysAgo(4))).toContainText(e.fourAgo);

    // Del día más reciente al más antiguo del rango.
    const rows = page.locator("details table tbody tr");
    await expect(rows).toHaveCount(e.rowCount);
    await expect(rows.first().locator("a")).toHaveAttribute("href", new RegExp(`date=${daysAgo(0)}$`));
    await expect(rows.last().locator("a")).toHaveAttribute("href", new RegExp(`date=${daysAgo(6)}$`));
  });

  test("STATS-E2E-07 [Interfaz] Editar lleva al día elegido con lo que se registró", async ({ page, context }) => {
    const e = EXPECTED.detail;
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);
    await page.getByText("Detalle por día").click();

    await row(page, daysAgo(2)).getByRole("link", { name: "Editar" }).click();
    await expect(page).toHaveURL(new RegExp(`\\?date=${daysAgo(2)}$`));
    await expect(page.getByText("Estás editando el")).toBeVisible();
    await expect(page.getByText(e.editedConsumed)).toBeVisible();

    await page.getByRole("link", { name: "Ir a hoy" }).click();
    await expect(page.getByText(e.todayConsumed)).toBeVisible();
  });
});

test.describe("STATS · calorías por comida", () => {
  test("STATS-E2E-08 [Regla de negocio] reparte el promedio y la participación de cada comida", async ({ page, context }) => {
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);

    const chart = page.getByRole("img", { name: "Calorías promedio por comida" });
    for (const line of EXPECTED.byMeal) await expect(chart).toContainText(line);
  });
});

test.describe("STATS · hábitos", () => {
  test("STATS-E2E-09 [Regla de negocio] cuenta los días con agua cumplida, suplementos completos y deporte", async ({ page, context }) => {
    const e = EXPECTED.habits;
    const user = await signIn(context);
    await user.api("PATCH", `/api/profiles/${user.profileId}`, e.profile);
    await user.api("PUT", `/api/profiles/${user.profileId}/daily-logs`, { date: daysAgo(1), ...e.yesterdayLog });
    await user.api("PUT", `/api/profiles/${user.profileId}/daily-logs`, { date: daysAgo(2), ...e.twoAgoLog });
    await openStats(page);

    await expect(page.getByText(e.water)).toBeVisible();
    await expect(page.getByText(e.supplements)).toBeVisible();
    await expect(page.getByText(e.sportDay)).toBeVisible();
    await expect(page.getByText(e.sportCredit)).toBeVisible();
  });
});

test.describe("STATS · evolución del peso", () => {
  test("STATS-E2E-10 [Flujo completo] se activa, se recuerda al recargar y compara contra la balanza", async ({ page, context }) => {
    const e = EXPECTED.weight;
    const user = await signIn(context);
    for (const [ago, kg] of e.logs) {
      const res = await user.api("POST", `/api/profiles/${user.profileId}/weights`, { date: daysAgo(ago), weightKg: kg });
      expect(res.status).toBe(201);
    }
    await seedMeals(user);
    await openStats(page);

    const toggle = page.getByRole("switch", { name: "Mostrar" });
    await expect(toggle).not.toBeChecked();
    await expect(page.getByText(e.hint)).toBeVisible();

    await toggle.check({ force: true });
    await expect(page.getByRole("img", { name: "Evolución del peso" })).toBeVisible();
    await expect(page.getByText(e.scale)).toBeVisible();
    await expect(page.getByText(e.registered)).toBeVisible();

    await page.reload();
    await expect(page.getByRole("switch", { name: "Mostrar" })).toBeChecked();
    await expect(page.getByRole("img", { name: "Evolución del peso" })).toBeVisible();
  });

  test("STATS-E2E-11 [Borde] sin pesos registrados avisa dónde registrarlos", async ({ page, context }) => {
    await signIn(context);
    await openStats(page);
    await page.getByRole("switch", { name: "Mostrar" }).check({ force: true });
    await expect(page.getByText(EXPECTED.weight.none)).toBeVisible();
  });

  test("STATS-E2E-12 [Efecto lateral] eliminar un registro de peso pide confirmación y lo quita", async ({ page, context }) => {
    const e = EXPECTED.weight;
    const user = await signIn(context);
    for (const [ago, kg] of e.logs) {
      await user.api("POST", `/api/profiles/${user.profileId}/weights`, { date: daysAgo(ago), weightKg: kg });
    }
    await user.api("PATCH", `/api/profiles/${user.profileId}`, { showWeightChart: true });
    await openStats(page);

    await page.getByText(e.list.summary).click();
    // El más reciente va primero.
    const items = page.locator("details", { hasText: "Ver registros" }).locator("li");
    await expect(items.first()).toContainText(e.list.first);
    await expect(items.last()).toContainText(e.list.last);

    const stored = async () =>
      (await user.api<{ logs: unknown[] }>("GET", `/api/profiles/${user.profileId}/weights`)).body.logs.length;

    page.once("dialog", (d) => d.dismiss());
    await page.getByRole("button", { name: "Eliminar" }).first().click();
    await page.waitForTimeout(500); // margen para detectar un borrado que no debía ocurrir
    expect(await stored()).toBe(e.list.storedBefore);
    await expect(page.getByText(e.list.summary)).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Eliminar" }).first().click();
    await expect(page.getByText(e.list.afterDelete)).toBeVisible();
    expect(await stored()).toBe(e.list.storedAfter);
  });
});
