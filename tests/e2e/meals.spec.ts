import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { createFood, createMeal, signIn, uniqueName, type SignedIn } from "./support/session";

const EXPECTED = {
  // Alimento A: 130 kcal por 100 g. Alimento B: 70 kcal por unidad.
  // Comida base: 200 g de A (260 kcal) + 3 unidades de B (210 kcal) = 470 kcal.
  rice: { calories: 130 },
  egg: { calories: 70 },
  baseItems: { riceGrams: 200, eggUnits: 3 },
  mealKcal: 470,
  creation: { name: "Desayuno típico E2E", riceGrams: "200", eggUnits: "3", countAfter: "Comidas (1)" },
  incomplete: { name: "Comida incompleta", grams: "100" },
  // Comida porcionable: 300 g de un alimento de 200 kcal/100 g = 600 kcal; 4 porciones → 150 kcal c/u.
  servings: {
    name: "Pasticho E2E",
    foodCalories: 200,
    grams: "300",
    yields: "4",
    totalKcal: 600,
    perServingKcal: 150,
    wrongPerServingKcal: 2400,
    yieldsLabel: "Rinde 4 porciones",
    // Cargar al día 2 de 4 porciones = la mitad de 600 = 300 kcal.
    eaten: "2",
    consumedKcal: 300,
    // Valor no permitido (ni entero ni medio).
    invalidEaten: "1.3",
    invalidMessage: "Usa porciones enteras o medias",
  },
  // Edición: arroz 200 g → 100 g; total = 130 + 210 = 340 kcal.
  edit: { riceGrams: "100", totalKcal: 340 },
  // Carga al día sin el huevo y con arroz 100 g: 130 kcal; la comida guardada conserva [3, 200].
  adjust: { riceGrams: "100", kcal: 130, savedQuantities: [3, 200] },
  invalidQuantities: { empty: "", zero: "0", valid: "200" },
  // Mismo nombre, calorías distintas (130 vs 4140).
  sameName: { prefix: "Arroz", lowCalories: 130, highCalories: 4140, lowLabel: /130 kcal/, highLabel: /4140 kcal/, cardLabel: /\(4140 kcal por 100 g\)/, cardGrams: 100 },
};

const totalText = (kcal: number) => new RegExp(`Total:\\s*${kcal}\\s*kcal`);
const consumedText = (kcal: number) => new RegExp(`Consumido:\\s*${kcal}\\s*kcal`);
const baseItems = (riceId: string, eggId: string) => [
  { foodId: riceId, quantity: EXPECTED.baseItems.riceGrams },
  { foodId: eggId, quantity: EXPECTED.baseItems.eggUnits },
];

