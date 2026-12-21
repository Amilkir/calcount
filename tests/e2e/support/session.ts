import { randomUUID } from "node:crypto";
import type { BrowserContext } from "@playwright/test";
import { createVerifiedAccount, uniqueIp, type Account } from "./accounts";
import { BASE_URL } from "./config";

export type Api = <T = unknown>(method: string, path: string, body?: unknown) => Promise<{ status: number; body: T }>;

/** Inicia sesión por API (no por la pantalla de login, que ya cubre access.spec.ts). */
async function loginByApi(account: Account) {
  const ip = uniqueIp();
  const res = await fetch(`${BASE_URL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { Origin: BASE_URL, "Content-Type": "application/json", "cf-connecting-ip": ip },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  if (res.status !== 200) throw new Error(`Login por API falló: ${res.status} ${await res.text()}`);
  const cookies = res.headers.getSetCookie().map((raw) => {
    const [pair] = raw.split(";");
    const at = pair.indexOf("=");
    return { name: pair.slice(0, at), value: pair.slice(at + 1) };
  });
  return { cookies, ip };
}

export type SignedIn = {
  account: Account;
  profileId: string;
  api: Api;
};

export const PROFILE = { name: "Ana", sex: "MALE", age: 30, heightCm: 175, weightKg: 80, activityLevel: "MODERATE", goal: "MAINTENANCE" };
/** Meta de ese perfil: Mifflin-St Jeor 1748.75 × 1.2 = 2098.5 → 2099 kcal (mantenimiento). */
export const GOAL_KCAL = 2099;

/**
 * Cuenta verificada, con perfil creado y la sesión ya cargada en el navegador.
 * Todo por API: el test solo usa la interfaz para lo que prueba.
 */
export async function signIn(context: BrowserContext, withProfile = true): Promise<SignedIn> {
  const account = await createVerifiedAccount();
  const { cookies, ip } = await loginByApi(account);
  await context.addCookies(cookies.map((c) => ({ ...c, url: BASE_URL })));

  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const api: Api = async (method, path, body) => {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Origin: BASE_URL,
        Cookie: cookieHeader,
        "cf-connecting-ip": ip,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as never };
  };

  let profileId = "";
  if (withProfile) {
    const created = await api<{ id: string }>("POST", "/api/profiles", PROFILE);
    if (created.status !== 201) throw new Error(`No se pudo crear el perfil: ${created.status}`);
    profileId = created.body.id;
  }
  return { account, profileId, api };
}

export const uniqueName = (prefix: string) => `${prefix} ${randomUUID().slice(0, 6)}`;
export const todayUtc = () => new Date().toISOString().slice(0, 10);

type FoodSpec = { name?: string; calories: number; servingUnit?: "GRAMS_100" | "UNIT"; foodType?: "PROTEINAS" | "CARBOHIDRATOS" | "GRASAS"; protein?: number; carbs?: number; fat?: number };

export async function createFood(api: Api, spec: FoodSpec) {
  const body = {
    name: uniqueName("Alimento"),
    category: "Prueba E2E",
    servingUnit: "GRAMS_100",
    foodType: "CARBOHIDRATOS",
    ...spec,
  };
  const res = await api<{ id: string; name: string }>("POST", "/api/foods", body);
  if (res.status !== 201) throw new Error(`No se pudo crear el alimento: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

export async function createMeal(
  api: Api,
  items: { foodId: string; quantity: number }[],
  extra: { name?: string; servings?: number; cookedWeight?: number } = {}
) {
  const res = await api<{ id: string; name: string }>("POST", "/api/meals", {
    name: uniqueName("Comida"),
    items,
    ...extra,
  });
  if (res.status !== 201) throw new Error(`No se pudo crear la comida: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}
