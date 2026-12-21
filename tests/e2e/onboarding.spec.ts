import { expect, test } from "./support/fixtures";
import { newAccount, verificationLink } from "./support/accounts";

// Hombre, 30 años, 175 cm, 80 kg, sedentario (el wizard parte con ese nivel).
// BMR Mifflin-St Jeor = 10·80 + 6.25·175 − 5·30 + 5 = 1748.75; × 1.2 = 2098.5 → 2099 kcal.
const EXPECTED_KCAL = 2099;

test("un usuario nuevo se registra, verifica su correo, calcula sus calorías y llega a su día", async ({ page }) => {
  const account = newAccount();

  await test.step("crea la cuenta desde la landing", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Crear cuenta gratis" }).click();
    await expect(page).toHaveURL(/\/signup$/);

    await page.getByLabel("Nombre").fill(account.name);
    await page.getByLabel("Correo").fill(account.email);
    await page.getByLabel("Contraseña").fill(account.password);
    await page.getByRole("button", { name: "Crear cuenta" }).click();

    await expect(page.getByText("Revisa tu correo")).toBeVisible();
    await expect(page.getByText(account.email)).toBeVisible();
  });

  await test.step("sin verificar el correo no se puede entrar", async () => {
    await page.goto("/login");
    await page.getByLabel("Correo").fill(account.email);
    await page.getByLabel("Contraseña").fill(account.password);
    await page.getByRole("button", { name: "Iniciar sesión" }).click();

    await expect(page.getByText("Confirma tu correo para iniciar sesión.")).toBeVisible();
  });

  await test.step("el enlace del correo activa la cuenta y abre la sesión", async () => {
    await page.goto(await verificationLink(account.email));
    await expect(page).toHaveURL(/\/profiles\/new$/);
  });

  await test.step("completa los datos básicos y ve su gasto estimado", async () => {
    await page.getByLabel("Nombre").fill("Ana");
    await page.getByLabel("Sexo").selectOption({ label: "Masculino" });
    await page.getByLabel("Edad (años)").fill("30");
    await page.getByLabel("Altura (cm)").fill("175");
    await page.getByLabel("Peso (kg)").fill("80");
    await page.getByRole("button", { name: "Calcular mis calorías" }).click();

    await expect(page.getByRole("heading", { name: "¡Fantástico, Ana!" })).toBeVisible();
    // Cada dato en su propio bloque: el gasto y el objetivo muestran el mismo número y un getByText
    // suelto aceptaría uno por el otro.
    await expect(page.getByText("Gasto total estimado", { exact: true }).locator("..")).toContainText(`${EXPECTED_KCAL} kcal/día`);
    await expect(page.getByText("Objetivo por defecto", { exact: true }).locator("..")).toContainText(
      `Mantenimiento · ${EXPECTED_KCAL} kcal/día`
    );
  });

  await test.step("el día arranca con la misma meta que calculó el wizard", async () => {
    await page.getByRole("link", { name: "Empezar a cargar mis comidas" }).click();

    await expect(page).toHaveURL(/\/profiles\/[^/]+$/);
    await expect(page.getByText("Calorías restantes hoy")).toBeVisible();
    await expect(page.getByText(/Meta:\s*2099\s*kcal/)).toBeVisible();
    await expect(page.getByText(/Consumido:\s*0\s*kcal/)).toBeVisible();
  });
});

test("el wizard no avanza con datos básicos incompletos", async ({ page }) => {
  const account = newAccount();
  await page.goto("/signup");
  await page.getByLabel("Nombre").fill(account.name);
  await page.getByLabel("Correo").fill(account.email);
  await page.getByLabel("Contraseña").fill(account.password);
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.goto(await verificationLink(account.email));

  const submit = page.getByRole("button", { name: "Calcular mis calorías" });
  await expect(submit).toBeDisabled();

  await page.getByLabel("Nombre").fill("Ana");
  await page.getByLabel("Sexo").selectOption({ label: "Masculino" });
  await page.getByLabel("Edad (años)").fill("30");
  await expect(submit).toBeDisabled();
});
