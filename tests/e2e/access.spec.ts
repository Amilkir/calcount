import { createVerifiedAccount, newAccount, signUpByApi, type Account } from "./support/accounts";
import { expect, test } from "./support/fixtures";

const EXPECTED = {
  // Rutas que exigen sesión y a las que un visitante sin sesión no entra.
  protectedPaths: ["/foods", "/stats", "/profile", "/profiles/new"],
  // Páginas de acceso que, con sesión abierta, mandan a la app.
  guestOnlyPaths: ["/login", "/signup"],
  wrongPassword: "incorrecta-123",
  messages: {
    badCredentials: "Correo o contraseña incorrectos.",
    unverified: "Confirma tu correo para iniciar sesión.",
  },
  texts: {
    createAccount: "Crear cuenta gratis",
    loginHeading: "Iniciar sesión",
  },
  urls: { login: /\/login$/, newProfile: /\/profiles\/new$/ },
};

const login = async (page: import("@playwright/test").Page, account: Pick<Account, "email" | "password">) => {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(account.email);
  await page.getByLabel("Contraseña").fill(account.password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
};

test.describe("AUTH · sin sesión", () => {
  test("AUTH-E2E-01 [Interfaz] la landing ofrece crear cuenta o iniciar sesión", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("link", { name: EXPECTED.texts.createAccount })).toBeVisible();
    await page.getByRole("link", { name: /Ya tengo cuenta/ }).click();
    await expect(page).toHaveURL(EXPECTED.urls.login);
  });

  for (const path of EXPECTED.protectedPaths) {
    test(`AUTH-E2E-02 [Autorización] ${path} sin sesión redirige al login`, async ({ page }) => {
      await page.goto(path);

      await expect(page).toHaveURL(EXPECTED.urls.login);
      await expect(page.getByRole("heading", { name: EXPECTED.texts.loginHeading })).toBeVisible();
    });
  }
});

test.describe("AUTH · inicio de sesión", () => {
  test("AUTH-E2E-03 [Validación] una contraseña incorrecta muestra el error y no entra", async ({ page }) => {
    const account = await createVerifiedAccount();
    await login(page, { email: account.email, password: EXPECTED.wrongPassword });

    await expect(page.getByText(EXPECTED.messages.badCredentials)).toBeVisible();
    await expect(page).toHaveURL(EXPECTED.urls.login);
  });

  test("AUTH-E2E-04 [Seguridad] un correo inexistente da el mismo mensaje que una contraseña incorrecta", async ({ page }) => {
    await login(page, { email: newAccount().email, password: EXPECTED.wrongPassword });

    await expect(page.getByText(EXPECTED.messages.badCredentials)).toBeVisible();
  });

  test("AUTH-E2E-05 [Regla de negocio] una cuenta sin verificar no entra", async ({ page }) => {
    const account = newAccount();
    await signUpByApi(account);
    await login(page, account);

    await expect(page.getByText(EXPECTED.messages.unverified)).toBeVisible();
    await expect(page).toHaveURL(EXPECTED.urls.login);
  });

  test("AUTH-E2E-06 [Contrato] una cuenta verificada sin perfil entra y va a crear su perfil", async ({ page }) => {
    const account = await createVerifiedAccount();
    await login(page, account);

    await expect(page).toHaveURL(EXPECTED.urls.newProfile);
  });
});

test.describe("AUTH · con sesión", () => {
  test("AUTH-E2E-07 [Autorización] estando dentro, /login y /signup mandan a la app", async ({ page }) => {
    const account = await createVerifiedAccount();
    await login(page, account);
    await expect(page).toHaveURL(EXPECTED.urls.newProfile);

    for (const path of EXPECTED.guestOnlyPaths) {
      await page.goto(path);
      await expect(page).toHaveURL(EXPECTED.urls.newProfile);
    }
  });

  test("AUTH-E2E-08 [Efecto lateral] cerrar sesión devuelve a la landing y vuelve a proteger las páginas", async ({ page }) => {
    const account = await createVerifiedAccount();
    await login(page, account);
    await expect(page).toHaveURL(EXPECTED.urls.newProfile);

    await page.getByRole("button", { name: new RegExp(account.name.charAt(0), "i") }).first().click();
    await page.getByRole("menuitem", { name: /Cerrar sesión/ }).click();

    await expect(page.getByRole("link", { name: EXPECTED.texts.createAccount })).toBeVisible();
    await page.goto("/foods");
    await expect(page).toHaveURL(EXPECTED.urls.login);
  });
});
