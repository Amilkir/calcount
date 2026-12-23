import type { Page } from "@playwright/test";
import { waitForAuthLink } from "../api/helpers/auth-links";
import { createVerifiedAccount, newAccount, type Account } from "./support/accounts";
import { SERVER_LOG } from "./support/config";
import { expect, test } from "./support/fixtures";

const EXPECTED = {
  newPassword: "Nueva-Clave-98765",
  shortPassword: "corta",
  forgedToken: "inventado",
  messages: {
    invalidLink: "El enlace no es válido o ya venció.",
    invalidLinkWithHint: "El enlace no es válido o ya venció. Solicita uno nuevo.",
    badCredentials: "Correo o contraseña incorrectos.",
    shortPassword: "La contraseña debe tener al menos 8 caracteres.",
    // No revela si la cuenta existe: el mismo aviso para cualquier correo.
    resetSent: (email: string) => `Si existe una cuenta con ${email}`,
    resetSentAny: /Si existe una cuenta con .+, te enviamos un enlace/,
    resetSentPrefix: /Si existe una cuenta/,
  },
  urls: {
    login: /\/login$/,
    forgot: /\/forgot-password$/,
    reset: /\/reset-password\?token=/,
    resetAny: /\/reset-password/,
    newProfile: /\/profiles\/new$/,
  },
};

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

test.describe("AUTH · recuperar contraseña", () => {
  test("AUTH-E2E-09 [Flujo completo] pedir el enlace, cambiar la contraseña y entrar con la nueva", async ({ page }) => {
    const account = await createVerifiedAccount();

    await page.goto("/login");
    await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await expect(page).toHaveURL(EXPECTED.urls.forgot);
    await page.getByLabel("Correo").fill(account.email);
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByText(EXPECTED.messages.resetSent(account.email))).toBeVisible();

    await page.goto(await resetLink(account.email));
    await expect(page).toHaveURL(EXPECTED.urls.reset);
    await page.getByLabel("Nueva contraseña").fill(EXPECTED.newPassword);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page).toHaveURL(EXPECTED.urls.login);

    // La contraseña vieja ya no sirve; la nueva sí.
    await login(page, account);
    await expect(page.getByText(EXPECTED.messages.badCredentials)).toBeVisible();
    await login(page, { email: account.email, password: EXPECTED.newPassword });
    await expect(page).toHaveURL(EXPECTED.urls.newProfile);
  });

  test("AUTH-E2E-10 [Seguridad] un correo que no existe recibe el mismo aviso (no revela qué cuentas hay)", async ({ page }) => {
    await requestReset(page, newAccount().email);
    await expect(page.getByText(EXPECTED.messages.resetSentAny)).toBeVisible();
  });

  test("AUTH-E2E-11 [Regla de negocio] el enlace sirve una sola vez", async ({ page }) => {
    const account = await createVerifiedAccount();
    await requestReset(page, account.email);
    const link = await resetLink(account.email);

    await page.goto(link);
    await page.getByLabel("Nueva contraseña").fill(EXPECTED.newPassword);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page).toHaveURL(EXPECTED.urls.login);

    await page.goto(link);
    await expect(page.getByText(EXPECTED.messages.invalidLink)).toBeVisible();
    await page.getByRole("link", { name: "Solicitar uno nuevo" }).click();
    await expect(page).toHaveURL(EXPECTED.urls.forgot);
  });

  test("AUTH-E2E-12 [Validación] una contraseña de menos de 8 caracteres no se envía y el enlace sigue sirviendo", async ({ page }) => {
    const account = await createVerifiedAccount();
    await requestReset(page, account.email);
    await page.goto(await resetLink(account.email));

    const password = page.getByLabel("Nueva contraseña");
    await password.fill(EXPECTED.shortPassword);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page).toHaveURL(EXPECTED.urls.reset);
    // Lo frena el navegador antes de llamar al servidor.
    expect(await password.evaluate((el) => (el as HTMLInputElement).validationMessage)).not.toBe("");
    await expect(page.getByText(EXPECTED.messages.shortPassword)).toHaveCount(0);

    await page.getByLabel("Nueva contraseña").fill(EXPECTED.newPassword);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page).toHaveURL(EXPECTED.urls.login);
  });

  test("AUTH-E2E-13 [Validación] sin token o con un token inventado, la página avisa que el enlace no sirve", async ({ page }) => {
    await page.goto("/reset-password");
    await expect(page.getByText(EXPECTED.messages.invalidLink)).toBeVisible();

    await page.goto(`/reset-password?token=${EXPECTED.forgedToken}`);
    await page.getByLabel("Nueva contraseña").fill(EXPECTED.newPassword);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page.getByText(EXPECTED.messages.invalidLinkWithHint)).toBeVisible();
    await expect(page).toHaveURL(EXPECTED.urls.resetAny);
  });

  test("AUTH-E2E-14 [Validación] el correo es obligatorio para pedir el enlace", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.getByRole("button", { name: "Enviar enlace" }).click();

    expect(await page.getByLabel("Correo").evaluate((el) => (el as HTMLInputElement).validationMessage)).not.toBe("");
    await expect(page.getByText(EXPECTED.messages.resetSentPrefix)).toHaveCount(0);
  });

  test("AUTH-E2E-15 [Interfaz] un enlace con error no muestra el formulario aunque traiga token", async ({ page }) => {
    await page.goto("/reset-password?token=abc&error=INVALID_TOKEN");
    await expect(page.getByText(EXPECTED.messages.invalidLink)).toBeVisible();
    await expect(page.getByLabel("Nueva contraseña")).toHaveCount(0);
  });

  test("AUTH-E2E-16 [Interfaz] Volver a iniciar sesión lleva al login", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.getByRole("link", { name: "Volver a iniciar sesión" }).click();
    await expect(page).toHaveURL(EXPECTED.urls.login);
  });
});
