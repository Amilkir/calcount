import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { createFood, signIn, uniqueName } from "./support/session";

const EXPECTED = {
  identicalError: "Ya existe un alimento idéntico (mismo nombre, porción, calorías y macros).",
  // Alimento nuevo (granola): 437 kcal y 9 g de proteína.
  created: { prefix: "Granola", calories: "437", protein: "9", label: "437 kcal" },
  // Formulario incompleto: sin calorías no se puede guardar; con 100 sí.
  incomplete: { prefix: "Sin calorías", validCalories: "100" },
  // Mismo nombre, calorías distintas: 4140 existente + 4205 nuevo.
  duplicate: { existingCalories: 4140, identicalCalories: "4140", otherCalories: "4205", otherLabel: "4205 kcal", existingLabel: "4140 kcal" },
  // Edición: 1150 → 1175; vacío y 0 deshabilitan el guardado.
  edit: { startCalories: 1150, emptyCalories: "", zeroCalories: "0", newCalories: "1175", newLabel: "1175 kcal", oldLabel: "1150 kcal" },
  // Edición hasta quedar idéntico: el segundo alimento (1160) se intenta igualar al primero (1150).
  collision: { firstCalories: 1150, secondCalories: 1160, typedCalories: "1150", secondLabel: "1160 kcal", firstLabel: "1150 kcal" },
  remove: { calories: 123 },
  headings: { list: "Alimentos", newFood: "Nuevo alimento" },
};

// En móvil el listado son tarjetas y en escritorio una tabla: los dos existen en el DOM y CSS oculta uno.
const visible = (locator: Locator) => locator.filter({ visible: true });
const food = (page: Page, name: string) => visible(page.getByText(name, { exact: true }));

async function openFoods(page: Page) {
  await page.goto("/foods");
  await expect(page.getByRole("heading", { name: EXPECTED.headings.list, exact: true })).toBeVisible();
}

async function fillNewFood(page: Page, data: { name: string; calories: string; protein?: string }) {
  await page.getByRole("button", { name: "+ Nuevo alimento" }).click();
  await page.getByLabel("Nombre").fill(data.name);
  await page.getByLabel(/^Calorías/).fill(data.calories);
  if (data.protein) await page.getByLabel(/^Proteína/).fill(data.protein);
}

