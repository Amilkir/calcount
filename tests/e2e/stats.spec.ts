import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { createFood, signIn, type SignedIn } from "./support/session";

// Perfil de signIn: meta 2099 kcal. Alimento de 1000 kcal por 100 g; tres días con registro en la semana:
//   ayer (−1)   200 g → 2000 kcal, desayuno   (−99 de la meta: dentro del ±10 %, "En meta")
//   −2          100 g → 1000 kcal, almuerzo   (−1099: "Por debajo")
//   −3          400 g → 4000 kcal, cena       (+1901: "Por encima")
// Promedio: 7000 / 3 = 2333 kcal; balance promedio: 2333,33 − 2099 = +234.
const MEAL_DAYS = [
  { ago: 1, grams: 200, slot: "BREAKFAST", kcal: 2000 },
  { ago: 2, grams: 100, slot: "LUNCH", kcal: 1000 },
  { ago: 3, grams: 400, slot: "DINNER", kcal: 4000 },
];

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function seedMeals(user: SignedIn) {
  const food = await createFood(user.api, { calories: 1000 });
  for (const d of MEAL_DAYS) {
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

test.describe("resumen y rangos", () => {
  test("los cuatro indicadores salen de los días registrados", async ({ page, context }) => {
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);

    await expect(value(page, "Días registrados")).toHaveText("3");
    await expect(tile(page, "Días registrados")).toContainText("de 7 en el rango");
    await expect(value(page, "Días en meta")).toHaveText("1");
    await expect(tile(page, "Días en meta")).toContainText("de 3 registrados (±10 %)");
    await expect(value(page, "Promedio diario")).toHaveText("2333");
    await expect(tile(page, "Promedio diario")).toContainText("meta promedio 2099");
    await expect(value(page, "Balance promedio")).toHaveText("+234");
    await expect(tile(page, "Balance promedio")).toContainText("por encima de tu meta");
  });

  test("sin registros muestra el aviso y guiones en los promedios", async ({ page, context }) => {
    await signIn(context);
    await openStats(page);

    await expect(page.getByText("No hay comidas registradas en este rango.")).toBeVisible();
    await expect(tile(page, "Días registrados")).toContainText("0");
    await expect(tile(page, "Promedio diario")).toContainText("—");
    await expect(tile(page, "Días en meta")).toContainText("sin registros");
  });

  test("cambiar el rango recalcula: 28 días suma los mismos tres, 7 días del pasado queda vacío", async ({ page, context }) => {
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);

    await page.getByRole("button", { name: "28 días" }).click();
    await expect(tile(page, "Días registrados")).toContainText("de 28 en el rango");
    await expect(tile(page, "Días registrados")).toContainText("3");

    await page.getByRole("button", { name: "Personalizado" }).click();
    await page.getByLabel("Desde").fill(daysAgo(20));
    await page.getByLabel("Hasta").fill(daysAgo(15));
    await expect(tile(page, "Días registrados")).toContainText("de 6 en el rango");
    await expect(page.getByText("No hay comidas registradas en este rango.")).toBeVisible();

    await page.getByLabel("Desde").fill(daysAgo(3));
    await page.getByLabel("Hasta").fill(daysAgo(2));
    await expect(tile(page, "Días registrados")).toContainText("de 2 en el rango");
    await expect(tile(page, "Días registrados")).toContainText("2");
    // 4000 y 1000 kcal: promedio 2500.
    await expect(tile(page, "Promedio diario")).toContainText("2500");
  });

  test("un rango al revés se marca como inválido", async ({ page, context }) => {
    await signIn(context);
    await openStats(page);

    await page.getByRole("button", { name: "Personalizado" }).click();
    await page.getByLabel("Desde").fill(daysAgo(1));
    await page.getByLabel("Hasta").fill(daysAgo(5));
    await expect(page.getByText("Elige un rango válido de hasta 366 días.")).toBeVisible();
  });

  test("el rango admite hasta 366 días y rechaza más", async ({ page, context }) => {
    await signIn(context);
    await openStats(page);
    await page.getByRole("button", { name: "Personalizado" }).click();

    await page.getByLabel("Desde").fill(daysAgo(365));
    await page.getByLabel("Hasta").fill(daysAgo(0));
    await expect(tile(page, "Días registrados")).toContainText("de 366 en el rango", { timeout: 45_000 }); // 366 días tarda más en calcularse en dev
    await expect(page.getByText("Elige un rango válido")).toHaveCount(0);

    await page.getByLabel("Desde").fill(daysAgo(366));
    await expect(page.getByText("Elige un rango válido de hasta 366 días.")).toBeVisible();
  });
});

