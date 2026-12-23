import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { GOAL_KCAL, signIn, todayUtc } from "./support/session";

// Perfil de signIn: 80 kg → meta de agua 80 × 35 = 2800 ml (2,80 L), 12 segmentos de 250 ml.
// Meta de calorías base: GOAL_KCAL (2099).
const EXPECTED = {
  water: {
    heading: "Hidratación",
    goalPattern: (liters: string) => new RegExp(`${liters.replace(".", "\\.")}\\s*\\/\\s*2\\.80 L`),
    // Secuencia: 0 → +250 = 0,25 → +500 = 0,75 → −250 = 0,50 L (500 ml guardados).
    steps: { start: "0.00", afterPlus250: "0.25", afterPlus500: "0.75", afterMinus250: "0.50", storedMl: 500 },
    missingStart: "Faltan 2.80 L",
    missingAfterPlus250: "Faltan 2.55 L",
    // Segmentos: tocar 1000 ml fija 1,00 L; tocarlo de nuevo (último lleno) lo vacía a 750 ml = 0,75 L.
    segments: { first: "1.00", afterToggle: "0.75" },
    // 3000 ml ≥ 2800 ml
    reached: "Meta alcanzada",
    missingWord: "Faltan",
  },
  supplements: {
    heading: "Suplementos",
    plan: [{ id: "CREATINE", times: 2 }, { id: "custom:Zinc", times: 1 }],
    label: "Creatina",
    // 3 tomas en total (2 creatina + 1 zinc).
    missingAll: "Faltan 3 tomas",
    missingCreatine: "Faltan 2 tomas", // la creatina, 2 tomas al día
    afterOne: { counter: "1/2", missing: "Falta 1 toma", header: "Faltan 2 tomas" }, // encabezado: 1 de creatina + 1 de zinc
    afterTwo: { counter: "2/2", missing: "Faltan 1 toma" },
    allTaken: "Todos tomados",
    zeroCounter: "0/2",
  },
  sports: {
    heading: "Entrenamiento / Deportes",
    // Fútbol (7 MET), 60 min, 80 kg, mantenimiento:
    //   60 × (7 − 1) × 3,5 × 80 / 200 = 504 kcal netas × 0,95 = 478,8 → +479
    // Con 30 min: 252 × 0,95 = 239,4 → +239
    football: { label: "Fútbol", plan: [{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }], minutes: "60", creditKcal: 479, rowLabel: "60 min · +479 kcal", goalLabel: "+479 kcal a tu meta" },
    adjusted: { minutes: "30", creditKcal: 239, goalLabel: "+239 kcal a tu meta" },
    invalidMinutes: ["", "0"],
    noGoalLabel: "a tu meta",
    // El perfil de signIn (actividad moderada) trae un entrenamiento por defecto: musculación, 60 min.
    //   60 × (5 − 1) × 3,5 × 80 / 200 = 336 kcal netas × 0,95 = 319,2 → +319
    defaultWorkout: { label: "Musculación", creditKcal: 319, rowLabel: "60 min · +319 kcal" },
  },
};

const card = (page: Page, title: string): Locator =>
  page.getByRole("heading", { name: title, exact: true }).locator("xpath=ancestor::div[2]");

async function goalKcal(page: Page): Promise<number> {
  const text = await page.locator("p", { hasText: /^Meta:/ }).locator("span").innerText();
  return Number(text);
}

test.describe("LOG · hidratación", () => {
  test("LOG-E2E-01 [Efecto lateral] suma y resta vasos, y lo guardado sobrevive a recargar", async ({ page, context }) => {
    const e = EXPECTED.water;
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const water = card(page, e.heading);

    await expect(water).toContainText(e.goalPattern(e.steps.start));
    await expect(water).toContainText(e.missingStart);
    await expect(water.getByRole("button", { name: "− 250 ml" })).toBeDisabled();

    await water.getByRole("button", { name: "+ 250 ml" }).click();
    await expect(water).toContainText(e.goalPattern(e.steps.afterPlus250));
    await expect(water).toContainText(e.missingAfterPlus250);

    await water.getByRole("button", { name: "+ 500 ml" }).click();
    await expect(water).toContainText(e.goalPattern(e.steps.afterPlus500));

    await water.getByRole("button", { name: "− 250 ml" }).click();
    await expect(water).toContainText(e.goalPattern(e.steps.afterMinus250));

    await expect.poll(async () => {
      const res = await user.api<{ waterMl: number }[]>("GET", `/api/profiles/${user.profileId}/daily-logs?startDate=${todayUtc()}&endDate=${todayUtc()}`);
      return res.body[0]?.waterMl;
    }).toBe(e.steps.storedMl);

    await page.reload();
    await expect(card(page, e.heading)).toContainText(e.goalPattern(e.steps.afterMinus250));
  });

  test("LOG-E2E-02 [Interfaz] los segmentos fijan el total y tocar el último lleno lo vacía", async ({ page, context }) => {
    const e = EXPECTED.water;
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const water = card(page, e.heading);

    await water.getByRole("button", { name: "1000 ml" }).click();
    await expect(water).toContainText(e.goalPattern(e.segments.first));
    await expect(water.getByRole("button", { name: "1000 ml" })).toHaveAttribute("aria-pressed", "true");
    await expect(water.getByRole("button", { name: "1250 ml" })).toHaveAttribute("aria-pressed", "false");

    await water.getByRole("button", { name: "1000 ml" }).click();
    await expect(water).toContainText(e.goalPattern(e.segments.afterToggle));
  });

  test("LOG-E2E-03 [Borde] al llegar a la meta se avisa", async ({ page, context }) => {
    const e = EXPECTED.water;
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const water = card(page, e.heading);

    // 3000 ml ≥ 2800 ml
    await water.getByRole("button", { name: "3000 ml" }).click();
    await expect(water).toContainText(e.reached);
    await expect(water).not.toContainText(e.missingWord);
  });
});

