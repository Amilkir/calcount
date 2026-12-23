import type { Locator, Page } from "@playwright/test";
import { newAccount, verificationLink } from "./support/accounts";
import { expect, test } from "./support/fixtures";

/**
 * Valores del recorrido. Hombre, 30 años, 175 cm, 80 kg, sedentario (el wizard parte con ese nivel):
 *   BMR Mifflin-St Jeor = 10·80 + 6.25·175 − 5·30 + 5 = 1748.75; × 1.2 = 2098.5 → 2099 kcal (mantenimiento).
 * Fútbol, 60 min, 80 kg, mantenimiento: 60 × (7 − 1) × 3,5 × 80 / 200 = 504 kcal × 0,95 = 478,8 → +479.
 * Arroz cocido (catálogo): 130 kcal por 100 g → 200 g = 260 kcal.
 */
const JOURNEY = {
  basics: { name: "Ana", sex: "Masculino", age: "30", heightCm: "175", weightKg: "80" },
  goalKcal: 2099,
  supplement: { label: "Creatina", timesPerDay: 2 },
  sport: { label: "Fútbol", minutes: 60, perWeek: 2, creditKcal: 479 },
  meal: { slot: "Desayuno", food: "Arroz cocido", grams: 200, kcal: 260 },
  stats: { rangeDays: 7, registeredDays: 1 },
};

const goalWithSport = JOURNEY.goalKcal + JOURNEY.sport.creditKcal;

const card = (page: Page, title: string): Locator =>
  page.getByRole("heading", { name: title, exact: true }).locator("xpath=ancestor::div[2]");

const tile = (page: Page, label: string): Locator => page.getByText(label, { exact: true }).locator("xpath=..");

