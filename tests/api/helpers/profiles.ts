import type { ApiClient } from "./client";

export type ProfileResponse = {
  id: string;
  name: string;
  weightKg: number;
  [key: string]: unknown;
};

/**
 * Cuerpo válido mínimo para crear un perfil (solo los campos obligatorios de parseProfileInput).
 * Cada test sobrescribe únicamente lo que le importa.
 */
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

/**
 * Devuelve el perfil del usuario, creándolo si no tiene. Es idempotente porque la API
 * permite UN solo perfil por cuenta (un segundo POST da 409): así varios archivos de test
 * pueden pedir "el perfil de A" sin pisarse.
 */
export async function ensureProfile(
  client: ApiClient,
  overrides: Record<string, unknown> = {}
): Promise<ProfileResponse> {
  const existing = await client.get<ProfileResponse[]>("/api/profiles");
  if (existing.status === 200 && existing.body.length > 0) return existing.body[0];

  const created = await client.post<ProfileResponse>("/api/profiles", validProfileBody(overrides));
  if (created.status !== 201) {
    throw new Error(`ensureProfile falló: ${created.status} ${JSON.stringify(created.body)}`);
  }
  return created.body;
}