test.describe("LOG · suplementos", () => {
  test("LOG-E2E-04 [Efecto lateral] marca y quita tomas, el contador avanza y persiste", async ({ page, context }) => {
    const e = EXPECTED.supplements;
    const user = await signIn(context);
    const patched = await user.api("PATCH", `/api/profiles/${user.profileId}`, { supplements: e.plan });
    expect(patched.status).toBe(200);
    await page.goto(`/profiles/${user.profileId}`);
    const sup = card(page, e.heading);

    await expect(sup).toContainText(e.missingAll);
    await expect(sup).toContainText(e.missingCreatine);
    await expect(sup.getByRole("group", { name: e.label })).toContainText(e.zeroCounter);
    await expect(sup.getByRole("button", { name: `Quitar una toma de ${e.label}` })).toBeDisabled();

    await sup.getByRole("button", { name: `Marcar una toma de ${e.label}` }).click();
    await expect(sup.getByRole("group", { name: e.label })).toContainText(e.afterOne.counter);
    await expect(sup).toContainText(e.afterOne.missing);
    await expect(sup).toContainText(e.afterOne.header);

    await sup.getByRole("button", { name: `Marcar una toma de ${e.label}` }).click();
    await expect(sup.getByRole("group", { name: e.label })).toContainText(e.afterTwo.counter);
    await expect(sup.getByRole("button", { name: `${e.label}: todas las tomas marcadas` })).toBeDisabled();
    await expect(sup).toContainText(e.afterTwo.missing);

    await sup.getByRole("button", { name: "Marcar una toma de Zinc" }).click();
    await expect(sup).toContainText(e.allTaken);

    await page.reload();
    const after = card(page, e.heading);
    await expect(after).toContainText(e.allTaken);
    await expect(after.getByRole("group", { name: e.label })).toContainText(e.afterTwo.counter);

    await after.getByRole("button", { name: `Quitar una toma de ${e.label}` }).click();
    await expect(after.getByRole("group", { name: e.label })).toContainText(e.afterOne.counter);
    await expect(after).not.toContainText(e.allTaken);
  });

  test("LOG-E2E-05 [Interfaz] sin suplementos en el perfil no aparece la tarjeta", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    await expect(page.getByRole("heading", { name: EXPECTED.water.heading, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: EXPECTED.supplements.heading, exact: true })).toHaveCount(0);
  });
});

test.describe("LOG · entrenamiento y deportes", () => {
  test("LOG-E2E-06 [Regla de negocio] marcar un deporte suma sus kcal a la meta y se puede ajustar", async ({ page, context }) => {
    const { heading, football, adjusted, noGoalLabel } = EXPECTED.sports;
    const user = await signIn(context);
    const patched = await user.api("PATCH", `/api/profiles/${user.profileId}`, { sports: football.plan });
    expect(patched.status).toBe(200);
    await page.goto(`/profiles/${user.profileId}`);
    const sports = card(page, heading);

    const base = await goalKcal(page);
    await expect(sports).toContainText(football.rowLabel);
    await expect(sports).not.toContainText(noGoalLabel);

    await sports.getByRole("checkbox", { name: football.label }).check();
    await expect(sports).toContainText(football.goalLabel);
    await expect.poll(() => goalKcal(page)).toBe(base + football.creditKcal);

    const minutes = sports.getByLabel(`Minutos de ${football.label}`);
    await minutes.fill(adjusted.minutes);
    await minutes.press("Enter");
    await expect(sports).toContainText(adjusted.goalLabel);
    await expect.poll(() => goalKcal(page)).toBe(base + adjusted.creditKcal);

    await page.reload();
    const after = card(page, heading);
    await expect(after.getByRole("checkbox", { name: football.label })).toBeChecked();
    await expect(after.getByLabel(`Minutos de ${football.label}`)).toHaveValue(adjusted.minutes);
    await expect.poll(() => goalKcal(page)).toBe(base + adjusted.creditKcal);

    await after.getByRole("checkbox", { name: football.label }).uncheck();
    await expect(after).not.toContainText(noGoalLabel);
    await expect.poll(() => goalKcal(page)).toBe(base);
  });

  test("LOG-E2E-07 [Validación] minutos inválidos vuelven al valor guardado", async ({ page, context }) => {
    const { heading, football, invalidMinutes } = EXPECTED.sports;
    const user = await signIn(context);
    await user.api("PATCH", `/api/profiles/${user.profileId}`, { sports: football.plan });
    await page.goto(`/profiles/${user.profileId}`);
    const sports = card(page, heading);
    await sports.getByRole("checkbox", { name: football.label }).check();

    const minutes = sports.getByLabel(`Minutos de ${football.label}`);
    for (const invalid of invalidMinutes) {
      await minutes.fill(invalid);
      await minutes.press("Enter");
      await expect(minutes).toHaveValue(football.minutes);
    }
    await expect(sports).toContainText(football.goalLabel);
  });

  test("LOG-E2E-08 [Regla de negocio] el entrenamiento por defecto del perfil aparece y suma a la meta al marcarlo", async ({ page, context }) => {
    const { heading, defaultWorkout } = EXPECTED.sports;
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const sports = card(page, heading);

    await expect(sports).toContainText(defaultWorkout.rowLabel);
    expect(await goalKcal(page)).toBe(GOAL_KCAL);

    await sports.getByRole("checkbox", { name: defaultWorkout.label }).check();
    await expect.poll(() => goalKcal(page)).toBe(GOAL_KCAL + defaultWorkout.creditKcal);
  });
});
