import { expect, test } from "./support/fixtures";
import { GOAL_KCAL, createFood, signIn, todayUtc, type SignedIn } from "./support/session";
import type { Page } from "@playwright/test";

const EXPECTED = {
  // Arroz: 130 kcal por 100 g. 200 g = 130 × 2 = 260 kcal; 100 g = 130 kcal.
  gramsEntry: {
    slot: "Desayuno",
    food: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
    grams: "200",
    totalLabel: "Total 260 kcal",
    kcalLabel: "260 kcal",
    consumed: 260,
    emptySlot: "Almuerzo",
    emptySlotLabel: "0 kcal",
  },
  // Almuerzo: arroz 150 g (130 × 1.5 = 195) + huevo 3 unidades (70 × 3 = 210) = 405 kcal.
  multiple: {
    slot: "Almuerzo",
    rice: { calories: 130, grams: "150" },
    egg: { calories: 70, units: "3" },
    totalLabel: "Total 405 kcal",
    consumed: 405,
    addButton: "Agregar 2 alimentos",
  },
  missingQuantity: { slot: "Cena", calories: 130 },
  freeEntry: { slot: "Merienda", description: "Pizza casera", calories: "350", consumed: 350 },
  notFound: { slot: "Desayuno", query: "zzzz-no-existe", message: "No se encontraron alimentos." },
  // Registro existente: 200 g de arroz (130 kcal/100 g) = 260 kcal.
  existing: {
    slot: "Desayuno",
    calories: 130,
    quantity: 200,
    consumed: 260,
    // Editar a 100 g → 130 kcal.
    editedGrams: "100",
    editedConsumed: 130,
    editedLabel: "100 g",
    // Cancelar: se teclea 50 g pero no cambia; sigue en 200 g.
    cancelledGrams: "50",
    originalLabel: "200 g",
    // Eliminado: el día queda en 0.
    emptyConsumed: 0,
  },
};

const consumedText = (kcal: number) => new RegExp(`Consumido:\\s*${kcal}\\s*kcal`);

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