async function setup(context: Parameters<typeof signIn>[0]) {
  const user = await signIn(context);
  const rice = await createFood(user.api, { calories: EXPECTED.rice.calories });
  const egg = await createFood(user.api, { calories: EXPECTED.egg.calories, servingUnit: "UNIT", foodType: "PROTEINAS" });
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

test.describe("MEAL · crear y administrar comidas guardadas", () => {
  test("MEAL-E2E-01 [Regla de negocio] crea una comida con dos alimentos y calcula su total", async ({ page, context }) => {
    const e = EXPECTED.creation;
    const { rice, egg } = await setup(context);
    await openMealsTab(page, 0);

    await page.getByRole("button", { name: "+ Nueva comida" }).click();
    await page.getByLabel("Nombre").fill(e.name);
    await pickFood(page, 1, rice.name, e.riceGrams);
    await page.getByRole("button", { name: "+ Añadir alimento" }).click();
    await pickFood(page, 2, egg.name, e.eggUnits);
    await expect(page.getByText(totalText(EXPECTED.mealKcal))).toBeVisible();
    await page.getByRole("button", { name: "Guardar comida" }).click();

    await expect(page.getByRole("heading", { name: "Nueva comida" })).toBeHidden();
    await expect(page.getByRole("heading", { name: e.name })).toBeVisible();
    await expect(page.getByText(`${EXPECTED.mealKcal} kcal`).first()).toBeVisible();
    await expect(page.getByRole("button", { name: e.countAfter })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: e.countAfter })).toBeVisible();
  });

  test("MEAL-E2E-02 [Validación] no deja guardar sin nombre o sin un alimento con cantidad", async ({ page, context }) => {
    const e = EXPECTED.incomplete;
    const { rice } = await setup(context);
    await openMealsTab(page, 0);
    await page.getByRole("button", { name: "+ Nueva comida" }).click();
    const save = page.getByRole("button", { name: "Guardar comida" });

    await expect(save).toBeDisabled();
    await page.getByLabel("Nombre").fill(e.name);
    await expect(save).toBeDisabled();
    await pickFood(page, 1, rice.name, e.grams);
    await expect(save).toBeEnabled();
  });

  test("MEAL-E2E-03 [Regla de negocio] una comida porcionable muestra las calorías por porción", async ({ page, context }) => {
    const e = EXPECTED.servings;
    const user = await signIn(context);
    const food = await createFood(user.api, { calories: e.foodCalories }); // 300 g = 600 kcal
    await openMealsTab(page, 0);

    await page.getByRole("button", { name: "+ Nueva comida" }).click();
    await page.getByLabel("Nombre").fill(e.name);
    await pickFood(page, 1, food.name, e.grams);
    await page.getByLabel("¿Es una comida porcionable?").check();
    await page.getByLabel("¿Cuántas porciones rinde?").fill(e.yields);

    const perServing = new RegExp(`${e.perServingKcal}\\s*kcal\\s*por porción`);
    await expect(page.getByText(totalText(e.totalKcal))).toBeVisible();
    await expect(page.getByText(perServing)).toBeVisible();
    await page.getByRole("button", { name: "Guardar comida" }).click();
    await expect(page.getByText(e.yieldsLabel)).toBeVisible();
    // La tarjeta guardada también calcula por porción (600 / 4), no solo el formulario.
    await expect(page.getByText(perServing)).toBeVisible();
    await expect(page.getByText(new RegExp(`${e.wrongPerServingKcal}\\s*kcal\\s*por porción`))).toHaveCount(0);
  });

  test("MEAL-E2E-04 [Efecto lateral] edita las cantidades de una comida y el total se actualiza", async ({ page, context }) => {
    const e = EXPECTED.edit;
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, baseItems(rice.id, egg.id));
    await openMealsTab(page, 1);

    await page.getByRole("button", { name: `Editar ${meal.name}` }).click();
    await page.getByLabel("Cantidad del alimento 1").fill(e.riceGrams);
    await expect(page.getByText(totalText(e.totalKcal))).toBeVisible(); // 130 + 210
    await page.getByRole("button", { name: "Guardar cambios" }).click();

    // Con el formulario abierto "Total: 340 kcal" ya coincide: se espera a que cierre, o la recarga cancelaría el guardado.
    await expect(page.getByRole("heading", { name: "Editar comida" })).toBeHidden();
    await expect(page.getByText(`${e.totalKcal} kcal`).first()).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Comidas (1)" }).click();
    await expect(page.getByText(`${e.totalKcal} kcal`).first()).toBeVisible();
  });

  test("MEAL-E2E-05 [Efecto lateral] eliminar pide confirmación y no cambia lo ya registrado en el día", async ({ page, context }) => {
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, baseItems(rice.id, egg.id));

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await dialog.getByRole("button", { name: "Agregar 2 alimentos" }).click();
    await expect(page.getByText(consumedText(EXPECTED.mealKcal))).toBeVisible();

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
    await expect(page.getByText(consumedText(EXPECTED.mealKcal))).toBeVisible();
  });
});

