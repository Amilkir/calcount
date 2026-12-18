import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { BASE_URL } from "./helpers/config";
import { ApiClient, anonymousWithOwnIp, cookieFrom, uniqueIp } from "./helpers/client";
import { tokenFromLink, waitForAuthLink } from "./helpers/auth-links";

type AuthError = { code: string; message: string };
type SignUpResponse = { user: { id: string; email: string; emailVerified: boolean } };
type SessionResponse = { user: { email: string }; session: { id: string } } | null;

const PASSWORD = "Clave-Segura-12345";

const newAccount = () => ({
  email: `flujo.${randomUUID().slice(0, 8)}@example.test`,
  password: PASSWORD,
  name: "Usuario de flujo",
});

type Account = ReturnType<typeof newAccount>;

const signUp = (client: ApiClient, account: Partial<Account>) =>
  client.post<SignUpResponse & AuthError>("/api/auth/sign-up/email", account);

const signIn = (client: ApiClient, email: string, password: string) =>
  client.post<AuthError>("/api/auth/sign-in/email", { email, password });

/** Sigue el enlace de verificación sin seguir la redirección, para ver su respuesta. */
async function followVerificationLink(email: string, ip: string) {
  const link = await waitForAuthLink("verification", email);
  return fetch(link, { redirect: "manual", headers: { "cf-connecting-ip": ip } });
}

/** Cuenta registrada, verificada y con sesión iniciada. */
async function verifiedAccount() {
  const ip = uniqueIp();
  const account = newAccount();
  const client = new ApiClient(null, { "cf-connecting-ip": ip });
  expect((await signUp(client, account)).status).toBe(200);
  expect((await followVerificationLink(account.email, ip)).status).toBeLessThan(400);
  return { account, ip };
}

const sessionClient = async (account: Account, ip: string) => {
  const res = await signIn(new ApiClient(null, { "cf-connecting-ip": ip }), account.email, account.password);
  expect(res.status).toBe(200);
  return new ApiClient(cookieFrom(res), { "cf-connecting-ip": ip });
};

describe("autenticación: registro", () => {
  it("crea la cuenta sin verificar", async () => {
    const account = newAccount();
    const res = await signUp(anonymousWithOwnIp(), account);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: account.email, emailVerified: false });
  });

  it("un correo ya registrado responde igual (200) y no revela que existe", async () => {
    const account = newAccount();
    const client = anonymousWithOwnIp();
    const first = await signUp(client, account);
    const again = await signUp(client, { ...account, password: "Otra-Clave-12345" });

    expect(again.status).toBe(200);
    expect(again.body.user.emailVerified).toBe(false);
    expect(again.body.user.id).not.toBe(first.body.user.id);
  });

  it.each([
    ["correo sin formato", { email: "no-es-correo" }, "VALIDATION_ERROR"],
    ["contraseña de 7 caracteres", { password: "1234567" }, "PASSWORD_TOO_SHORT"],
    ["sin nombre", { name: undefined }, undefined],
    ["sin contraseña", { password: undefined }, undefined],
    ["sin correo", { email: undefined }, undefined],
  ])("rechaza: %s", async (_caso, override, code) => {
    const account = { ...newAccount(), ...override };
    const res = await signUp(anonymousWithOwnIp(), account);

    expect(res.status).toBe(400);
    if (code) expect(res.body.code).toBe(code);
  });

  it("acepta una contraseña de exactamente 8 caracteres", async () => {
    const res = await signUp(anonymousWithOwnIp(), { ...newAccount(), password: "12345678" });

    expect(res.status).toBe(200);
  });

  it("una cuenta rechazada no queda creada", async () => {
    const account = newAccount();
    await signUp(anonymousWithOwnIp(), { ...account, password: "corta" });
    const login = await signIn(anonymousWithOwnIp(), account.email, "corta");

    expect(login.status).toBe(401);
  });
});

