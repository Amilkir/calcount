import { expect, test } from "./support/fixtures";
import { GOAL_KCAL, signIn, todayUtc } from "./support/session";

// Perfil de signIn: 80 kg, meta 2099 kcal. Con 90 kg (Mifflin-St Jeor, hombre 30 años, 175 cm):
//   10 × 90 + 6,25 × 175 − 5 × 30 + 5 = 1848,75 × 1,2 = 2218,5 → 2219 kcal.
const EXPECTED = {
  baseGoalKcal: GOAL_KCAL,
  firstWeight: { input: "74,5", shown: /Último registro:\s*74\.5 kg/, kg: 74.5 },
  replacedWeight: { input: "73", shown: /Último registro:\s*73 kg/ },
  heavyWeight: {
    input: "90",
    shown: /Último registro:\s*90 kg/,
    goalKcal: 2219,
    // 90 × 35 = 3150 ml
    waterText: /\/\s*3\.15 L/,
  },
  // Valores fuera de rango: lo frena el navegador con su mensaje.
  outOfRange: [
    { value: "500", message: "El valor máximo es 400." },
    { value: "10", message: "El valor mínimo es 20." },
  ],
};

async function goalKcal(page: import("@playwright/test").Page): Promise<number> {
  const text = await page.locator("p", { hasText: /^Meta:/ }).locator("span").innerText();
  return Number(text);
}

test.describe("WEIGHT · registro de peso", () => {
  test("WEIGHT-E2E-01 [Efecto lateral] registra el peso de hoy y queda como último registro tras recargar", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    await expect(page.getByText("Último registro")).toHaveCount(0);

    await page.getByLabel("Peso (kg)").fill(EXPECTED.firstWeight.input);
    await page.getByRole("button", { name: "Registrar" }).click();
    await expect(page.getByText(EXPECTED.firstWeight.shown)).toBeVisible();
    await expect(page.getByLabel("Peso (kg)")).toHaveValue("");

    const saved = await user.api<{ logs: { date: string; weightKg: number }[] }>("GET", `/api/profiles/${user.profileId}/weights`);
    expect(saved.body.logs).toEqual([expect.objectContaining({ date: todayUtc(), weightKg: EXPECTED.firstWeight.kg })]);

    await page.reload();
    await expect(page.getByText(EXPECTED.firstWeight.shown)).toBeVisible();
  });

  test("WEIGHT-E2E-02 [Regla de negocio] registrar otra vez el mismo día reemplaza el peso", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);

    await page.getByLabel("Peso (kg)").fill(EXPECTED.firstWeight.input);
    await page.getByRole("button", { name: "Registrar" }).click();
    await expect(page.getByText(EXPECTED.firstWeight.shown)).toBeVisible();

    await page.getByLabel("Peso (kg)").fill(EXPECTED.replacedWeight.input);
    await page.getByRole("button", { name: "Registrar" }).click();
    await expect(page.getByText(EXPECTED.replacedWeight.shown)).toBeVisible();

    const saved = await user.api<{ logs: unknown[] }>("GET", `/api/profiles/${user.profileId}/weights`);
    expect(saved.body.logs).toHaveLength(1);
  });

  test("WEIGHT-E2E-03 [Regla de negocio] un peso nuevo actualiza la meta de calorías y de agua", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    expect(await goalKcal(page)).toBe(EXPECTED.baseGoalKcal);

    await page.getByLabel("Peso (kg)").fill(EXPECTED.heavyWeight.input);
    await page.getByRole("button", { name: "Registrar" }).click();
    await expect(page.getByText(EXPECTED.heavyWeight.shown)).toBeVisible();

    await expect.poll(() => goalKcal(page)).toBe(EXPECTED.heavyWeight.goalKcal);
    await expect(page.getByText(EXPECTED.heavyWeight.waterText)).toBeVisible();
  });

  test("WEIGHT-E2E-04 [Borde] un peso fuera de rango se rechaza y no se guarda", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const weight = page.getByLabel("Peso (kg)");

    for (const { value, message } of EXPECTED.outOfRange) {
      await weight.fill(value);
      await page.getByRole("button", { name: "Registrar" }).click();
      expect(await weight.evaluate((el) => (el as HTMLInputElement).validationMessage)).toBe(message);
    }
    await expect(page.getByText("Último registro")).toHaveCount(0);

    const saved = await user.api<{ logs: unknown[] }>("GET", `/api/profiles/${user.profileId}/weights`);
    expect(saved.body.logs).toHaveLength(0);
  });

  test("WEIGHT-E2E-05 [Interfaz] el enlace de Estadísticas lleva a la evolución", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    await page.getByRole("link", { name: "Ver evolución en Estadísticas" }).click();
    await expect(page).toHaveURL(/\/stats/);
  });
});
