import { createVerifiedAccount, newAccount, signUpByApi, type Account } from "./support/accounts";
import { expect, test } from "./support/fixtures";

const login = async (page: import("@playwright/test").Page, account: Pick<Account, "email" | "password">) => {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(account.email);
  await page.getByLabel("Contraseña").fill(account.password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
};

test.describe("sin sesión", () => {
  test("la landing ofrece crear cuenta o iniciar sesión", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("link", { name: "Crear cuenta gratis" })).toBeVisible();
    await page.getByRole("link", { name: /Ya tengo cuenta/ }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  for (const path of ["/foods", "/stats", "/profile", "/profiles/new"]) {
    test(`${path} redirige al login`, async ({ page }) => {
      await page.goto(path);

      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible();
    });
  }
});

test.describe("inicio de sesión", () => {
  test("una contraseña incorrecta muestra el error y no entra", async ({ page }) => {
    const account = await createVerifiedAccount();
    await login(page, { email: account.email, password: "incorrecta-123" });

    await expect(page.getByText("Correo o contraseña incorrectos.")).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("un correo inexistente da el mismo mensaje que una contraseña incorrecta", async ({ page }) => {
    await login(page, { email: newAccount().email, password: "incorrecta-123" });

    await expect(page.getByText("Correo o contraseña incorrectos.")).toBeVisible();
  });

  test("una cuenta sin verificar no entra", async ({ page }) => {
    const account = newAccount();
    await signUpByApi(account);
    await login(page, account);

    await expect(page.getByText("Confirma tu correo para iniciar sesión.")).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("una cuenta verificada sin perfil entra y va a crear su perfil", async ({ page }) => {
    const account = await createVerifiedAccount();
    await login(page, account);

    await expect(page).toHaveURL(/\/profiles\/new$/);
  });
});

test.describe("con sesión", () => {
  test("estando dentro, /login y /signup mandan a la app", async ({ page }) => {
    const account = await createVerifiedAccount();
    await login(page, account);
    await expect(page).toHaveURL(/\/profiles\/new$/);

    for (const path of ["/login", "/signup"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/profiles\/new$/);
    }
  });

  test("cerrar sesión devuelve a la landing y vuelve a proteger las páginas", async ({ page }) => {
    const account = await createVerifiedAccount();
    await login(page, account);
    await expect(page).toHaveURL(/\/profiles\/new$/);

    await page.getByRole("button", { name: new RegExp(account.name.charAt(0), "i") }).first().click();
    await page.getByRole("menuitem", { name: /Cerrar sesión/ }).click();

    await expect(page.getByRole("link", { name: "Crear cuenta gratis" })).toBeVisible();
    await page.goto("/foods");
    await expect(page).toHaveURL(/\/login$/);
  });
});
