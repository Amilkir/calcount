import type { Page } from "@playwright/test";
import { waitForAuthLink } from "../api/helpers/auth-links";
import { createVerifiedAccount, newAccount, type Account } from "./support/accounts";
import { SERVER_LOG } from "./support/config";
import { expect, test } from "./support/fixtures";

const NEW_PASSWORD = "Nueva-Clave-98765";
const INVALID_LINK = "El enlace no es válido o ya venció.";

const resetLink = (email: string) => waitForAuthLink("reset", email, 15_000, SERVER_LOG);

async function requestReset(page: Page, email: string) {
  await page.goto("/forgot-password");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
}

async function login(page: Page, account: Pick<Account, "email"> & { password: string }) {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(account.email);
  await page.getByLabel("Contraseña").fill(account.password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

test.describe("recuperar contraseña", () => {
  test("pedir el enlace, cambiar la contraseña y entrar con la nueva", async ({ page }) => {
    const account = await createVerifiedAccount();

    await page.goto("/login");
    await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await page.getByLabel("Correo").fill(account.email);
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByText(`Si existe una cuenta con ${account.email}`)).toBeVisible();

    await page.goto(await resetLink(account.email));
    await expect(page).toHaveURL(/\/reset-password\?token=/);
    await page.getByLabel("Nueva contraseña").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page).toHaveURL(/\/login$/);

    // La contraseña vieja ya no sirve; la nueva sí.
    await login(page, account);
    await expect(page.getByText("Correo o contraseña incorrectos.")).toBeVisible();
    await login(page, { email: account.email, password: NEW_PASSWORD });
    await expect(page).toHaveURL(/\/profiles\/new$/);
  });

  test("un correo que no existe recibe el mismo aviso (no revela qué cuentas hay)", async ({ page }) => {
    await requestReset(page, newAccount().email);
    await expect(page.getByText(/Si existe una cuenta con .+, te enviamos un enlace/)).toBeVisible();
  });

  test("el enlace sirve una sola vez", async ({ page }) => {
    const account = await createVerifiedAccount();
    await requestReset(page, account.email);
    const link = await resetLink(account.email);

    await page.goto(link);
    await page.getByLabel("Nueva contraseña").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.goto(link);
    await expect(page.getByText(INVALID_LINK)).toBeVisible();
    await page.getByRole("link", { name: "Solicitar uno nuevo" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
  });

  test("una contraseña de menos de 8 caracteres no se envía y el enlace sigue sirviendo", async ({ page }) => {
    const account = await createVerifiedAccount();
    await requestReset(page, account.email);
    await page.goto(await resetLink(account.email));

    const password = page.getByLabel("Nueva contraseña");
    await password.fill("corta");
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page).toHaveURL(/\/reset-password\?token=/);
    // Lo frena el navegador antes de llamar al servidor.
    expect(await password.evaluate((el) => (el as HTMLInputElement).validationMessage)).not.toBe("");
    await expect(page.getByText("La contraseña debe tener al menos 8 caracteres.")).toHaveCount(0);

    await page.getByLabel("Nueva contraseña").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("sin token o con un token inventado, la página avisa que el enlace no sirve", async ({ page }) => {
    await page.goto("/reset-password");
    await expect(page.getByText(INVALID_LINK)).toBeVisible();

    await page.goto("/reset-password?token=inventado");
    await page.getByLabel("Nueva contraseña").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page.getByText("El enlace no es válido o ya venció. Solicita uno nuevo.")).toBeVisible();
    await expect(page).toHaveURL(/\/reset-password/);
  });

  test("el correo es obligatorio para pedir el enlace", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.getByRole("button", { name: "Enviar enlace" }).click();

    expect(await page.getByLabel("Correo").evaluate((el) => (el as HTMLInputElement).validationMessage)).not.toBe("");
    await expect(page.getByText(/Si existe una cuenta/)).toHaveCount(0);
  });

  test("un enlace con error no muestra el formulario aunque traiga token", async ({ page }) => {
    await page.goto("/reset-password?token=abc&error=INVALID_TOKEN");
    await expect(page.getByText(INVALID_LINK)).toBeVisible();
    await expect(page.getByLabel("Nueva contraseña")).toHaveCount(0);
  });

  test("Volver a iniciar sesión lleva al login", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.getByRole("link", { name: "Volver a iniciar sesión" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });
});