test.describe("MEAL · cargar una comida guardada al día", () => {
  test("MEAL-E2E-06 [Regla de negocio] agrega todos sus alimentos y los totales suman", async ({ page, context }) => {
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, baseItems(rice.id, egg.id));

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await expect(dialog.getByText(totalText(EXPECTED.mealKcal))).toBeVisible();
    await dialog.getByRole("button", { name: "Agregar 2 alimentos" }).click();

    await expect(dialog).toBeHidden();
    const breakfast = page.getByRole("heading", { name: "Desayuno", exact: true }).locator("xpath=ancestor::div[2]");
    await expect(breakfast.getByText(rice.name)).toBeVisible();
    await expect(breakfast.getByText(egg.name)).toBeVisible();
    await expect(page.getByText(consumedText(EXPECTED.mealKcal))).toBeVisible();
  });

  test("MEAL-E2E-07 [Efecto lateral] permite desmarcar un alimento y ajustar la cantidad de hoy sin cambiar la comida guardada", async ({ page, context }) => {
    const e = EXPECTED.adjust;
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, baseItems(rice.id, egg.id));

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await dialog.getByLabel(`Incluir ${egg.name}`).uncheck();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill(e.riceGrams);
    await expect(dialog.getByText(totalText(e.kcal))).toBeVisible();
    await dialog.getByRole("button", { name: "Agregar 1 alimento" }).click();

    await expect(page.getByText(consumedText(e.kcal))).toBeVisible();
    const saved = await user.api<{ items: { quantity: number }[] }[]>("GET", "/api/meals");
    expect(saved.body[0].items.map((i) => i.quantity).sort((a, b) => a - b)).toEqual(e.savedQuantities);
  });

  test("MEAL-E2E-08 [Regla de negocio] una comida porcionable se carga por porciones (2 de 4 = la mitad de 600 kcal)", async ({ page, context }) => {
    const e = EXPECTED.servings;
    const user = await signIn(context);
    const food = await createFood(user.api, { calories: e.foodCalories });
    const meal = await createMeal(user.api, [{ foodId: food.id, quantity: Number(e.grams) }], { servings: Number(e.yields) });

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await dialog.getByLabel("Porciones consumidas").fill(e.eaten);
    await dialog.getByRole("button", { name: /^Agregar/ }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(meal.name).first()).toBeVisible();
    await expect(page.getByText(consumedText(e.consumedKcal))).toBeVisible();
  });

  test("MEAL-E2E-09 [Validación] no deja cargar una comida con una cantidad vacía o en 0", async ({ page, context }) => {
    const e = EXPECTED.invalidQuantities;
    const { user, rice, egg } = await setup(context);
    const meal = await createMeal(user.api, baseItems(rice.id, egg.id));

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    const add = dialog.getByRole("button", { name: /^Agregar/ });
    await expect(add).toBeEnabled();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill(e.empty);
    await expect(add).toBeDisabled();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill(e.zero);
    await expect(add).toBeDisabled();
    await dialog.getByLabel(`Cantidad de ${rice.name}`).fill(e.valid);
    await expect(add).toBeEnabled();
  });

  test("MEAL-E2E-10 [Regla de negocio] al armar una comida, alimentos con el mismo nombre se distinguen en el selector", async ({ page, context }) => {
    const e = EXPECTED.sameName;
    const user = await signIn(context);
    const name = uniqueName(e.prefix);
    await createFood(user.api, { name, calories: e.lowCalories });
    await createFood(user.api, { name, calories: e.highCalories });
    await openMealsTab(page, 0);

    await page.getByRole("button", { name: "+ Nueva comida" }).click();
    await page.getByRole("combobox", { name: "Alimento 1" }).click();
    await page.getByRole("combobox", { name: "Alimento 1" }).fill(name);
    await expect(page.getByRole("option", { name: new RegExp(name) })).toHaveCount(2);
    await expect(page.getByRole("option", { name: e.lowLabel })).toHaveCount(1);
    await expect(page.getByRole("option", { name: e.highLabel })).toHaveCount(1);
  });

  test("MEAL-E2E-11 [Regla de negocio] la tarjeta de la comida aclara qué alimento es cuando hay nombres repetidos", async ({ page, context }) => {
    const e = EXPECTED.sameName;
    const user = await signIn(context);
    const name = uniqueName(e.prefix);
    await createFood(user.api, { name, calories: e.lowCalories });
    const other = await createFood(user.api, { name, calories: e.highCalories });
    await createMeal(user.api, [{ foodId: other.id, quantity: e.cardGrams }]);
    await openMealsTab(page, 1);

    await expect(page.getByText(e.cardLabel).filter({ visible: true })).toHaveCount(1);
  });

  test("MEAL-E2E-12 [Validación] las porciones deben ser enteras o medias", async ({ page, context }) => {
    const e = EXPECTED.servings;
    const user = await signIn(context);
    const food = await createFood(user.api, { calories: e.foodCalories });
    const meal = await createMeal(user.api, [{ foodId: food.id, quantity: Number(e.grams) }], { servings: Number(e.yields) });

    const dialog = await openMealPanel(page, user);
    await dialog.getByRole("button", { name: new RegExp(meal.name) }).click();
    await dialog.getByLabel("Porciones consumidas").fill(e.invalidEaten);

    await expect(dialog.getByText(e.invalidMessage)).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Agregar/ })).toBeDisabled();
  });
});
