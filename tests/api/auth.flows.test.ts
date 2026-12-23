import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { BASE_URL } from "./helpers/config";
import { ApiClient, anonymousWithOwnIp, cookieFrom, uniqueIp } from "./helpers/client";
import { tokenFromLink, waitForAuthLink } from "./helpers/auth-links";

type AuthError = { code: string; message: string };
type SignUpResponse = { user: { id: string; email: string; emailVerified: boolean } };
type SessionResponse = { user: { email: string }; session: { id: string } } | null;

const EXPECTED = {
  password: "Clave-Segura-12345",
  otherPassword: "Otra-Clave-12345",
  newPassword: "Nueva-Clave-98765",
  anotherNewPassword: "Otra-Clave-98765",
  wrongPassword: "incorrecta-123",
  tooShortPassword: "corta",
  sevenCharsPassword: "1234567",
  eightCharsPassword: "12345678",
  forgedToken: "token-inventado",
  invalidVerificationToken: "falso",
  accountName: "Usuario de flujo",
  codes: {
    validation: "VALIDATION_ERROR",
    passwordTooShort: "PASSWORD_TOO_SHORT",
    emailNotVerified: "EMAIL_NOT_VERIFIED",
    invalidCredentials: "INVALID_EMAIL_OR_PASSWORD",
    invalidToken: "INVALID_TOKEN",
  },
  status: { ok: 200, badRequest: 400, unauthorized: 401, forbidden: 403, tooManyRequests: 429 },
  // Límite de better-auth: 3 intentos por IP; el cuarto recibe 429.
  rateLimit: { attempts: 3 },
};

const { status, codes } = EXPECTED;

const newAccount = () => ({
  email: `flujo.${randomUUID().slice(0, 8)}@example.test`,
  password: EXPECTED.password,
  name: EXPECTED.accountName,
});

type Account = ReturnType<typeof newAccount>;

const signUp = (client: ApiClient, account: Partial<Account>) =>
  client.post<SignUpResponse & AuthError>("/api/auth/sign-up/email", account);

const signIn = (client: ApiClient, email: string, password: string) =>
  client.post<AuthError>("/api/auth/sign-in/email", { email, password });

const withIp = (ip: string) => new ApiClient(null, { "cf-connecting-ip": ip });

/** Sigue el enlace de verificación sin seguir la redirección, para ver su respuesta. */
async function followVerificationLink(email: string, ip: string) {
  const link = await waitForAuthLink("verification", email);
  return fetch(link, { redirect: "manual", headers: { "cf-connecting-ip": ip } });
}

/** Cuenta registrada, verificada y con sesión iniciada. */
async function verifiedAccount() {
  const ip = uniqueIp();
  const account = newAccount();
  expect((await signUp(withIp(ip), account)).status).toBe(status.ok);
  expect((await followVerificationLink(account.email, ip)).status).toBeLessThan(400);
  return { account, ip };
}

const sessionClient = async (account: Account, ip: string) => {
  const res = await signIn(withIp(ip), account.email, account.password);
  expect(res.status).toBe(status.ok);
  return new ApiClient(cookieFrom(res), { "cf-connecting-ip": ip });
};

describe("AUTH · registro", () => {
  it("AUTH-03 [Contrato] crea la cuenta sin verificar", async () => {
    const account = newAccount();
    const res = await signUp(anonymousWithOwnIp(), account);

    expect(res.status).toBe(status.ok);
    expect(res.body.user).toMatchObject({ email: account.email, emailVerified: false });
  });

  it("AUTH-04 [Seguridad] un correo ya registrado responde igual (200) y no revela que existe", async () => {
    const account = newAccount();
    const client = anonymousWithOwnIp();
    const first = await signUp(client, account);
    const again = await signUp(client, { ...account, password: EXPECTED.otherPassword });

    expect(again.status).toBe(status.ok);
    expect(again.body.user.emailVerified).toBe(false);
    expect(again.body.user.id).not.toBe(first.body.user.id);
  });

  it.each([
    ["correo sin formato", { email: "no-es-correo" }, codes.validation],
    ["contraseña de 7 caracteres", { password: EXPECTED.sevenCharsPassword }, codes.passwordTooShort],
    ["sin nombre", { name: undefined }, undefined],
    ["sin contraseña", { password: undefined }, undefined],
    ["sin correo", { email: undefined }, undefined],
  ])("AUTH-05 [Validación] rechaza el registro: %s", async (_caso, override, code) => {
    const account = { ...newAccount(), ...override };
    const res = await signUp(anonymousWithOwnIp(), account);

    expect(res.status).toBe(status.badRequest);
    if (code) expect(res.body.code).toBe(code);
  });

  it("AUTH-06 [Borde] acepta una contraseña de exactamente 8 caracteres", async () => {
    const res = await signUp(anonymousWithOwnIp(), { ...newAccount(), password: EXPECTED.eightCharsPassword });

    expect(res.status).toBe(status.ok);
  });

  it("AUTH-07 [Efecto lateral] una cuenta rechazada no queda creada", async () => {
    const account = newAccount();
    await signUp(anonymousWithOwnIp(), { ...account, password: EXPECTED.tooShortPassword });
    const login = await signIn(anonymousWithOwnIp(), account.email, EXPECTED.tooShortPassword);

    expect(login.status).toBe(status.unauthorized);
  });
});

