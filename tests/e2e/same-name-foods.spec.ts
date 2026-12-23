import { expect, test } from "./support/fixtures";
import { createFood, signIn, uniqueName } from "./support/session";

const EXPECTED = {
  // Mismo nombre, distintas calorías: se elige el de 200 kcal/100 g y 100 g aportan 200 kcal.
  byCalories: {
    prefix: "Arroz",
    slot: "Desayuno",
    low: { calories: 130, label: "130 kcal por 100 g" },
    high: { calories: 200, label: "200 kcal por 100 g" },
    grams: "100",
    consumed: /Consumido:\s*200\s*kcal/,
  },
  // Mismo nombre y calorías: los macros distinguen.
  byMacros: {
    prefix: "Yogur",
    slot: "Almuerzo",
    a: { calories: 90, protein: 5, carbs: 12, fat: 2, label: "90 kcal por 100 g · P 5 C 12 G 2" },
    b: { calories: 90, protein: 9, carbs: 6, fat: 1, label: "90 kcal por 100 g · P 9 C 6 G 1" },
    uniqueSuffix: " natural",
    uniqueCalories: 60,
    macroMarker: "· P",
  },
};

test.describe("FOOD · alimentos con el mismo nombre", () => {
  test("FOOD-E2E-10 [Regla de negocio] dos alimentos con el mismo nombre se distinguen al registrar y se suma el elegido", async ({ page, context }) => {
    const { byCalories: e } = EXPECTED;
    const user = await signIn(context);
    const name = uniqueName(e.prefix);
    await createFood(user.api, { name, calories: e.low.calories });
    await createFood(user.api, { name, calories: e.high.calories });

    await page.goto(`/profiles/${user.profileId}`);
    await page.getByRole("heading", { name: e.slot, exact: true }).locator("xpath=ancestor::div[2]")
      .getByRole("button", { name: "+ Agregar alimento" }).click();
    const dialog = page.getByRole("dialog", { name: `Agregar a ${e.slot}` });
    await dialog.getByLabel("Buscar alimento").fill(name);

    const options = dialog.getByRole("button", { name: `Sumar ${name}` });
    await expect(options).toHaveCount(2);
    await expect(options.filter({ hasText: e.low.label })).toHaveCount(1);
    await expect(options.filter({ hasText: e.high.label })).toHaveCount(1);

    await options.filter({ hasText: e.high.label }).click();
    await expect(dialog.getByText(`${name} (${e.high.label})`)).toBeVisible();
    await dialog.getByLabel(`Cantidad de ${name}`).fill(e.grams);
    await dialog.getByRole("button", { name: "Agregar", exact: true }).click();

    await expect(page.getByText(e.consumed)).toBeVisible();
  });

  test("FOOD-E2E-11 [Regla de negocio] con el mismo nombre y las mismas calorías, los macros distinguen a cada alimento", async ({ page, context }) => {
    const { byMacros: e } = EXPECTED;
    const user = await signIn(context);
    const name = uniqueName(e.prefix);
    await createFood(user.api, { name, calories: e.a.calories, protein: e.a.protein, carbs: e.a.carbs, fat: e.a.fat });
    await createFood(user.api, { name, calories: e.b.calories, protein: e.b.protein, carbs: e.b.carbs, fat: e.b.fat });
    await createFood(user.api, { name: `${name}${e.uniqueSuffix}`, calories: e.uniqueCalories });

    await page.goto(`/profiles/${user.profileId}`);
    await page.getByRole("heading", { name: e.slot, exact: true }).locator("xpath=ancestor::div[2]")
      .getByRole("button", { name: "+ Agregar alimento" }).click();
    const dialog = page.getByRole("dialog", { name: `Agregar a ${e.slot}` });
    await dialog.getByLabel("Buscar alimento").fill(name);

    await expect(dialog.getByRole("button", { name: `Sumar ${name}`, exact: true })).toHaveCount(2);
    await expect(dialog.getByText(e.a.label)).toBeVisible();
    await expect(dialog.getByText(e.b.label)).toBeVisible();
    // Un alimento con nombre propio no necesita aclaración.
    const unique = dialog.getByRole("button", { name: `Sumar ${name}${e.uniqueSuffix}` });
    await expect(unique).toBeVisible();
    await expect(unique).not.toContainText(e.macroMarker);
  });
});