test.describe("ENTRY · registrar comida", () => {
  test("ENTRY-E2E-01 [Regla de negocio] agrega un alimento por gramos, ajusta la cantidad y el día se actualiza", async ({ page, context }) => {
    const e = EXPECTED.gramsEntry;
    const user = await signIn(context);
    const rice = await createFood(user.api, e.food);
    await openDay(page, user);

    const dialog = await openAddDialog(page, e.slot);
    await dialog.getByLabel("Buscar alimento").fill(rice.name);
    await dialog.getByRole("button", { name: `Sumar ${rice.name}` }).click();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill(e.grams);
    await expect(dialog.getByText(e.totalLabel)).toBeVisible();
    await dialog.getByRole("button", { name: "Agregar", exact: true }).click();

    await expect(dialog).toBeHidden();
    const breakfast = slot(page, e.slot);
    await expect(breakfast.getByText(rice.name)).toBeVisible();
    await expect(breakfast.getByText(e.kcalLabel).first()).toBeVisible();
    await expect(summary(page).consumed).toHaveText(consumedText(e.consumed));
    await expect(page.getByText(String(GOAL_KCAL - e.consumed), { exact: true })).toBeVisible();
    await expect(slot(page, e.emptySlot).getByText(e.emptySlotLabel).first()).toBeVisible();

    await page.reload();
    await expect(slot(page, e.slot).getByText(rice.name)).toBeVisible();
    await expect(summary(page).consumed).toHaveText(consumedText(e.consumed));
  });

  test("ENTRY-E2E-02 [Regla de negocio] suma varios alimentos en un solo paso (gramos y unidades)", async ({ page, context }) => {
    const e = EXPECTED.multiple;
    const user = await signIn(context);
    const rice = await createFood(user.api, { calories: e.rice.calories });
    const egg = await createFood(user.api, { calories: e.egg.calories, servingUnit: "UNIT", foodType: "PROTEINAS" });
    await openDay(page, user);

    const dialog = await openAddDialog(page, e.slot);
    for (const food of [rice, egg]) {
      await dialog.getByLabel("Buscar alimento").fill(food.name);
      await dialog.getByRole("button", { name: `Sumar ${food.name}` }).click();
    }
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill(e.rice.grams); // 130 × 1.5 = 195
    await dialog.getByLabel(`Cantidad de ${egg.name}`).fill(e.egg.units); // 70 × 3 = 210
    await expect(dialog.getByText(e.totalLabel)).toBeVisible();
    await dialog.getByRole("button", { name: e.addButton }).click();

    await expect(dialog).toBeHidden();
    const lunch = slot(page, e.slot);
    await expect(lunch.getByText(rice.name)).toBeVisible();
    await expect(lunch.getByText(egg.name)).toBeVisible();
    await expect(summary(page).consumed).toHaveText(consumedText(e.consumed));
  });

  test("ENTRY-E2E-03 [Validación] no deja agregar si falta la cantidad", async ({ page, context }) => {
    const e = EXPECTED.missingQuantity;
    const user = await signIn(context);
    const rice = await createFood(user.api, { calories: e.calories });
    await openDay(page, user);

    const dialog = await openAddDialog(page, e.slot);
    await dialog.getByLabel("Buscar alimento").fill(rice.name);
    await dialog.getByRole("button", { name: `Sumar ${rice.name}` }).click();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill("");

    await expect(dialog.getByRole("button", { name: "Agregar", exact: true })).toBeDisabled();
  });

  test("ENTRY-E2E-04 [Regla de negocio] un alimento escrito a mano (registro libre) suma sus calorías", async ({ page, context }) => {
    const e = EXPECTED.freeEntry;
    const user = await signIn(context);
    await openDay(page, user);

    const dialog = await openAddDialog(page, e.slot);
    await dialog.getByRole("button", { name: "Libre" }).click();
    await dialog.getByLabel("Descripción").fill(e.description);
    await dialog.getByLabel("Calorías").fill(e.calories);
    await dialog.getByRole("button", { name: "Agregar", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(slot(page, e.slot).getByText(e.description)).toBeVisible();
    await expect(summary(page).consumed).toHaveText(consumedText(e.consumed));
  });

  test("ENTRY-E2E-05 [Interfaz] buscar un alimento que no existe lo avisa", async ({ page, context }) => {
    const e = EXPECTED.notFound;
    const user = await signIn(context);
    await openDay(page, user);

    const dialog = await openAddDialog(page, e.slot);
    await dialog.getByLabel("Buscar alimento").fill(e.query);

    await expect(dialog.getByText(e.message)).toBeVisible();
  });

  test.describe("con un registro existente", () => {
    const e = EXPECTED.existing;
    let user: SignedIn;
    let riceName: string;

    test.beforeEach(async ({ context, page }) => {
      user = await signIn(context);
      const rice = await createFood(user.api, { calories: e.calories });
      riceName = rice.name;
      const res = await user.api("POST", "/api/entries", {
        profileId: user.profileId,
        date: todayUtc(),
        mealSlot: "BREAKFAST",
        foodId: rice.id,
        quantity: e.quantity,
      });
      expect(res.status).toBe(201);
      await openDay(page, user);
      await expect(summary(page).consumed).toHaveText(consumedText(e.consumed));
    });

    test("ENTRY-E2E-06 [Efecto lateral] editar la cantidad recalcula las calorías", async ({ page }) => {
      await page.getByRole("button", { name: `Editar ${riceName}` }).click();
      await page.getByLabel(`Cantidad de ${riceName}`).fill(e.editedGrams);
      await page.getByRole("button", { name: "Guardar cambio" }).click();

      await expect(summary(page).consumed).toHaveText(consumedText(e.editedConsumed));
      await expect(slot(page, e.slot).getByText(e.editedLabel)).toBeVisible();
      await page.reload();
      await expect(summary(page).consumed).toHaveText(consumedText(e.editedConsumed));
    });

    test("ENTRY-E2E-07 [Interfaz] cancelar la edición no cambia nada", async ({ page }) => {
      await page.getByRole("button", { name: `Editar ${riceName}` }).click();
      await page.getByLabel(`Cantidad de ${riceName}`).fill(e.cancelledGrams);
      await page.getByRole("button", { name: "Cancelar" }).click();

      await expect(summary(page).consumed).toHaveText(consumedText(e.consumed));
      await expect(slot(page, e.slot).getByText(e.originalLabel)).toBeVisible();
    });

    test("ENTRY-E2E-08 [Efecto lateral] eliminar el registro deja el día en cero y se mantiene al recargar", async ({ page }) => {
      await page.getByRole("button", { name: `Eliminar ${riceName}` }).click();

      await expect(slot(page, e.slot).getByText(riceName)).toBeHidden();
      await expect(summary(page).consumed).toHaveText(consumedText(e.emptyConsumed));
      await page.reload();
      await expect(summary(page).consumed).toHaveText(consumedText(e.emptyConsumed));
    });
  });
});