test.describe("detalle por día", () => {
  test("cada día muestra consumido, meta y diferencia con su estado", async ({ page, context }) => {
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);
    await page.getByText("Detalle por día").click();

    await expect(row(page, daysAgo(1))).toContainText("2000");
    await expect(row(page, daysAgo(1))).toContainText("2099");
    await expect(row(page, daysAgo(1))).toContainText("−99 (En meta)");
    await expect(row(page, daysAgo(2))).toContainText("−1099 (Por debajo)");
    await expect(row(page, daysAgo(3))).toContainText("+1901 (Por encima)");
    await expect(row(page, daysAgo(4))).toContainText("Sin registro");

    // Del día más reciente al más antiguo del rango.
    const rows = page.locator("details table tbody tr");
    await expect(rows).toHaveCount(7);
    await expect(rows.first().locator("a")).toHaveAttribute("href", new RegExp(`date=${daysAgo(0)}$`));
    await expect(rows.last().locator("a")).toHaveAttribute("href", new RegExp(`date=${daysAgo(6)}$`));
  });

  test("Editar lleva al día elegido con lo que se registró", async ({ page, context }) => {
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);
    await page.getByText("Detalle por día").click();

    await row(page, daysAgo(2)).getByRole("link", { name: "Editar" }).click();
    await expect(page).toHaveURL(new RegExp(`\\?date=${daysAgo(2)}$`));
    await expect(page.getByText("Estás editando el")).toBeVisible();
    await expect(page.getByText(/Consumido:\s*1000\s*kcal/)).toBeVisible();

    await page.getByRole("link", { name: "Ir a hoy" }).click();
    await expect(page.getByText(/Consumido:\s*0\s*kcal/)).toBeVisible();
  });
});

test.describe("calorías por comida", () => {
  // Promedio por día registrado (3 días): desayuno 2000/3 = 667, almuerzo 1000/3 = 333, cena 4000/3 = 1333.
  // Participación sobre 7000: 29 %, 14 % y 57 %.
  test("reparte el promedio y la participación de cada comida", async ({ page, context }) => {
    const user = await signIn(context);
    await seedMeals(user);
    await openStats(page);

    const chart = page.getByRole("img", { name: "Calorías promedio por comida" });
    await expect(chart).toContainText(/Desayuno\s*667 kcal\s*· 29 %/);
    await expect(chart).toContainText(/Almuerzo\s*333 kcal\s*· 14 %/);
    await expect(chart).toContainText(/Cena\s*1333 kcal\s*· 57 %/);
    await expect(chart).toContainText(/Merienda\s*0 kcal\s*· 0 %/);
  });
});

