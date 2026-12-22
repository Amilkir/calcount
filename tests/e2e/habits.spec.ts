import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { GOAL_KCAL, signIn, todayUtc } from "./support/session";

// Perfil de signIn: 80 kg → meta de agua 80 × 35 = 2800 ml (2,80 L), 12 segmentos de 250 ml.
// Meta de calorías base: GOAL_KCAL (2099).

const card = (page: Page, title: string): Locator =>
  page.getByRole("heading", { name: title, exact: true }).locator("xpath=ancestor::div[2]");

async function goalKcal(page: Page): Promise<number> {
  const text = await page.locator("p", { hasText: /^Meta:/ }).locator("span").innerText();
  return Number(text);
}

test.describe("hidratación", () => {
  test("suma y resta vasos, y lo guardado sobrevive a recargar", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const water = card(page, "Hidratación");

    await expect(water).toContainText(/0\.00\s*\/\s*2\.80 L/);
    await expect(water).toContainText("Faltan 2.80 L");
    await expect(water.getByRole("button", { name: "− 250 ml" })).toBeDisabled();

    await water.getByRole("button", { name: "+ 250 ml" }).click();
    await expect(water).toContainText(/0\.25\s*\/\s*2\.80 L/);
    await expect(water).toContainText("Faltan 2.55 L");

    await water.getByRole("button", { name: "+ 500 ml" }).click();
    await expect(water).toContainText(/0\.75\s*\/\s*2\.80 L/);

    await water.getByRole("button", { name: "− 250 ml" }).click();
    await expect(water).toContainText(/0\.50\s*\/\s*2\.80 L/);

    await expect.poll(async () => {
      const res = await user.api<{ waterMl: number }[]>("GET", `/api/profiles/${user.profileId}/daily-logs?startDate=${todayUtc()}&endDate=${todayUtc()}`);
      return res.body[0]?.waterMl;
    }).toBe(500);

    await page.reload();
    await expect(card(page, "Hidratación")).toContainText(/0\.50\s*\/\s*2\.80 L/);
  });

  test("los segmentos fijan el total y tocar el último lleno lo vacía", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const water = card(page, "Hidratación");

    await water.getByRole("button", { name: "1000 ml" }).click();
    await expect(water).toContainText(/1\.00\s*\/\s*2\.80 L/);
    await expect(water.getByRole("button", { name: "1000 ml" })).toHaveAttribute("aria-pressed", "true");
    await expect(water.getByRole("button", { name: "1250 ml" })).toHaveAttribute("aria-pressed", "false");

    await water.getByRole("button", { name: "1000 ml" }).click();
    await expect(water).toContainText(/0\.75\s*\/\s*2\.80 L/);
  });

  test("al llegar a la meta se avisa", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const water = card(page, "Hidratación");

    // 3000 ml ≥ 2800 ml
    await water.getByRole("button", { name: "3000 ml" }).click();
    await expect(water).toContainText("Meta alcanzada");
    await expect(water).not.toContainText("Faltan");
  });
});

