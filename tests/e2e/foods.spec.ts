import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { createFood, signIn, uniqueName } from "./support/session";

const IDENTICAL = "Ya existe un alimento idéntico (mismo nombre, porción, calorías y macros).";

// En móvil el listado son tarjetas y en escritorio una tabla: los dos existen en el DOM y CSS oculta uno.
const visible = (locator: Locator) => locator.filter({ visible: true });
const food = (page: Page, name: string) => visible(page.getByText(name, { exact: true }));

async function openFoods(page: Page) {
  await page.goto("/foods");
  await expect(page.getByRole("heading", { name: "Alimentos", exact: true })).toBeVisible();
}

async function fillNewFood(page: Page, data: { name: string; calories: string; protein?: string }) {
  await page.getByRole("button", { name: "+ Nuevo alimento" }).click();
  await page.getByLabel("Nombre").fill(data.name);
  await page.getByLabel(/^Calorías/).fill(data.calories);
  if (data.protein) await page.getByLabel(/^Proteína/).fill(data.protein);
}

test.describe("alimentos propios", () => {
  test("crea un alimento y queda en el listado después de recargar", async ({ page, context }) => {
    await signIn(context);
    const name = uniqueName("Granola");
    await openFoods(page);

    await fillNewFood(page, { name, calories: "437", protein: "9" });
    await page.getByRole("button", { name: "Guardar alimento" }).click();

    await expect(page.getByRole("heading", { name: "Nuevo alimento" })).toBeHidden();
    await expect(food(page, name)).toBeVisible();
    await expect(visible(page.getByText("437 kcal"))).toBeVisible();

    await page.reload();
    await expect(food(page, name)).toBeVisible();
  });

  test("no deja guardar sin nombre o sin calorías", async ({ page, context }) => {
    await signIn(context);
    await openFoods(page);
    await page.getByRole("button", { name: "+ Nuevo alimento" }).click();
    const save = page.getByRole("button", { name: "Guardar alimento" });

    await expect(save).toBeDisabled();
    await page.getByLabel("Nombre").fill(uniqueName("Sin calorías"));
    await expect(save).toBeDisabled();
    await page.getByLabel(/^Calorías/).fill("100");
    await expect(save).toBeEnabled();
  });

  test("un alimento idéntico a otro propio muestra el error y no se duplica", async ({ page, context }) => {
    const user = await signIn(context);
    const existing = await createFood(user.api, { calories: 4140 });
    await openFoods(page);

    await fillNewFood(page, { name: existing.name, calories: "4140" });
    await page.getByRole("button", { name: "Guardar alimento" }).click();

    await expect(page.getByText(IDENTICAL)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Nuevo alimento" })).toBeVisible();
    await expect(food(page, existing.name)).toHaveCount(1);
  });

  test("el mismo nombre con otras calorías sí se puede crear y ambos se listan", async ({ page, context }) => {
    const user = await signIn(context);
    const existing = await createFood(user.api, { calories: 4140 });
    await openFoods(page);

    await fillNewFood(page, { name: existing.name, calories: "4205" });
    await page.getByRole("button", { name: "Guardar alimento" }).click();

    await expect(page.getByRole("heading", { name: "Nuevo alimento" })).toBeHidden();
    await expect(food(page, existing.name)).toHaveCount(2);
    await expect(visible(page.getByText("4140 kcal"))).toBeVisible();
    await expect(visible(page.getByText("4205 kcal"))).toBeVisible();
  });

  test("al editar, Guardar cambios se deshabilita con calorías vacías o en 0", async ({ page, context }) => {
    const user = await signIn(context);
    const created = await createFood(user.api, { calories: 1150 });
    await openFoods(page);

    await page.getByRole("button", { name: `Editar ${created.name}` }).click();
    const save = page.getByRole("button", { name: "Guardar cambios" });
    await expect(save).toBeEnabled();
    await page.getByLabel(/^Calorías/).fill("");
    await expect(save).toBeDisabled();
    await page.getByLabel(/^Calorías/).fill("0");
    await expect(save).toBeDisabled();
    await page.getByLabel(/^Calorías/).fill("1175");
    await expect(save).toBeEnabled();
  });

  test("edita las calorías de un alimento propio", async ({ page, context }) => {
    const user = await signIn(context);
    const created = await createFood(user.api, { calories: 1150 });
    await openFoods(page);

    await page.getByRole("button", { name: `Editar ${created.name}` }).click();
    await expect(page.getByRole("heading", { name: `Editar «${created.name}»` })).toBeVisible();
    await page.getByLabel(/^Calorías/).fill("1175");
    await page.getByRole("button", { name: "Guardar cambios" }).click();

    await expect(page.getByRole("heading", { name: /^Editar «/ })).toBeHidden();
    await expect(visible(page.getByText("1175 kcal"))).toBeVisible();
    await expect(visible(page.getByText("1150 kcal"))).toHaveCount(0);
  });

  test("editar un alimento hasta dejarlo idéntico a otro muestra el error y no cambia nada", async ({ page, context }) => {
    const user = await signIn(context);
    const first = await createFood(user.api, { calories: 1150 });
    await createFood(user.api, { name: first.name, calories: 1160 });
    await openFoods(page);

    await visible(page.getByRole("button", { name: `Editar ${first.name}` })).last().click();
    await page.getByLabel(/^Calorías/).fill("1150");
    await page.getByRole("button", { name: "Guardar cambios" }).click();

    await expect(page.getByText(IDENTICAL)).toBeVisible();
    await page.reload();
    await expect(visible(page.getByText("1160 kcal"))).toBeVisible();
    await expect(visible(page.getByText("1150 kcal"))).toHaveCount(1);
  });

  test("eliminar pide confirmación: cancelar lo conserva y aceptar lo borra", async ({ page, context }) => {
    const user = await signIn(context);
    const created = await createFood(user.api, { calories: 123 });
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

  test("los alimentos del catálogo no se pueden editar ni eliminar", async ({ page, context }) => {
    await signIn(context);
    await openFoods(page);

    await expect(visible(page.getByText(/^Catálogo( global)?$/)).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Editar / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Eliminar / })).toHaveCount(0);
  });
});