describe("AUTH · inicio de sesión", () => {
  it("AUTH-08 [Regla de negocio] una cuenta sin verificar recibe 403 EMAIL_NOT_VERIFIED", async () => {
    const account = newAccount();
    await signUp(anonymousWithOwnIp(), account);
    const res = await signIn(anonymousWithOwnIp(), account.email, account.password);

    expect(res.status).toBe(status.forbidden);
    expect(res.body.code).toBe(codes.emailNotVerified);
  });

  it("AUTH-09 [Seguridad] contraseña incorrecta y correo inexistente dan la misma respuesta 401", async () => {
    const { account, ip } = await verifiedAccount();
    const wrongPassword = await signIn(withIp(ip), account.email, EXPECTED.wrongPassword);
    const unknownEmail = await signIn(anonymousWithOwnIp(), `nadie.${randomUUID()}@example.test`, EXPECTED.wrongPassword);

    expect(wrongPassword.status).toBe(status.unauthorized);
    expect(unknownEmail.status).toBe(status.unauthorized);
    expect(wrongPassword.body.code).toBe(codes.invalidCredentials);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it("AUTH-10 [Regla de negocio] la contraseña distingue mayúsculas de minúsculas", async () => {
    const { account, ip } = await verifiedAccount();
    const res = await signIn(withIp(ip), account.email, account.password.toUpperCase());

    expect(res.status).toBe(status.unauthorized);
  });

  it.each([
    ["sin cuerpo", undefined],
    ["sin contraseña", { email: "a@example.test" }],
    ["correo sin formato", { email: "x", password: EXPECTED.eightCharsPassword }],
  ])("AUTH-11 [Validación] el login rechaza con 400: %s", async (_caso, body) => {
    const res = await anonymousWithOwnIp().post<AuthError>("/api/auth/sign-in/email", body);

    expect(res.status).toBe(status.badRequest);
  });
});

describe("AUTH · verificación del correo y sesión", () => {
  it("AUTH-12 [Contrato] el enlace de verificación redirige y deja la cuenta lista para iniciar sesión", async () => {
    const ip = uniqueIp();
    const account = newAccount();
    const client = withIp(ip);
    await signUp(client, account);

    const verify = await followVerificationLink(account.email, ip);
    expect(verify.status).toBeGreaterThanOrEqual(300);
    expect(verify.status).toBeLessThan(400);
    expect(verify.headers.get("location")).toBeTruthy();

    const login = await signIn(client, account.email, account.password);
    expect(login.status).toBe(status.ok);
    expect(cookieFrom(login)).not.toBe("");
  });

  it("AUTH-13 [Seguridad] un token de verificación inválido no verifica nada", async () => {
    const res = await fetch(
      `${BASE_URL}/api/auth/verify-email?token=${EXPECTED.invalidVerificationToken}&callbackURL=%2F`,
      { redirect: "manual", headers: { "cf-connecting-ip": uniqueIp() } }
    );
    const location = res.headers.get("location") ?? "";

    expect(res.status === status.badRequest || location.toLowerCase().includes("error")).toBe(true);
  });

  it("AUTH-14 [Contrato] get-session devuelve la sesión con cookie y null sin ella", async () => {
    const { account, ip } = await verifiedAccount();
    const client = await sessionClient(account, ip);

    const withCookie = await client.get<SessionResponse>("/api/auth/get-session");
    const without = await anonymousWithOwnIp().get<SessionResponse>("/api/auth/get-session");

    expect(withCookie.status).toBe(status.ok);
    expect(withCookie.body?.user.email).toBe(account.email);
    expect(without.status).toBe(status.ok);
    expect(without.body).toBeNull();
  });

  it("AUTH-15 [Efecto lateral] la sesión da acceso a la API y deja de darlo después de cerrar sesión", async () => {
    const { account, ip } = await verifiedAccount();
    const cookie = await sessionClient(account, ip);

    expect((await cookie.get("/api/profiles")).status).toBe(status.ok);
    const out = await cookie.post<{ success: boolean }>("/api/auth/sign-out");
    expect(out.status).toBe(status.ok);

    expect((await cookie.get("/api/profiles")).status).toBe(status.unauthorized);
    expect((await cookie.get<SessionResponse>("/api/auth/get-session")).body).toBeNull();
  });

  it("AUTH-16 [Contrato] cerrar sesión sin sesión responde 200", async () => {
    const res = await anonymousWithOwnIp().post<{ success: boolean }>("/api/auth/sign-out");

    expect(res.status).toBe(status.ok);
    expect(res.body).toEqual({ success: true });
  });
});

describe("AUTH · recuperación de contraseña", () => {
  const requestReset = (client: ApiClient, email: string) =>
    client.post<{ status: boolean; message: string }>("/api/auth/request-password-reset", {
      email,
      redirectTo: "/reset-password",
    });

  const resetPassword = (client: ApiClient, token: string, newPassword: string) =>
    client.post<AuthError & { status: boolean }>("/api/auth/reset-password", { token, newPassword });

  /** Pide el enlace de recuperación y devuelve su token (leído del log del servidor). */
  async function resetToken(client: ApiClient, email: string) {
    await requestReset(client, email);
    return tokenFromLink(await waitForAuthLink("reset", email));
  }

  it("AUTH-17 [Seguridad] la solicitud responde igual para un correo existente y uno inexistente", async () => {
    const { account, ip } = await verifiedAccount();
    const known = await requestReset(withIp(ip), account.email);
    const unknown = await requestReset(anonymousWithOwnIp(), `nadie.${randomUUID()}@example.test`);

    expect(known.status).toBe(status.ok);
    expect(unknown.status).toBe(status.ok);
    expect(known.body).toEqual(unknown.body);
  });

  it("AUTH-18 [Efecto lateral] con el enlace se cambia la contraseña: la anterior deja de servir y la nueva sirve", async () => {
    const { account, ip } = await verifiedAccount();
    const client = withIp(ip);
    const token = await resetToken(client, account.email);

    const reset = await resetPassword(client, token, EXPECTED.newPassword);
    expect(reset.status).toBe(status.ok);
    expect(reset.body.status).toBe(true);

    expect((await signIn(anonymousWithOwnIp(), account.email, account.password)).status).toBe(status.unauthorized);
    expect((await signIn(anonymousWithOwnIp(), account.email, EXPECTED.newPassword)).status).toBe(status.ok);
  });

  it("AUTH-19 [Seguridad] el mismo enlace no se puede usar dos veces", async () => {
    const { account, ip } = await verifiedAccount();
    const client = withIp(ip);
    const token = await resetToken(client, account.email);
    await resetPassword(client, token, EXPECTED.newPassword);

    const again = await resetPassword(client, token, EXPECTED.anotherNewPassword);

    expect(again.status).toBe(status.badRequest);
    expect((await signIn(anonymousWithOwnIp(), account.email, EXPECTED.anotherNewPassword)).status).toBe(status.unauthorized);
  });

  it("AUTH-20 [Validación] un token inventado responde 400 INVALID_TOKEN", async () => {
    const res = await resetPassword(anonymousWithOwnIp(), EXPECTED.forgedToken, EXPECTED.newPassword);

    expect(res.status).toBe(status.badRequest);
    expect(res.body.code).toBe(codes.invalidToken);
  });

  it("AUTH-21 [Validación] una contraseña nueva demasiado corta se rechaza y la anterior sigue valiendo", async () => {
    const { account, ip } = await verifiedAccount();
    const client = withIp(ip);
    const token = await resetToken(client, account.email);

    const res = await resetPassword(client, token, EXPECTED.tooShortPassword);

    expect(res.status).toBe(status.badRequest);
    expect((await signIn(anonymousWithOwnIp(), account.email, account.password)).status).toBe(status.ok);
  });
});

describe("AUTH · límite de intentos", () => {
  const { attempts } = EXPECTED.rateLimit;

  it("AUTH-22 [Regla de negocio] tras 3 intentos de inicio de sesión desde la misma IP, el cuarto recibe 429", async () => {
    const client = anonymousWithOwnIp();
    const email = `limite.${randomUUID().slice(0, 8)}@example.test`;
    const statuses: number[] = [];
    for (let i = 0; i <= attempts; i++) statuses.push((await signIn(client, email, EXPECTED.wrongPassword)).status);

    expect(statuses).toEqual([...Array(attempts).fill(status.unauthorized), status.tooManyRequests]);
  });

  it("AUTH-23 [Regla de negocio] el límite es por IP: otra IP no queda bloqueada", async () => {
    const blocked = anonymousWithOwnIp();
    for (let i = 0; i <= attempts; i++) await signIn(blocked, "x@example.test", EXPECTED.wrongPassword);

    const other = await signIn(anonymousWithOwnIp(), "x@example.test", EXPECTED.wrongPassword);

    expect(other.status).toBe(status.unauthorized);
  });

  it("AUTH-24 [Regla de negocio] el registro también está limitado a 3 intentos por IP", async () => {
    const client = anonymousWithOwnIp();
    const statuses: number[] = [];
    for (let i = 0; i <= attempts; i++) statuses.push((await signUp(client, newAccount())).status);

    expect(statuses).toEqual([...Array(attempts).fill(status.ok), status.tooManyRequests]);
  });
});
