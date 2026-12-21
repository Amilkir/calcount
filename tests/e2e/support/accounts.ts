import { randomInt, randomUUID } from "node:crypto";
import { waitForAuthLink } from "../../api/helpers/auth-links";
import { BASE_URL, SERVER_LOG } from "./config";

export type Account = { name: string; email: string; password: string };

/**
 * El rate limit de better-auth es por IP (cabecera `cf-connecting-ip`). Cada test usa una IP propia
 * para no compartir el contador de intentos con los demás.
 */
export const uniqueIp = () => `10.${randomInt(1, 255)}.${randomInt(1, 255)}.${randomInt(1, 255)}`;

export const newAccount = (): Account => ({
  name: "Ana Prueba",
  email: `e2e.${randomUUID().slice(0, 8)}@example.test`,
  password: "Clave-Segura-12345",
});

export async function signUpByApi(account: Account, ip = uniqueIp()) {
  const res = await fetch(`${BASE_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { Origin: BASE_URL, "Content-Type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify(account),
  });
  if (res.status !== 200) throw new Error(`Signup falló: ${res.status} ${await res.text()}`);
}

export const verificationLink = (email: string) => waitForAuthLink("verification", email, 15_000, SERVER_LOG);

/** Cuenta ya registrada y con el correo verificado (para tests que no prueban ese flujo). */
export async function createVerifiedAccount(): Promise<Account> {
  const ip = uniqueIp();
  const account = newAccount();
  await signUpByApi(account, ip);
  const link = await verificationLink(account.email);
  const res = await fetch(link, { redirect: "manual", headers: { "cf-connecting-ip": ip } });
  if (res.status >= 400) throw new Error(`No se pudo verificar la cuenta: ${res.status}`);
  return account;
}
