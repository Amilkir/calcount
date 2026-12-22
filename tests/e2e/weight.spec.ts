import { expect, test } from "./support/fixtures";
import { GOAL_KCAL, signIn, todayUtc } from "./support/session";

// Perfil de signIn: 80 kg, meta 2099 kcal. Con 90 kg (Mifflin-St Jeor, hombre 30 años, 175 cm):
//   10 × 90 + 6,25 × 175 − 5 × 30 + 5 = 1848,75 × 1,2 = 2218,5 → 2219 kcal.
const GOAL_AT_90 = 2219;

async function goalKcal(page: import("@playwright/test").Page): Promise<number> {
  const text = await page.locator("p", { hasText: /^Meta:/ }).locator("span").innerText();
  return Number(text);
}

test.describe("registro de peso", () => {
  test("registra el peso de hoy y queda como último registro tras recargar", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    await expect(page.getByText("Último registro")).toHaveCount(0);

    await page.getByLabel("Peso (kg)").fill("74,5");
    await page.getByRole("button", { name: "Registrar" }).click();
    await expect(page.getByText(/Último registro:\s*74\.5 kg/)).toBeVisible();
    await expect(page.getByLabel("Peso (kg)")).toHaveValue("");

    const saved = await user.api<{ logs: { date: string; weightKg: number }[] }>("GET", `/api/profiles/${user.profileId}/weights`);
    expect(saved.body.logs).toEqual([expect.objectContaining({ date: todayUtc(), weightKg: 74.5 })]);

    await page.reload();
    await expect(page.getByText(/Último registro:\s*74\.5 kg/)).toBeVisible();
  });

  test("registrar otra vez el mismo día reemplaza el peso", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);

    await page.getByLabel("Peso (kg)").fill("74,5");
    await page.getByRole("button", { name: "Registrar" }).click();
    await expect(page.getByText(/Último registro:\s*74\.5 kg/)).toBeVisible();

    await page.getByLabel("Peso (kg)").fill("73");
    await page.getByRole("button", { name: "Registrar" }).click();
    await expect(page.getByText(/Último registro:\s*73 kg/)).toBeVisible();

    const saved = await user.api<{ logs: unknown[] }>("GET", `/api/profiles/${user.profileId}/weights`);
    expect(saved.body.logs).toHaveLength(1);
  });

  test("un peso nuevo actualiza la meta de calorías y de agua", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    expect(await goalKcal(page)).toBe(GOAL_KCAL);

    await page.getByLabel("Peso (kg)").fill("90");
    await page.getByRole("button", { name: "Registrar" }).click();
    await expect(page.getByText(/Último registro:\s*90 kg/)).toBeVisible();

    await expect.poll(() => goalKcal(page)).toBe(GOAL_AT_90);
    // 90 × 35 = 3150 ml
    await expect(page.getByText(/\/\s*3\.15 L/)).toBeVisible();
  });

  test("un peso fuera de rango se rechaza y no se guarda", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const weight = page.getByLabel("Peso (kg)");

    for (const [value, message] of [["500", "El valor máximo es 400."], ["10", "El valor mínimo es 20."]]) {
      await weight.fill(value);
      await page.getByRole("button", { name: "Registrar" }).click();
      expect(await weight.evaluate((el) => (el as HTMLInputElement).validationMessage)).toBe(message);
    }
    await expect(page.getByText("Último registro")).toHaveCount(0);

    const saved = await user.api<{ logs: unknown[] }>("GET", `/api/profiles/${user.profileId}/weights`);
    expect(saved.body.logs).toHaveLength(0);
  });

  test("el enlace de Estadísticas lleva a la evolución", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    await page.getByRole("link", { name: "Ver evolución en Estadísticas" }).click();
    await expect(page).toHaveURL(/\/stats/);
  });
});
