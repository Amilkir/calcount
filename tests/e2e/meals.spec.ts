import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { createFood, createMeal, signIn, uniqueName, type SignedIn } from "./support/session";

// Alimento A: 130 kcal por 100 g. Alimento B: 70 kcal por unidad.
// Comida base: 200 g de A (260 kcal) + 3 unidades de B (210 kcal) = 470 kcal.
const MEAL_KCAL = 470;

async function setup(context: Parameters<typeof signIn>[0]) {
  const user = await signIn(context);
  const rice = await createFood(user.api, { calories: 130 });
  const egg = await createFood(user.api, { calories: 70, servingUnit: "UNIT", foodType: "PROTEINAS" });
  return { user, rice, egg };
}

async function openMealsTab(page: Page, count: number) {
  await page.goto("/foods");
  await page.getByRole("button", { name: `Comidas (${count})` }).click();
}

async function pickFood(page: Page, index: number, name: string, quantity: string) {
  await page.getByRole("combobox", { name: `Alimento ${index}` }).click();
  await page.getByRole("combobox", { name: `Alimento ${index}` }).fill(name);
  await page.getByRole("option", { name: new RegExp(name) }).click();
  await page.getByLabel(`Cantidad del alimento ${index}`).fill(quantity);
}

async function openMealPanel(page: Page, user: SignedIn) {
  await page.goto(`/profiles/${user.profileId}`);
  await page.getByRole("heading", { name: "Desayuno", exact: true }).locator("xpath=ancestor::div[2]")
    .getByRole("button", { name: "+ Agregar alimento" }).click();
  const dialog = page.getByRole("dialog", { name: "Agregar a Desayuno" });
  await dialog.getByRole("button", { name: "Comidas", exact: true }).click();
  return dialog;
}

test.describe("crear y administrar comidas guardadas", () => {
  test("crea una comida con dos alimentos y calcula su total", async ({ page, context }) => {
    const { rice, egg } = await setup(context);
    await openMealsTab(page, 0);

    await page.getByRole("button", { name: "+ Nueva comida" }).click();
    await page.getByLabel("Nombre").fill("Desayuno típico E2E");
    await pickFood(page, 1, rice.name, "200");
    await page.getByRole("button", { name: "+ Añadir alimento" }).click();
    await pickFood(page, 2, egg.name, "3");
    await expect(page.getByText(new RegExp(`Total:\\s*${MEAL_KCAL}\\s*kcal`))).toBeVisible();
    await page.getByRole("button", { name: "Guardar comida" }).click();

    await expect(page.getByRole("heading", { name: "Nueva comida" })).toBeHidden();
    await expect(page.getByRole("heading", { name: "Desayuno típico E2E" })).toBeVisible();
    await expect(page.getByText(`${MEAL_KCAL} kcal`).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Comidas (1)" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: "Comidas (1)" })).toBeVisible();
  });

  test("no deja guardar sin nombre o sin un alimento con cantidad", async ({ page, context }) => {
    const { rice } = await setup(context);
    await openMealsTab(page, 0);
    await page.getByRole("button", { name: "+ Nueva comida" }).click();
    const save = page.getByRole("button", { name: "Guardar comida" });

    await expect(save).toBeDisabled();
    await page.getByLabel("Nombre").fill("Comida incompleta");
    await expect(save).toBeDisabled();
    await pickFood(page, 1, rice.name, "100");
    await expect(save).toBeEnabled();
  });

  test("una comida porcionable muestra las calorías por porción", async ({ page, context }) => {
    const user = await signIn(context);
    const food = await createFood(user.api, { calories: 200 }); // 300 g = 600 kcal
    await openMealsTab(page, 0);

    await page.getByRole("button", { name: "+ Nueva comida" }).click();
    await page.getByLabel("Nombre").fill("Pasticho E2E");
    await pickFood(page, 1, food.name, "300");
    await page.getByLabel("¿Es una comida porcionable?").check();
    await page.getByLabel("¿Cuántas porciones rinde?").fill("4");

    await expect(page.getByText(/Total:\s*600\s*kcal/)).toBeVisible();
    await expect(page.getByText(/150\s*kcal\s*por porción/)).toBeVisible();
    await page.getByRole("button", { name: "Guardar comida" }).click();
    await expect(page.getByText("Rinde 4 porciones")).toBeVisible();
    // La tarjeta guardada también calcula por porción (600 / 4), no solo el formulario.
    await expect(page.getByText(/150\s*kcal\s*por porción/)).toBeVisible();
    await expect(page.getByText(/2400\s*kcal\s*por porción/)).toHaveCount(0);
  });

  test("edita las cantidades de una comida y el total se actualiza", async ({ page, context }) => {
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, [{ foodId: rice.id, quantity: 200 }, { foodId: egg.id, quantity: 3 }]);
    await openMealsTab(page, 1);

    await page.getByRole("button", { name: `Editar ${meal.name}` }).click();
    await page.getByLabel("Cantidad del alimento 1").fill("100");
    await expect(page.getByText(/Total:\s*340\s*kcal/)).toBeVisible(); // 130 + 210
    await page.getByRole("button", { name: "Guardar cambios" }).click();

    // Con el formulario abierto "Total: 340 kcal" ya coincide: se espera a que cierre, o la recarga cancelaría el guardado.
    await expect(page.getByRole("heading", { name: "Editar comida" })).toBeHidden();
    await expect(page.getByText("340 kcal").first()).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Comidas (1)" }).click();
    await expect(page.getByText("340 kcal").first()).toBeVisible();
  });

  test("eliminar pide confirmación y no cambia lo ya registrado en el día", async ({ page, context }) => {
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, [{ foodId: rice.id, quantity: 200 }, { foodId: egg.id, quantity: 3 }]);

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await dialog.getByRole("button", { name: "Agregar 2 alimentos" }).click();
    await expect(page.getByText(new RegExp(`Consumido:\\s*${MEAL_KCAL}\\s*kcal`))).toBeVisible();

    await openMealsTab(page, 1);
    page.once("dialog", (d) => {
      expect(d.message()).toContain(meal.name);
      void d.dismiss();
    });
    await page.getByRole("button", { name: `Eliminar ${meal.name}` }).click();
    await expect(page.getByRole("heading", { name: meal.name })).toBeVisible();

    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: `Eliminar ${meal.name}` }).click();
    await expect(page.getByRole("heading", { name: meal.name })).toHaveCount(0);

    await page.goto(`/profiles/${user.profileId}`);
    await expect(page.getByText(new RegExp(`Consumido:\\s*${MEAL_KCAL}\\s*kcal`))).toBeVisible();
  });
});

