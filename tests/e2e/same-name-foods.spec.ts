import { expect, test } from "./support/fixtures";
import { createFood, signIn, uniqueName } from "./support/session";

test("dos alimentos con el mismo nombre se distinguen al registrar y se suma el elegido", async ({ page, context }) => {
  const user = await signIn(context);
  const name = uniqueName("Arroz");
  await createFood(user.api, { name, calories: 130 });
  await createFood(user.api, { name, calories: 200 });

  await page.goto(`/profiles/${user.profileId}`);
  await page.getByRole("heading", { name: "Desayuno", exact: true }).locator("xpath=ancestor::div[2]")
    .getByRole("button", { name: "+ Agregar alimento" }).click();
  const dialog = page.getByRole("dialog", { name: "Agregar a Desayuno" });
  await dialog.getByLabel("Buscar alimento").fill(name);

  const options = dialog.getByRole("button", { name: `Sumar ${name}` });
  await expect(options).toHaveCount(2);
  await expect(options.filter({ hasText: "130 kcal por 100 g" })).toHaveCount(1);
  await expect(options.filter({ hasText: "200 kcal por 100 g" })).toHaveCount(1);

  await options.filter({ hasText: "200 kcal por 100 g" }).click();
  await expect(dialog.getByText(`${name} (200 kcal por 100 g)`)).toBeVisible();
  await dialog.getByLabel(`Cantidad de ${name}`).fill("100");
  await dialog.getByRole("button", { name: "Agregar", exact: true }).click();

  await expect(page.getByText(/Consumido:\s*200\s*kcal/)).toBeVisible();
});

test("con el mismo nombre y las mismas calorías, los macros distinguen a cada alimento", async ({ page, context }) => {
  const user = await signIn(context);
  const name = uniqueName("Yogur");
  await createFood(user.api, { name, calories: 90, protein: 5, carbs: 12, fat: 2 });
  await createFood(user.api, { name, calories: 90, protein: 9, carbs: 6, fat: 1 });
  await createFood(user.api, { name: `${name} natural`, calories: 60 });

  await page.goto(`/profiles/${user.profileId}`);
  await page.getByRole("heading", { name: "Almuerzo", exact: true }).locator("xpath=ancestor::div[2]")
    .getByRole("button", { name: "+ Agregar alimento" }).click();
  const dialog = page.getByRole("dialog", { name: "Agregar a Almuerzo" });
  await dialog.getByLabel("Buscar alimento").fill(name);

  await expect(dialog.getByRole("button", { name: `Sumar ${name}`, exact: true })).toHaveCount(2);
  await expect(dialog.getByText("90 kcal por 100 g · P 5 C 12 G 2")).toBeVisible();
  await expect(dialog.getByText("90 kcal por 100 g · P 9 C 6 G 1")).toBeVisible();
  // Un alimento con nombre propio no necesita aclaración.
  const unique = dialog.getByRole("button", { name: `Sumar ${name} natural` });
  await expect(unique).toBeVisible();
  await expect(unique).not.toContainText("· P");
});