test("JOURNEY-E2E-01 [Flujo completo] registro → perfil → primera comida → suplementos y deporte → estadísticas → cierre de sesión", async ({
  page,
}) => {
  const account = newAccount();
  const { basics, supplement, sport, meal, stats } = JOURNEY;

  await test.step("registro: crea la cuenta y activa el correo con el enlace", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Crear cuenta gratis" }).click();
    await page.getByLabel("Nombre").fill(account.name);
    await page.getByLabel("Correo").fill(account.email);
    await page.getByLabel("Contraseña").fill(account.password);
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByText("Revisa tu correo")).toBeVisible();

    await page.goto(await verificationLink(account.email));
    await expect(page).toHaveURL(/\/profiles\/new$/);
  });

  await test.step("datos básicos: el wizard calcula el gasto estimado", async () => {
    await page.getByLabel("Nombre").fill(basics.name);
    await page.getByLabel("Sexo").selectOption({ label: basics.sex });
    await page.getByLabel("Edad (años)").fill(basics.age);
    await page.getByLabel("Altura (cm)").fill(basics.heightCm);
    await page.getByLabel("Peso (kg)").fill(basics.weightKg);
    await page.getByRole("button", { name: "Calcular mis calorías" }).click();

    await expect(page.getByRole("heading", { name: `¡Fantástico, ${basics.name}!` })).toBeVisible();
    await expect(page.getByText("Gasto total estimado", { exact: true }).locator("..")).toContainText(
      `${JOURNEY.goalKcal} kcal/día`
    );
  });

  await test.step("completa el perfil: un suplemento y un deporte", async () => {
    await page.getByRole("button", { name: "Completar datos para un cálculo más certero" }).click();

    await page.getByRole("tab", { name: "Metabolismo y salud" }).click();
    await page.getByLabel("Tomo suplementos de forma recurrente").check();
    await page.getByLabel("Suplemento 1", { exact: true }).selectOption({ label: supplement.label });
    await page.getByLabel("Veces por día del suplemento 1").selectOption(String(supplement.timesPerDay));

    await page.getByRole("tab", { name: "Actividad y deportes" }).click();
    await page.getByLabel("Practico algún deporte").check();
    await page.getByLabel("Deporte 1", { exact: true }).selectOption({ label: sport.label });
    await page.getByLabel("Minutos por sesión del deporte 1").fill(String(sport.minutes));
    await page.getByLabel("Veces por semana del deporte 1").fill(String(sport.perWeek));

    await page.getByRole("button", { name: "Refinar mi cálculo de calorías" }).click();
    await expect(page.getByRole("heading", { name: `¡Listo, ${basics.name}!` })).toBeVisible();
  });

  await test.step("primer día: meta calculada y sin consumo", async () => {
    await page.getByRole("link", { name: "Empezar a cargar mis comidas" }).click();

    await expect(page).toHaveURL(/\/profiles\/[^/]+$/);
    await expect(page.getByText(new RegExp(`Meta:\\s*${JOURNEY.goalKcal}\\s*kcal`))).toBeVisible();
    await expect(page.getByText(/Consumido:\s*0\s*kcal/)).toBeVisible();
  });

  await test.step("primera comida: agrega arroz al desayuno", async () => {
    const slot = card(page, meal.slot);
    await slot.getByRole("button", { name: "+ Agregar alimento" }).click();
    const dialog = page.getByRole("dialog", { name: `Agregar a ${meal.slot}` });
    await dialog.getByLabel("Buscar alimento").fill(meal.food);
    await dialog.getByRole("button", { name: `Sumar ${meal.food}` }).click();
    await dialog.getByLabel(`Cantidad de ${meal.food}`).fill(String(meal.grams));
    await expect(dialog.getByText(`Total ${meal.kcal} kcal`)).toBeVisible();
    await dialog.getByRole("button", { name: "Agregar", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(card(page, meal.slot).getByText(meal.food)).toBeVisible();
    await expect(page.getByText(new RegExp(`Consumido:\\s*${meal.kcal}\\s*kcal`))).toBeVisible();
  });

  await test.step("suplementos: marca todas las tomas del día", async () => {
    const supplements = card(page, "Suplementos");
    await expect(supplements.getByRole("group", { name: supplement.label })).toContainText(`0/${supplement.timesPerDay}`);

    for (let i = 0; i < supplement.timesPerDay; i++) {
      await supplements.getByRole("button", { name: `Marcar una toma de ${supplement.label}` }).click();
    }
    await expect(supplements.getByRole("group", { name: supplement.label })).toContainText(
      `${supplement.timesPerDay}/${supplement.timesPerDay}`
    );
    await expect(supplements).toContainText("Todos tomados");
  });

  await test.step("deporte: marcarlo suma sus kcal a la meta del día", async () => {
    const sports = card(page, "Entrenamiento / Deportes");
    await expect(sports).toContainText(`${sport.minutes} min · +${sport.creditKcal} kcal`);

    await sports.getByRole("checkbox", { name: sport.label }).check();
    await expect(sports).toContainText(`+${sport.creditKcal} kcal a tu meta`);
    const goalText = page.locator("p", { hasText: /^Meta:/ }).locator("span");
    await expect.poll(async () => Number(await goalText.innerText())).toBe(goalWithSport);
  });

  await test.step("estadísticas: reflejan la comida, los suplementos y el deporte", async () => {
    await page.goto("/stats");
    await expect(page.getByRole("heading", { name: "Estadísticas" })).toBeVisible();

    const registered = tile(page, "Días registrados");
    await expect(registered).toContainText(`de ${stats.rangeDays} en el rango`);
    await expect(registered.locator("span").nth(1)).toHaveText(String(stats.registeredDays));
    await expect(tile(page, "Promedio diario").locator("span").nth(1)).toHaveText(String(meal.kcal));
    await expect(page.getByText(`Suplementos completos: ${stats.registeredDays} de ${stats.rangeDays} días`)).toBeVisible();
    await expect(page.getByText("día con deporte")).toBeVisible();
    await expect(page.getByText(new RegExp(`\\+${sport.creditKcal} kcal sumadas a tus metas · ${sport.label} 1`))).toBeVisible();
  });

  await test.step("cierre de sesión: vuelve a la landing y las páginas quedan protegidas", async () => {
    await page.getByRole("button", { name: new RegExp(account.name.charAt(0), "i") }).first().click();
    await page.getByRole("menuitem", { name: /Cerrar sesión/ }).click();

    await expect(page.getByRole("link", { name: "Crear cuenta gratis" })).toBeVisible();
    await page.goto("/stats");
    await expect(page).toHaveURL(/\/login$/);
  });
});