describe("autenticación: inicio de sesión", () => {
  it("una cuenta sin verificar recibe 403 EMAIL_NOT_VERIFIED", async () => {
    const account = newAccount();
    await signUp(anonymousWithOwnIp(), account);
    const res = await signIn(anonymousWithOwnIp(), account.email, account.password);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("contraseña incorrecta y correo inexistente dan la misma respuesta 401", async () => {
    const { account, ip } = await verifiedAccount();
    const wrongPassword = await signIn(new ApiClient(null, { "cf-connecting-ip": ip }), account.email, "incorrecta-123");
    const unknownEmail = await signIn(anonymousWithOwnIp(), `nadie.${randomUUID()}@example.test`, "incorrecta-123");

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.code).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it("la contraseña distingue mayúsculas de minúsculas", async () => {
    const { account, ip } = await verifiedAccount();
    const res = await signIn(new ApiClient(null, { "cf-connecting-ip": ip }), account.email, account.password.toUpperCase());

    expect(res.status).toBe(401);
  });

  it.each([
    ["sin cuerpo", undefined],
    ["sin contraseña", { email: "a@example.test" }],
    ["correo sin formato", { email: "x", password: "12345678" }],
  ])("rechaza con 400: %s", async (_caso, body) => {
    const res = await anonymousWithOwnIp().post<AuthError>("/api/auth/sign-in/email", body);

    expect(res.status).toBe(400);
  });
});

describe("autenticación: verificación del correo y sesión", () => {
  it("el enlace de verificación redirige y deja la cuenta lista para iniciar sesión", async () => {
    const ip = uniqueIp();
    const account = newAccount();
    const client = new ApiClient(null, { "cf-connecting-ip": ip });
    await signUp(client, account);

    const verify = await followVerificationLink(account.email, ip);
    expect(verify.status).toBeGreaterThanOrEqual(300);
    expect(verify.status).toBeLessThan(400);
    expect(verify.headers.get("location")).toBeTruthy();

    const login = await signIn(client, account.email, account.password);
    expect(login.status).toBe(200);
    expect(cookieFrom(login)).not.toBe("");
  });

  it("un token de verificación inválido no verifica nada", async () => {
    const res = await fetch(`${BASE_URL}/api/auth/verify-email?token=falso&callbackURL=%2F`, {
      redirect: "manual",
      headers: { "cf-connecting-ip": uniqueIp() },
    });
    const location = res.headers.get("location") ?? "";

    expect(res.status === 400 || location.toLowerCase().includes("error")).toBe(true);
  });

  it("get-session devuelve la sesión con cookie y null sin ella", async () => {
    const { account, ip } = await verifiedAccount();
    const client = await sessionClient(account, ip);

    const withCookie = await client.get<SessionResponse>("/api/auth/get-session");
    const without = await anonymousWithOwnIp().get<SessionResponse>("/api/auth/get-session");

    expect(withCookie.status).toBe(200);
    expect(withCookie.body?.user.email).toBe(account.email);
    expect(without.status).toBe(200);
    expect(without.body).toBeNull();
  });

  it("la sesión da acceso a la API y deja de darlo después de cerrar sesión", async () => {
    const { account, ip } = await verifiedAccount();
    const cookie = (await sessionClient(account, ip)) as ApiClient;

    expect((await cookie.get("/api/profiles")).status).toBe(200);
    const out = await cookie.post<{ success: boolean }>("/api/auth/sign-out");
    expect(out.status).toBe(200);

    expect((await cookie.get("/api/profiles")).status).toBe(401);
    expect((await cookie.get<SessionResponse>("/api/auth/get-session")).body).toBeNull();
  });

  it("cerrar sesión sin sesión responde 200", async () => {
    const res = await anonymousWithOwnIp().post<{ success: boolean }>("/api/auth/sign-out");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
  });
});

describe("autenticación: recuperación de contraseña", () => {
  const requestReset = (client: ApiClient, email: string) =>
    client.post<{ status: boolean; message: string }>("/api/auth/request-password-reset", {
      email,
      redirectTo: "/reset-password",
    });

  const resetPassword = (client: ApiClient, token: string, newPassword: string) =>
    client.post<AuthError & { status: boolean }>("/api/auth/reset-password", { token, newPassword });

  it("la solicitud responde igual para un correo existente y uno inexistente", async () => {
    const { account, ip } = await verifiedAccount();
    const known = await requestReset(new ApiClient(null, { "cf-connecting-ip": ip }), account.email);
    const unknown = await requestReset(anonymousWithOwnIp(), `nadie.${randomUUID()}@example.test`);

    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
  });

  it("con el enlace se cambia la contraseña: la anterior deja de servir y la nueva sirve", async () => {
    const { account, ip } = await verifiedAccount();
    const client = new ApiClient(null, { "cf-connecting-ip": ip });
    await requestReset(client, account.email);
    const token = tokenFromLink(await waitForAuthLink("reset", account.email));

    const reset = await resetPassword(client, token, "Nueva-Clave-98765");
    expect(reset.status).toBe(200);
    expect(reset.body.status).toBe(true);

    expect((await signIn(anonymousWithOwnIp(), account.email, account.password)).status).toBe(401);
    expect((await signIn(anonymousWithOwnIp(), account.email, "Nueva-Clave-98765")).status).toBe(200);
  });

  it("el mismo enlace no se puede usar dos veces", async () => {
    const { account, ip } = await verifiedAccount();
    const client = new ApiClient(null, { "cf-connecting-ip": ip });
    await requestReset(client, account.email);
    const token = tokenFromLink(await waitForAuthLink("reset", account.email));
    await resetPassword(client, token, "Nueva-Clave-98765");

    const again = await resetPassword(client, token, "Otra-Clave-98765");

    expect(again.status).toBe(400);
    expect((await signIn(anonymousWithOwnIp(), account.email, "Otra-Clave-98765")).status).toBe(401);
  });

  it("un token inventado responde 400 INVALID_TOKEN", async () => {
    const res = await resetPassword(anonymousWithOwnIp(), "token-inventado", "Nueva-Clave-98765");

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_TOKEN");
  });

  it("una contraseña nueva demasiado corta se rechaza y la anterior sigue valiendo", async () => {
    const { account, ip } = await verifiedAccount();
    const client = new ApiClient(null, { "cf-connecting-ip": ip });
    await requestReset(client, account.email);
    const token = tokenFromLink(await waitForAuthLink("reset", account.email));

    const res = await resetPassword(client, token, "corta");

    expect(res.status).toBe(400);
    expect((await signIn(anonymousWithOwnIp(), account.email, account.password)).status).toBe(200);
  });
});

describe("autenticación: límite de intentos", () => {
  it("tras 3 intentos de inicio de sesión desde la misma IP, el cuarto recibe 429", async () => {
    const client = anonymousWithOwnIp();
    const email = `limite.${randomUUID().slice(0, 8)}@example.test`;
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await signIn(client, email, "incorrecta-123")).status);

    expect(statuses).toEqual([401, 401, 401, 429]);
  });

  it("el límite es por IP: otra IP no queda bloqueada", async () => {
    const blocked = anonymousWithOwnIp();
    for (let i = 0; i < 4; i++) await signIn(blocked, "x@example.test", "incorrecta-123");

    const other = await signIn(anonymousWithOwnIp(), "x@example.test", "incorrecta-123");

    expect(other.status).toBe(401);
  });

  it("el registro también está limitado a 3 intentos por IP", async () => {
    const client = anonymousWithOwnIp();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await signUp(client, newAccount())).status);

    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});