test.describe("suplementos", () => {
  const PLAN = [{ id: "CREATINE", times: 2 }, { id: "custom:Zinc", times: 1 }];

  test("marca y quita tomas, el contador avanza y persiste", async ({ page, context }) => {
    const user = await signIn(context);
    const patched = await user.api("PATCH", `/api/profiles/${user.profileId}`, { supplements: PLAN });
    expect(patched.status).toBe(200);
    await page.goto(`/profiles/${user.profileId}`);
    const sup = card(page, "Suplementos");

    await expect(sup).toContainText("Faltan 3 tomas");
    await expect(sup).toContainText("Faltan 2 tomas"); // la creatina, 2 tomas al día
    await expect(sup.getByRole("group", { name: "Creatina" })).toContainText("0/2");
    await expect(sup.getByRole("button", { name: "Quitar una toma de Creatina" })).toBeDisabled();

    await sup.getByRole("button", { name: "Marcar una toma de Creatina" }).click();
    await expect(sup.getByRole("group", { name: "Creatina" })).toContainText("1/2");
    await expect(sup).toContainText("Falta 1 toma");
    await expect(sup).toContainText("Faltan 2 tomas"); // el encabezado: 1 de creatina + 1 de zinc

    await sup.getByRole("button", { name: "Marcar una toma de Creatina" }).click();
    await expect(sup.getByRole("group", { name: "Creatina" })).toContainText("2/2");
    await expect(sup.getByRole("button", { name: "Creatina: todas las tomas marcadas" })).toBeDisabled();
    await expect(sup).toContainText("Faltan 1 toma");

    await sup.getByRole("button", { name: "Marcar una toma de Zinc" }).click();
    await expect(sup).toContainText("Todos tomados");

    await page.reload();
    const after = card(page, "Suplementos");
    await expect(after).toContainText("Todos tomados");
    await expect(after.getByRole("group", { name: "Creatina" })).toContainText("2/2");

    await after.getByRole("button", { name: "Quitar una toma de Creatina" }).click();
    await expect(after.getByRole("group", { name: "Creatina" })).toContainText("1/2");
    await expect(after).not.toContainText("Todos tomados");
  });

  test("sin suplementos en el perfil no aparece la tarjeta", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    await expect(page.getByRole("heading", { name: "Hidratación", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Suplementos", exact: true })).toHaveCount(0);
  });
});

test.describe("entrenamiento y deportes", () => {
  // Fútbol (7 MET), 60 min, 80 kg, mantenimiento:
  //   60 × (7 − 1) × 3,5 × 80 / 200 = 504 kcal netas × 0,95 = 478,8 → +479
  // Con 30 min: 252 × 0,95 = 239,4 → +239
  test("marcar un deporte suma sus kcal a la meta y se puede ajustar", async ({ page, context }) => {
    const user = await signIn(context);
    const patched = await user.api("PATCH", `/api/profiles/${user.profileId}`, {
      sports: [{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }],
    });
    expect(patched.status).toBe(200);
    await page.goto(`/profiles/${user.profileId}`);
    const sports = card(page, "Entrenamiento / Deportes");

    const base = await goalKcal(page);
    await expect(sports).toContainText("60 min · +479 kcal");
    await expect(sports).not.toContainText("a tu meta");

    await sports.getByRole("checkbox", { name: "Fútbol" }).check();
    await expect(sports).toContainText("+479 kcal a tu meta");
    await expect.poll(() => goalKcal(page)).toBe(base + 479);

    const minutes = sports.getByLabel("Minutos de Fútbol");
    await minutes.fill("30");
    await minutes.press("Enter");
    await expect(sports).toContainText("+239 kcal a tu meta");
    await expect.poll(() => goalKcal(page)).toBe(base + 239);

    await page.reload();
    const after = card(page, "Entrenamiento / Deportes");
    await expect(after.getByRole("checkbox", { name: "Fútbol" })).toBeChecked();
    await expect(after.getByLabel("Minutos de Fútbol")).toHaveValue("30");
    await expect.poll(() => goalKcal(page)).toBe(base + 239);

    await after.getByRole("checkbox", { name: "Fútbol" }).uncheck();
    await expect(after).not.toContainText("a tu meta");
    await expect.poll(() => goalKcal(page)).toBe(base);
  });

  test("minutos inválidos vuelven al valor guardado", async ({ page, context }) => {
    const user = await signIn(context);
    await user.api("PATCH", `/api/profiles/${user.profileId}`, {
      sports: [{ sport: "FOOTBALL", minutes: 60, perWeek: 2 }],
    });
    await page.goto(`/profiles/${user.profileId}`);
    const sports = card(page, "Entrenamiento / Deportes");
    await sports.getByRole("checkbox", { name: "Fútbol" }).check();

    const minutes = sports.getByLabel("Minutos de Fútbol");
    for (const invalid of ["", "0"]) {
      await minutes.fill(invalid);
      await minutes.press("Enter");
      await expect(minutes).toHaveValue("60");
    }
    await expect(sports).toContainText("+479 kcal a tu meta");
  });

  // El perfil de signIn (actividad moderada) trae un entrenamiento por defecto: musculación, 60 min.
  //   60 × (5 − 1) × 3,5 × 80 / 200 = 336 kcal netas × 0,95 = 319,2 → +319
  test("el entrenamiento por defecto del perfil aparece y suma a la meta al marcarlo", async ({ page, context }) => {
    const user = await signIn(context);
    await page.goto(`/profiles/${user.profileId}`);
    const sports = card(page, "Entrenamiento / Deportes");

    await expect(sports).toContainText("60 min · +319 kcal");
    expect(await goalKcal(page)).toBe(GOAL_KCAL);

    await sports.getByRole("checkbox", { name: "Musculación" }).check();
    await expect.poll(() => goalKcal(page)).toBe(GOAL_KCAL + 319);
  });
});