test.describe("cargar una comida guardada al día", () => {
  test("agrega todos sus alimentos y los totales suman", async ({ page, context }) => {
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, [{ foodId: rice.id, quantity: 200 }, { foodId: egg.id, quantity: 3 }]);

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await expect(dialog.getByText(new RegExp(`Total:\\s*${MEAL_KCAL}\\s*kcal`))).toBeVisible();
    await dialog.getByRole("button", { name: "Agregar 2 alimentos" }).click();

    await expect(dialog).toBeHidden();
    const breakfast = page.getByRole("heading", { name: "Desayuno", exact: true }).locator("xpath=ancestor::div[2]");
    await expect(breakfast.getByText(rice.name)).toBeVisible();
    await expect(breakfast.getByText(egg.name)).toBeVisible();
    await expect(page.getByText(new RegExp(`Consumido:\\s*${MEAL_KCAL}\\s*kcal`))).toBeVisible();
  });

  test("permite desmarcar un alimento y ajustar la cantidad de hoy sin cambiar la comida guardada", async ({ page, context }) => {
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, [{ foodId: rice.id, quantity: 200 }, { foodId: egg.id, quantity: 3 }]);

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await dialog.getByLabel(`Incluir ${egg.name}`).uncheck();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill("100");
    await expect(dialog.getByText(/Total:\s*130\s*kcal/)).toBeVisible();
    await dialog.getByRole("button", { name: "Agregar 1 alimento" }).click();

    await expect(page.getByText(/Consumido:\s*130\s*kcal/)).toBeVisible();
    const saved = await user.api<{ items: { quantity: number }[] }[]>("GET", "/api/meals");
    expect(saved.body[0].items.map((i) => i.quantity).sort((a, b) => a - b)).toEqual([3, 200]);
  });

  test("una comida porcionable se carga por porciones (2 de 4 = la mitad de 600 kcal)", async ({ page, context }) => {
    const user = await signIn(context);
    const food = await createFood(user.api, { calories: 200 });
    const meal = await createMeal(user.api, [{ foodId: food.id, quantity: 300 }], { servings: 4 });

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await dialog.getByLabel("Porciones consumidas").fill("2");
    await dialog.getByRole("button", { name: /^Agregar/ }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(meal.name).first()).toBeVisible();
    await expect(page.getByText(/Consumido:\s*300\s*kcal/)).toBeVisible();
  });

  test("no deja cargar una comida con una cantidad vacía o en 0", async ({ page, context }) => {
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, [{ foodId: rice.id, quantity: 200 }, { foodId: egg.id, quantity: 3 }]);

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    const add = dialog.getByRole("button", { name: /^Agregar/ });
    await expect(add).toBeEnabled();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill("");
    await expect(add).toBeDisabled();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill("0");
    await expect(add).toBeDisabled();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill("200");
    await expect(add).toBeEnabled();
  });

  test("al armar una comida, alimentos con el mismo nombre se distinguen en el selector", async ({ page, context }) => {
    const user = await signIn(context);
    const name = uniqueName("Arroz");
    await createFood(user.api, { name, calories: 130 });
    await createFood(user.api, { name, calories: 4140 });
    await openMealsTab(page, 0);

    await page.getByRole("button", { name: "+ Nueva comida" }).click();
    await page.getByRole("combobox", { name: "Alimento 1" }).click();
    await page.getByRole("combobox", { name: "Alimento 1" }).fill(name);
    await expect(page.getByRole("option", { name: new RegExp(name) })).toHaveCount(2);
    await expect(page.getByRole("option", { name: /130 kcal/ })).toHaveCount(1);
    await expect(page.getByRole("option", { name: /4140 kcal/ })).toHaveCount(1);
  });

  test("la tarjeta de la comida aclara qué alimento es cuando hay nombres repetidos", async ({ page, context }) => {
    const user = await signIn(context);
    const name = uniqueName("Arroz");
    await createFood(user.api, { name, calories: 130 });
    const other = await createFood(user.api, { name, calories: 4140 });
    await createMeal(user.api, [{ foodId: other.id, quantity: 100 }]);
    await openMealsTab(page, 1);

    await expect(page.getByText(/\(4140 kcal por 100 g\)/).filter({ visible: true })).toHaveCount(1);
  });

  test("las porciones deben ser enteras o medias", async ({ page, context }) => {
    const user = await signIn(context);
    const food = await createFood(user.api, { calories: 200 });
    const meal = await createMeal(user.api, [{ foodId: food.id, quantity: 300 }], { servings: 4 });

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await dialog.getByLabel("Porciones consumidas").fill("1.3");

    await expect(dialog.getByText("Usa porciones enteras o medias")).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Agregar/ })).toBeDisabled();
  });
});