test.describe("hábitos", () => {
  test("cuenta los días con agua cumplida, suplementos completos y deporte", async ({ page, context }) => {
    const user = await signIn(context);
    await user.api("PATCH", `/api/profiles/${user.profileId}`, {
      supplements: [{ id: "CREATINE", times: 1 }],
      sports: [{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }],
    });
    // Agua: 2800 ml es la meta de ese perfil. Ayer la cumple, anteayer no.
    await user.api("PUT", `/api/profiles/${user.profileId}/daily-logs`, {
      date: daysAgo(1), waterMl: 2800, supplementsTaken: ["CREATINE"],
    });
    await user.api("PUT", `/api/profiles/${user.profileId}/daily-logs`, {
      date: daysAgo(2), waterMl: 1000, sportsDone: [{ sport: "FOOTBALL", minutes: 60 }],
    });
    await openStats(page);

    await expect(page.getByText("Agua cumplida: 1 de 7 días")).toBeVisible();
    await expect(page.getByText("Suplementos completos: 1 de 7 días")).toBeVisible();
    await expect(page.getByText("día con deporte")).toBeVisible();
    // 60 min de fútbol, 80 kg, mantenimiento: 504 kcal × 0,95 = 479.
    await expect(page.getByText(/\+479 kcal sumadas a tus metas · Fútbol 1/)).toBeVisible();
  });
});

test.describe("evolución del peso", () => {
  test("se activa, se recuerda al recargar y compara contra la balanza", async ({ page, context }) => {
    const user = await signIn(context);
    // El peso vigente del perfil es el del registro más reciente (80 kg, como el perfil).
    for (const [ago, kg] of [[3, 82], [1, 80]]) {
      const res = await user.api("POST", `/api/profiles/${user.profileId}/weights`, { date: daysAgo(ago), weightKg: kg });
      expect(res.status).toBe(201);
    }
    await seedMeals(user);
    await openStats(page);

    const toggle = page.getByRole("switch", { name: "Mostrar" });
    await expect(toggle).not.toBeChecked();
    await expect(page.getByText("Actívalo para ver tu peso")).toBeVisible();

    await toggle.check({ force: true });
    await expect(page.getByRole("img", { name: "Evolución del peso" })).toBeVisible();
    await expect(page.getByText(/Balanza:\s*−2,0 kg/)).toBeVisible();
    // Esperado: (4000 − 2099) + (1000 − 2099) = 802 kcal ÷ 7700 ≈ +0,1 kg; distinto de lo que marca la balanza.
    await expect(page.getByText(/Según lo registrado:\s*\+0,1 kg/)).toBeVisible();

    await page.reload();
    await expect(page.getByRole("switch", { name: "Mostrar" })).toBeChecked();
    await expect(page.getByRole("img", { name: "Evolución del peso" })).toBeVisible();
  });

  test("sin pesos registrados avisa dónde registrarlos", async ({ page, context }) => {
    await signIn(context);
    await openStats(page);
    await page.getByRole("switch", { name: "Mostrar" }).check({ force: true });
    await expect(page.getByText("Todavía no registraste tu peso.")).toBeVisible();
  });

  test("eliminar un registro de peso pide confirmación y lo quita", async ({ page, context }) => {
    const user = await signIn(context);
    for (const [ago, kg] of [[3, 82], [1, 80]]) {
      await user.api("POST", `/api/profiles/${user.profileId}/weights`, { date: daysAgo(ago), weightKg: kg });
    }
    await user.api("PATCH", `/api/profiles/${user.profileId}`, { showWeightChart: true });
    await openStats(page);

    await page.getByText("Ver registros (2)").click();
    // El más reciente va primero.
    const items = page.locator("details", { hasText: "Ver registros" }).locator("li");
    await expect(items.first()).toContainText("80,0 kg");
    await expect(items.last()).toContainText("82,0 kg");

    const stored = async () =>
      (await user.api<{ logs: unknown[] }>("GET", `/api/profiles/${user.profileId}/weights`)).body.logs.length;

    page.once("dialog", (d) => d.dismiss());
    await page.getByRole("button", { name: "Eliminar" }).first().click();
    await page.waitForTimeout(500); // margen para detectar un borrado que no debía ocurrir
    expect(await stored()).toBe(2);
    await expect(page.getByText("Ver registros (2)")).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Eliminar" }).first().click();
    await expect(page.getByText("Ver registros (1)")).toBeVisible();
    expect(await stored()).toBe(1);
  });
});