test.describe("FOOD · alimentos propios", () => {
  test("FOOD-E2E-01 [Efecto lateral] crea un alimento y queda en el listado después de recargar", async ({ page, context }) => {
    await signIn(context);
    const name = uniqueName(EXPECTED.created.prefix);
    await openFoods(page);

    await fillNewFood(page, { name, calories: EXPECTED.created.calories, protein: EXPECTED.created.protein });
    await page.getByRole("button", { name: "Guardar alimento" }).click();

    await expect(page.getByRole("heading", { name: EXPECTED.headings.newFood })).toBeHidden();
    await expect(food(page, name)).toBeVisible();
    await expect(visible(page.getByText(EXPECTED.created.label))).toBeVisible();

    await page.reload();
    await expect(food(page, name)).toBeVisible();
  });

  test("FOOD-E2E-02 [Validación] no deja guardar sin nombre o sin calorías", async ({ page, context }) => {
    await signIn(context);
    await openFoods(page);
    await page.getByRole("button", { name: "+ Nuevo alimento" }).click();
    const save = page.getByRole("button", { name: "Guardar alimento" });

    await expect(save).toBeDisabled();
    await page.getByLabel("Nombre").fill(uniqueName(EXPECTED.incomplete.prefix));
    await expect(save).toBeDisabled();
    await page.getByLabel(/^Calorías/).fill(EXPECTED.incomplete.validCalories);
    await expect(save).toBeEnabled();
  });

  test("FOOD-E2E-03 [Regla de negocio] un alimento idéntico a otro propio muestra el error y no se duplica", async ({ page, context }) => {
    const user = await signIn(context);
    const existing = await createFood(user.api, { calories: EXPECTED.duplicate.existingCalories });
    await openFoods(page);

    await fillNewFood(page, { name: existing.name, calories: EXPECTED.duplicate.identicalCalories });
    await page.getByRole("button", { name: "Guardar alimento" }).click();

    await expect(page.getByText(EXPECTED.identicalError)).toBeVisible();
    await expect(page.getByRole("heading", { name: EXPECTED.headings.newFood })).toBeVisible();
    await expect(food(page, existing.name)).toHaveCount(1);
  });

  test("FOOD-E2E-04 [Regla de negocio] el mismo nombre con otras calorías sí se puede crear y ambos se listan", async ({ page, context }) => {
    const user = await signIn(context);
    const existing = await createFood(user.api, { calories: EXPECTED.duplicate.existingCalories });
    await openFoods(page);

    await fillNewFood(page, { name: existing.name, calories: EXPECTED.duplicate.otherCalories });
    await page.getByRole("button", { name: "Guardar alimento" }).click();

    await expect(page.getByRole("heading", { name: EXPECTED.headings.newFood })).toBeHidden();
    await expect(food(page, existing.name)).toHaveCount(2);
    await expect(visible(page.getByText(EXPECTED.duplicate.existingLabel))).toBeVisible();
    await expect(visible(page.getByText(EXPECTED.duplicate.otherLabel))).toBeVisible();
  });

  test("FOOD-E2E-05 [Validación] al editar, Guardar cambios se deshabilita con calorías vacías o en 0", async ({ page, context }) => {
    const user = await signIn(context);
    const created = await createFood(user.api, { calories: EXPECTED.edit.startCalories });
    await openFoods(page);

    await page.getByRole("button", { name: `Editar ${created.name}` }).click();
    const save = page.getByRole("button", { name: "Guardar cambios" });
    await expect(save).toBeEnabled();
    await page.getByLabel(/^Calorías/).fill(EXPECTED.edit.emptyCalories);
    await expect(save).toBeDisabled();
    await page.getByLabel(/^Calorías/).fill(EXPECTED.edit.zeroCalories);
    await expect(save).toBeDisabled();
    await page.getByLabel(/^Calorías/).fill(EXPECTED.edit.newCalories);
    await expect(save).toBeEnabled();
  });

  test("FOOD-E2E-06 [Efecto lateral] edita las calorías de un alimento propio", async ({ page, context }) => {
    const user = await signIn(context);
    const created = await createFood(user.api, { calories: EXPECTED.edit.startCalories });
    await openFoods(page);

    await page.getByRole("button", { name: `Editar ${created.name}` }).click();
    await expect(page.getByRole("heading", { name: `Editar «${created.name}»` })).toBeVisible();
    await page.getByLabel(/^Calorías/).fill(EXPECTED.edit.newCalories);
    await page.getByRole("button", { name: "Guardar cambios" }).click();

    await expect(page.getByRole("heading", { name: /^Editar «/ })).toBeHidden();
    await expect(visible(page.getByText(EXPECTED.edit.newLabel))).toBeVisible();
    await expect(visible(page.getByText(EXPECTED.edit.oldLabel))).toHaveCount(0);
  });

  test("FOOD-E2E-07 [Regla de negocio] editar un alimento hasta dejarlo idéntico a otro muestra el error y no cambia nada", async ({ page, context }) => {
    const user = await signIn(context);
    const first = await createFood(user.api, { calories: EXPECTED.collision.firstCalories });
    await createFood(user.api, { name: first.name, calories: EXPECTED.collision.secondCalories });
    await openFoods(page);

    await visible(page.getByRole("button", { name: `Editar ${first.name}` })).last().click();
    await page.getByLabel(/^Calorías/).fill(EXPECTED.collision.typedCalories);
    await page.getByRole("button", { name: "Guardar cambios" }).click();

    await expect(page.getByText(EXPECTED.identicalError)).toBeVisible();
    await page.reload();
    await expect(visible(page.getByText(EXPECTED.collision.secondLabel))).toBeVisible();
    await expect(visible(page.getByText(EXPECTED.collision.firstLabel))).toHaveCount(1);
  });

  test("FOOD-E2E-08 [Interfaz] eliminar pide confirmación: cancelar lo conserva y aceptar lo borra", async ({ page, context }) => {
    const user = await signIn(context);
    const created = await createFood(user.api, { calories: EXPECTED.remove.calories });
    await openFoods(page);
    const remove = page.getByRole("button", { name: `Eliminar ${created.name}` });

    page.once("dialog", (dialog) => {
      expect(dialog.message()).toContain(created.name);
      void dialog.dismiss();
    });
    await remove.click();
    await expect(food(page, created.name)).toBeVisible();

    page.once("dialog", (dialog) => void dialog.accept());
    await remove.click();
    await expect(food(page, created.name)).toHaveCount(0);
    await page.reload();
    await expect(food(page, created.name)).toHaveCount(0);
  });

  test("FOOD-E2E-09 [Autorización] los alimentos del catálogo no se pueden editar ni eliminar", async ({ page, context }) => {
    await signIn(context);
    await openFoods(page);

    await expect(visible(page.getByText(/^Catálogo( global)?$/)).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Editar / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Eliminar / })).toHaveCount(0);
  });
});
