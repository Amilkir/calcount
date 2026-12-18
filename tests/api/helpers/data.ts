import { randomUUID } from "node:crypto";
import type { ApiClient } from "./client";

export function uniqueName(prefix: string): string {
  return `${prefix} ${randomUUID().slice(0, 8)}`;
}

export type Targets = {
  bmr: number;
  tdee: number;
  maintenanceCalories: number;
  deficitCalories: number;
  surplusCalories: number;
  goalCalories: number;
  waterMl: number;
  macros: { proteinG: number; carbsG: number; fatG: number };
  [key: string]: unknown;
};

export type ProfileResponse = {
  id: string;
  userId: string;
  name: string;
  weightKg: number;
  goal: string;
  targets: Targets;
  [key: string]: unknown;
};

export type FoodResponse = {
  id: string;
  userId: string | null;
  name: string;
  category: string;
  icon: string;
  servingUnit: "GRAMS_100" | "UNIT";
  foodType: string;
  calories: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
};

export type EntryResponse = {
  id: string;
  profileId: string;
  foodId: string | null;
  mealSlot: string;
  quantity: number | null;
  freeDescription: string | null;
  calories: number;
  portions: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  date: string;
  food: FoodResponse | null;
};

export type MealResponse = {
  id: string;
  name: string;
  icon: string;
  servings: number | null;
  cookedWeight: number | null;
  items: { id: string; foodId: string; quantity: number; position: number; food: FoodResponse }[];
};

export type ErrorBody = { error: string };

export function validProfileBody(overrides: Record<string, unknown> = {}) {
  return {
    name: "Perfil de prueba",
    sex: "MALE",
    age: 30,
    heightCm: 175,
    weightKg: 80,
    activityLevel: "MODERATE",
    goal: "MAINTENANCE",
    ...overrides,
  };
}

/** Devuelve el perfil del usuario y lo crea si no existe (la API permite uno por cuenta). */
export async function ensureProfile(
  client: ApiClient,
  overrides: Record<string, unknown> = {}
): Promise<ProfileResponse> {
  const existing = await client.get<ProfileResponse[]>("/api/profiles");
  if (existing.status === 200 && existing.body.length > 0) return existing.body[0];
  return createProfile(client, overrides);
}

export async function createProfile(
  client: ApiClient,
  overrides: Record<string, unknown> = {}
): Promise<ProfileResponse> {
  const created = await client.post<ProfileResponse>("/api/profiles", validProfileBody(overrides));
  if (created.status !== 201) {
    throw new Error(`createProfile falló: ${created.status} ${JSON.stringify(created.body)}`);
  }
  return created.body;
}

export async function deleteProfile(client: ApiClient): Promise<void> {
  const existing = await client.get<ProfileResponse[]>("/api/profiles");
  for (const profile of existing.body) await client.delete(`/api/profiles/${profile.id}`);
}

/** Borra el perfil actual (si hay) y crea uno nuevo, para partir de un estado conocido. */
export async function recreateProfile(
  client: ApiClient,
  overrides: Record<string, unknown> = {}
): Promise<ProfileResponse> {
  await deleteProfile(client);
  return createProfile(client, overrides);
}

export function foodBody(overrides: Record<string, unknown> = {}) {
  return {
    name: uniqueName("Alimento"),
    category: "Prueba",
    servingUnit: "GRAMS_100",
    foodType: "CARBOHIDRATOS",
    calories: 200,
    ...overrides,
  };
}

export async function createFood(
  client: ApiClient,
  overrides: Record<string, unknown> = {}
): Promise<FoodResponse> {
  const res = await client.post<FoodResponse>("/api/foods", foodBody(overrides));
  if (res.status !== 201) throw new Error(`createFood falló: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

export async function createMeal(
  client: ApiClient,
  items: { foodId: string; quantity: number }[],
  overrides: Record<string, unknown> = {}
): Promise<MealResponse> {
  const res = await client.post<MealResponse>("/api/meals", {
    name: uniqueName("Comida"),
    items,
    ...overrides,
  });
  if (res.status !== 201) throw new Error(`createMeal falló: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}
