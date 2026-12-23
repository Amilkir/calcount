import { expect, test } from "./support/fixtures";
import { newAccount, verificationLink } from "./support/accounts";

// Hombre, 30 años, 175 cm, 80 kg, sedentario (el wizard parte con ese nivel).
// BMR Mifflin-St Jeor = 10·80 + 6.25·175 − 5·30 + 5 = 1748.75; × 1.2 = 2098.5 → 2099 kcal.
const EXPECTED = {
  basics: { name: "Ana", sex: "Masculino", age: "30", heightCm: "175", weightKg: "80" },
  goalKcal: 2099,
  messages: {
    unverified: "Confirma tu correo para iniciar sesión.",
    checkEmail: "Revisa tu correo",
  },
};

test.describe("PROFILE · registro y wizard de perfil", () => {
  test("PROFILE-E2E-01 [Flujo completo] un usuario nuevo se registra, verifica su correo, calcula sus calorías y llega a su día", async ({
    page,
  }) => {
    const account = newAccount();
    const { basics, goalKcal } = EXPECTED;

    await test.step("crea la cuenta desde la landing", async () => {
      await page.goto("/");
      await page.getByRole("link", { name: "Crear cuenta gratis" }).click();
      await expect(page).toHaveURL(/\/signup$/);

      await page.getByLabel("Nombre").fill(account.name);
      await page.getByLabel("Correo").fill(account.email);
      await page.getByLabel("Contraseña").fill(account.password);
      await page.getByRole("button", { name: "Crear cuenta" }).click();

      await expect(page.getByText(EXPECTED.messages.checkEmail)).toBeVisible();
      await expect(page.getByText(account.email)).toBeVisible();
    });

    await test.step("sin verificar el correo no se puede entrar", async () => {
      await page.goto("/login");
      await page.getByLabel("Correo").fill(account.email);
      await page.getByLabel("Contraseña").fill(account.password);
      await page.getByRole("button", { name: "Iniciar sesión" }).click();

      await expect(page.getByText(EXPECTED.messages.unverified)).toBeVisible();
    });

    await test.step("el enlace del correo activa la cuenta y abre la sesión", async () => {
      await page.goto(await verificationLink(account.email));
      await expect(page).toHaveURL(/\/profiles\/new$/);
    });

    await test.step("completa los datos básicos y ve su gasto estimado", async () => {
      await page.getByLabel("Nombre").fill(basics.name);
      await page.getByLabel("Sexo").selectOption({ label: basics.sex });
      await page.getByLabel("Edad (años)").fill(basics.age);
      await page.getByLabel("Altura (cm)").fill(basics.heightCm);
      await page.getByLabel("Peso (kg)").fill(basics.weightKg);
      await page.getByRole("button", { name: "Calcular mis calorías" }).click();

      await expect(page.getByRole("heading", { name: `¡Fantástico, ${basics.name}!` })).toBeVisible();
      // Cada dato en su propio bloque: el gasto y el objetivo muestran el mismo número y un getByText
      // suelto aceptaría uno por el otro.
      await expect(page.getByText("Gasto total estimado", { exact: true }).locator("..")).toContainText(`${goalKcal} kcal/día`);
      await expect(page.getByText("Objetivo por defecto", { exact: true }).locator("..")).toContainText(
        `Mantenimiento · ${goalKcal} kcal/día`
      );
    });

    await test.step("el día arranca con la misma meta que calculó el wizard", async () => {
      await page.getByRole("link", { name: "Empezar a cargar mis comidas" }).click();

      await expect(page).toHaveURL(/\/profiles\/[^/]+$/);
      await expect(page.getByText("Calorías restantes hoy")).toBeVisible();
      await expect(page.getByText(new RegExp(`Meta:\\s*${goalKcal}\\s*kcal`))).toBeVisible();
      await expect(page.getByText(/Consumido:\s*0\s*kcal/)).toBeVisible();
    });
  });

  test("PROFILE-E2E-02 [Validación] el wizard no avanza con datos básicos incompletos", async ({ page }) => {
    const account = newAccount();
    const { basics } = EXPECTED;
    await page.goto("/signup");
    await page.getByLabel("Nombre").fill(account.name);
    await page.getByLabel("Correo").fill(account.email);
    await page.getByLabel("Contraseña").fill(account.password);
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await page.goto(await verificationLink(account.email));

    const submit = page.getByRole("button", { name: "Calcular mis calorías" });
    await expect(submit).toBeDisabled();

    await page.getByLabel("Nombre").fill(basics.name);
    await page.getByLabel("Sexo").selectOption({ label: basics.sex });
    await page.getByLabel("Edad (años)").fill(basics.age);
    await expect(submit).toBeDisabled();
  });
});
