import { expect, test } from "./support/fixtures";
import { GOAL_KCAL, createFood, signIn, todayUtc, type SignedIn } from "./support/session";
import type { Page } from "@playwright/test";

const slot = (page: Page, label: string) => page.getByRole("heading", { name: label, exact: true }).locator("xpath=ancestor::div[2]");
const summary = (page: Page) => ({
  consumed: page.getByText(/Consumido:\s*\d+\s*kcal/),
  remaining: page.getByText("Calorías restantes hoy").locator("xpath=following-sibling::div[1]"),
});

async function openDay(page: Page, user: SignedIn) {
  await page.goto(`/profiles/${user.profileId}`);
  await expect(page.getByText("Calorías restantes hoy")).toBeVisible();
}

async function openAddDialog(page: Page, label: string) {
  await slot(page, label).getByRole("button", { name: "+ Agregar alimento" }).click();
  const dialog = page.getByRole("dialog", { name: `Agregar a ${label}` });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("registrar comida", () => {
  test("agrega un alimento por gramos, ajusta la cantidad y el día se actualiza", async ({ page, context }) => {
    const user = await signIn(context);
    // 130 kcal por 100 g: 200 g = 130 × 2 = 260 kcal.
    const rice = await createFood(user.api, { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 });
    await openDay(page, user);

    const dialog = await openAddDialog(page, "Desayuno");
    await dialog.getByLabel("Buscar alimento").fill(rice.name);
    await dialog.getByRole("button", { name: `Sumar ${rice.name}` }).click();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill("200");
    await expect(dialog.getByText("Total 260 kcal")).toBeVisible();
    await dialog.getByRole("button", { name: "Agregar", exact: true }).click();

    await expect(dialog).toBeHidden();
    const breakfast = slot(page, "Desayuno");
    await expect(breakfast.getByText(rice.name)).toBeVisible();
    await expect(breakfast.getByText("260 kcal").first()).toBeVisible();
    await expect(summary(page).consumed).toHaveText(/Consumido:\s*260\s*kcal/);
    await expect(page.getByText(String(GOAL_KCAL - 260), { exact: true })).toBeVisible();
    await expect(slot(page, "Almuerzo").getByText("0 kcal").first()).toBeVisible();

    await page.reload();
    await expect(slot(page, "Desayuno").getByText(rice.name)).toBeVisible();
    await expect(summary(page).consumed).toHaveText(/Consumido:\s*260\s*kcal/);
  });

  test("suma varios alimentos en un solo paso (gramos y unidades)", async ({ page, context }) => {
    const user = await signIn(context);
    const rice = await createFood(user.api, { calories: 130 });
    const egg = await createFood(user.api, { calories: 70, servingUnit: "UNIT", foodType: "PROTEINAS" });
    await openDay(page, user);

    const dialog = await openAddDialog(page, "Almuerzo");
    for (const food of [rice, egg]) {
      await dialog.getByLabel("Buscar alimento").fill(food.name);
      await dialog.getByRole("button", { name: `Sumar ${food.name}` }).click();
    }
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill("150"); // 130 × 1.5 = 195
    await dialog.getByLabel(`Cantidad de ${egg.name}`).fill("3"); // 70 × 3 = 210
    await expect(dialog.getByText("Total 405 kcal")).toBeVisible();
    await dialog.getByRole("button", { name: "Agregar 2 alimentos" }).click();

    await expect(dialog).toBeHidden();
    const lunch = slot(page, "Almuerzo");
    await expect(lunch.getByText(rice.name)).toBeVisible();
    await expect(lunch.getByText(egg.name)).toBeVisible();
    await expect(summary(page).consumed).toHaveText(/Consumido:\s*405\s*kcal/);
  });

  test("no deja agregar si falta la cantidad", async ({ page, context }) => {
    const user = await signIn(context);
    const rice = await createFood(user.api, { calories: 130 });
    await openDay(page, user);

    const dialog = await openAddDialog(page, "Cena");
    await dialog.getByLabel("Buscar alimento").fill(rice.name);
    await dialog.getByRole("button", { name: `Sumar ${rice.name}` }).click();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill("");

    await expect(dialog.getByRole("button", { name: "Agregar", exact: true })).toBeDisabled();
  });

  test("un alimento escrito a mano (registro libre) suma sus calorías", async ({ page, context }) => {
    const user = await signIn(context);
    await openDay(page, user);

    const dialog = await openAddDialog(page, "Merienda");
    await dialog.getByRole("button", { name: "Libre" }).click();
    await dialog.getByLabel("Descripción").fill("Pizza casera");
    await dialog.getByLabel("Calorías").fill("350");
    await dialog.getByRole("button", { name: "Agregar", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(slot(page, "Merienda").getByText("Pizza casera")).toBeVisible();
    await expect(summary(page).consumed).toHaveText(/Consumido:\s*350\s*kcal/);
  });

  test("buscar un alimento que no existe lo avisa", async ({ page, context }) => {
    const user = await signIn(context);
    await openDay(page, user);

    const dialog = await openAddDialog(page, "Desayuno");
    await dialog.getByLabel("Buscar alimento").fill("zzzz-no-existe");

    await expect(dialog.getByText("No se encontraron alimentos.")).toBeVisible();
  });

  test.describe("con un registro existente", () => {
    let user: SignedIn;
    let riceName: string;

    test.beforeEach(async ({ context, page }) => {
      user = await signIn(context);
      const rice = await createFood(user.api, { calories: 130 });
      riceName = rice.name;
      const res = await user.api("POST", "/api/entries", {
        profileId: user.profileId,
        date: todayUtc(),
        mealSlot: "BREAKFAST",
        foodId: rice.id,
        quantity: 200,
      });
      expect(res.status).toBe(201);
      await openDay(page, user);
      await expect(summary(page).consumed).toHaveText(/Consumido:\s*260\s*kcal/);
    });

    test("editar la cantidad recalcula las calorías", async ({ page }) => {
      await page.getByRole("button", { name: `Editar ${riceName}` }).click();
      await page.getByLabel(`Cantidad de ${riceName}`).fill("100");
      await page.getByRole("button", { name: "Guardar cambio" }).click();

      await expect(summary(page).consumed).toHaveText(/Consumido:\s*130\s*kcal/);
      await expect(slot(page, "Desayuno").getByText("100 g")).toBeVisible();
      await page.reload();
      await expect(summary(page).consumed).toHaveText(/Consumido:\s*130\s*kcal/);
    });

    test("cancelar la edición no cambia nada", async ({ page }) => {
      await page.getByRole("button", { name: `Editar ${riceName}` }).click();
      await page.getByLabel(`Cantidad de ${riceName}`).fill("50");
      await page.getByRole("button", { name: "Cancelar" }).click();

      await expect(summary(page).consumed).toHaveText(/Consumido:\s*260\s*kcal/);
      await expect(slot(page, "Desayuno").getByText("200 g")).toBeVisible();
    });

    test("eliminar el registro deja el día en cero y se mantiene al recargar", async ({ page }) => {
      await page.getByRole("button", { name: `Eliminar ${riceName}` }).click();

      await expect(slot(page, "Desayuno").getByText(riceName)).toBeHidden();
      await expect(summary(page).consumed).toHaveText(/Consumido:\s*0\s*kcal/);
      await page.reload();
      await expect(summary(page).consumed).toHaveText(/Consumido:\s*0\s*kcal/);
    });
  });
});
